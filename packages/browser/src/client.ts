import {
  ANNOTATION_ATTR,
  type ElementDef,
  LIMITS,
  type Scalar,
  type WireEvent,
} from '@clicklore/protocol';
import { createActivity } from './activity';
import { Batcher } from './batcher';
import { clicks } from './capture/clicks';
import { copy } from './capture/copy';
import { errors } from './capture/errors';
import { forms } from './capture/forms';
import { impressions } from './capture/impressions';
import { network } from './capture/network';
import { pages } from './capture/pages';
import { slowInteractions } from './capture/slow';
import { fieldValues } from './capture/values';
import { type ClickloreConfig, type ResolvedConfig, resolveConfig } from './config';
import {
  type Activity,
  type Click,
  type Ctx,
  type ElementRef,
  type EventInput,
  listen,
  type NavReason,
  type PageHooks,
  type PageInfo,
} from './context';
import { Delivery, type FlushMode, RetryStore } from './delivery';
import { describe, interactiveSelector, kindOf, labelOf } from './elements';
import { isUuid, uuidv4 } from './ids';
import { routeTemplate } from './routes';
import { safe } from './safe';
import { Sessions } from './session';
import { createStore, type KeyValueStore, readJson } from './storage';
import { clean, redactPersonal, truncate } from './text';
import { createTransport, type Transport } from './transport';

/** Visitor keys not already cleared by sessions or delivery. */
const VISITOR_KEYS = ['a', 'u', 'g', 'q'];

/** A cached description, reused while what its id was derived from is unchanged. */
interface Described {
  def: ElementDef;
  /** kind, annotation and track attribute at the time of description */
  inputs: string;
  /** fallback ids also depend on the route (and the label, kept in `def.l`) */
  route: string;
}

const isFallback = (def: ElementDef) => def.tr === undefined && def.s === undefined;

/** Custom event props are redacted (emails, long numbers); user traits are kept as given. */
function sanitizeProps(
  props: Record<string, unknown> | undefined,
  redact: boolean,
): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  if (!props) return out;
  let count = 0;
  for (const [key, value] of Object.entries(props)) {
    if (count >= LIMITS.maxPropKeys) break;
    const k = truncate(key, LIMITS.maxNameLength);
    if (value === null || typeof value === 'boolean') out[k] = value;
    else if (typeof value === 'number') out[k] = Number.isFinite(value) ? value : null;
    else if (typeof value === 'string')
      out[k] = truncate(redact ? redactPersonal(value) : value, LIMITS.maxPropValueLength);
    else if (value instanceof Date) out[k] = value.toISOString();
    else continue;
    count++;
  }
  return out;
}

/** Groups as `group()` stores them; anything else found in storage is ignored. */
function storedGroups(value: unknown): Record<string, string> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const ids = Object.values(value);
  if (ids.length === 0 || ids.some((id) => typeof id !== 'string')) return undefined;
  return value as Record<string, string>;
}

function doNotTrack(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

export class Client implements Ctx {
  readonly config: ResolvedConfig;
  readonly interactive: string;
  readonly activity: Activity & { dispose(): void };

  readonly #store: KeyValueStore;
  readonly #batcher = new Batcher();
  readonly #sessions: Sessions;
  readonly #delivery: Delivery;
  readonly #hooks: PageHooks[] = [];
  readonly #described = new WeakMap<Element, Described>();
  #teardowns: Array<() => void> = [];
  #running = false;
  /** cancels a start deferred until a prerendered page is shown */
  #deferred: (() => void) | null = null;
  #lastClick: Click | null = null;
  #anonId: string;
  #userId: string | undefined;
  #groups: Record<string, string> | undefined;
  #sessionId = '';
  #page: PageInfo | null = null;
  #pageSeq = 0;
  /** set while the page reports itself (end, hidden): see `emit` */
  #reporting = false;
  #routeOverride: { path: string; route: string } | null = null;

  /** `transport` replaces the network (tests); by default batches go to the configured host. */
  constructor(config: ClickloreConfig, transport?: Transport) {
    this.config = resolveConfig(config);
    this.interactive = interactiveSelector(this.config.trackAttribute);
    this.#store = createStore(this.config.storagePrefix);
    this.#sessions = new Sessions(this.#store, this.config.sessionTimeoutMs);
    this.#delivery = new Delivery(
      this.#batcher,
      // Capture the page's fetch before network instrumentation wraps it.
      transport ??
        createTransport(this.config.endpoint, window.fetch.bind(window), this.config.debug),
      new RetryStore(this.#store, this.config.projectKey),
      () => ({
        anonId: this.#anonId,
        sessionId: this.#sessionId,
        userId: this.#userId,
        groups: this.#groups,
      }),
      this.config,
    );
    this.activity = createActivity(document);
    // Stored ids are only read here: nothing is written before capture is allowed.
    const storedAnon = this.#store.get('a');
    this.#anonId = isUuid(storedAnon) ? storedAnon : uuidv4();
    this.#userId = truncate(this.#store.get('u') ?? '', LIMITS.maxIdLength) || undefined;
    this.#groups = storedGroups(readJson(this.#store, 'g'));
  }

  // ------------------------------------------------------------------ lifecycle

  start(): void {
    if (this.#running || this.#deferred || !this.#allowed()) return;
    if ((document as Document & { prerendering?: boolean }).prerendering) {
      // A prerendered page may never be shown: start when (if) the user actually navigates to it.
      this.#deferred = listen(
        document,
        'prerenderingchange',
        () => {
          this.#deferred = null;
          this.start();
        },
        { once: true },
      );
      return;
    }
    this.#running = true;
    this.#persistIds();
    // Legacy queues have no project information, so their destination cannot be recovered.
    this.#store.remove('q');
    this.#delivery.start();
    const c = this.config.capture;
    if (c.pages) this.#teardowns.push(pages({ navigate: (r) => this.#navigate(r) })(this));
    if (c.clicks) this.#teardowns.push(clicks(this));
    if (c.impressions) this.#teardowns.push(impressions(this));
    if (c.forms) this.#teardowns.push(forms(this));
    // Governed by `captureInputValues` and per-field `data-cl-capture`, not by `capture.forms`.
    this.#teardowns.push(fieldValues(this));
    if (c.errors) this.#teardowns.push(errors(this));
    if (c.network) this.#teardowns.push(network(this));
    if (c.slowInteractions) this.#teardowns.push(slowInteractions(this));
    if (c.copy) this.#teardowns.push(copy(this));
    this.#teardowns.push(
      listen(window, 'storage', (e) => {
        if (
          e.key === `${this.config.storagePrefix}_c` &&
          e.newValue === 'out' &&
          e.storageArea === localStorage
        ) {
          this.#forgetVisitor();
        }
      }),
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState !== 'hidden') return;
        this.#report((h, page) => h.hidden?.(page));
        this.flush('unload');
      }),
      listen(window, 'pagehide', () => {
        this.#navigate('unload');
        this.flush('unload');
      }),
      listen(window, 'pageshow', (e) => {
        if (e.persisted) this.#navigate('restore');
      }),
    );
    this.#beginPage();
  }

  stop(report = true): void {
    try {
      if (report && this.#running) this.#endPage('unload');
      if (!report) this.#halt();
      // Teardowns may still emit (e.g. a rage burst in progress): before the final flush.
      this.#teardown();
      if (report) this.flush('normal');
    } finally {
      this.#halt();
    }
  }

  #halt(): void {
    this.#running = false;
    this.#delivery.stop();
    this.#deferred?.();
    this.#deferred = null;
  }

  #teardown(): void {
    for (const t of this.#teardowns.splice(0)) safe(t)();
    this.#hooks.length = 0;
    this.activity.dispose();
    this.#page = null;
  }

  #allowed(): boolean {
    const consent = this.#store.get('c');
    if (consent === 'out') return false;
    if (this.config.requireConsent && consent !== 'in') return false;
    return !(this.config.respectDoNotTrack && doNotTrack());
  }

  optIn(): void {
    this.#store.set('c', 'in');
    this.start();
  }

  /** Stops capture and forgets the visitor locally: nothing still queued or stored is sent. */
  optOut(): void {
    this.#store.set('c', 'out');
    this.#forgetVisitor();
  }

  #forgetVisitor(): void {
    // Halt first: whatever the teardowns emit is dropped, and no page end or final flush runs.
    this.stop(false);
    this.#delivery.discard();
    for (const key of VISITOR_KEYS) this.#store.remove(key);
    this.#sessions.clear();
    this.#sessionId = '';
    this.#anonId = uuidv4();
  }

  // ------------------------------------------------------------------ identity

  identify(userId: string, traits?: Record<string, unknown>): void {
    const id = truncate(String(userId), LIMITS.maxIdLength);
    if (!id) return;
    if (id !== this.#userId) {
      // Events captured so far belong to the previous identity, and so do unsent traits.
      this.flush('normal');
      this.#batcher.setTraits(undefined);
      this.#userId = id;
      this.#persistIds();
    }
    if (traits) this.#batcher.setTraits(sanitizeProps(traits, false));
    this.emit({ t: 'id' });
  }

  group(type: string, id: string): void {
    this.flush('normal');
    this.#groups = {
      ...this.#groups,
      [truncate(type, LIMITS.maxNameLength)]: truncate(String(id), LIMITS.maxIdLength),
    };
    this.#persistIds();
  }

  /** Forgets the user (logout): new anonymous id and a new session, starting on this page. */
  reset(): void {
    this.flush('normal');
    this.#batcher.setTraits(undefined);
    this.#userId = undefined;
    this.#groups = undefined;
    this.#anonId = uuidv4();
    this.#persistIds();
    this.#sessions.clear();
    this.#sessionId = '';
    if (this.#page) this.emit(this.#pageview(this.#page));
  }

  get anonymousId(): string {
    return this.#anonId;
  }

  /** The session of the last event; null before capture starts (this never starts a session). */
  get currentSessionId(): string | null {
    return this.#sessionId || null;
  }

  /** Ids stay in memory until capture is allowed; from then on storage mirrors them. */
  #persistIds(): void {
    if (!this.#running) return;
    this.#store.set('a', this.#anonId);
    if (this.#userId) this.#store.set('u', this.#userId);
    else this.#store.remove('u');
    if (this.#groups) this.#store.set('g', JSON.stringify(this.#groups));
    else this.#store.remove('g');
  }

  // ------------------------------------------------------------------ events

  track(name: string, props?: Record<string, unknown>): void {
    const n = truncate(name.trim(), LIMITS.maxNameLength);
    if (!n) return;
    const pr = sanitizeProps(props, true);
    this.emit(Object.keys(pr).length > 0 ? { t: 'cu', n, pr } : { t: 'cu', n });
  }

  emit(input: EventInput): void {
    if (!this.#running) return;
    const now = Date.now();
    // What a page reports about itself belongs to its session, even if that expired meanwhile:
    // closing a tab left idle is not a new visit.
    const session = this.#reporting && this.#sessionId ? null : this.#sessions.current(now);
    if (session && session.id !== this.#sessionId) {
      // Events queued so far belong to the previous session.
      if (this.#sessionId) this.flush('normal');
      this.#sessionId = session.id;
      if (session.isNew) {
        this.#push(this.#stamp(this.#sessionStart(), now));
        // A session that starts mid-page (timeout, reset) opens with the page it starts on.
        if (input.t !== 'pv' && this.#page)
          this.#push(this.#stamp(this.#pageview(this.#page), now));
      }
    }
    this.#push(this.#stamp(input, now));
  }

  #stamp(input: EventInput, ts: number): WireEvent {
    return { ...input, ts, p: this.#currentRoute() } as WireEvent;
  }

  #push(event: WireEvent): void {
    if (this.config.debug) console.debug('[clicklore]', event.t, event);
    this.#batcher.push(event, this.#page?.seq ?? this.#pageSeq);
    this.#delivery.queued();
  }

  #pageview(page: PageInfo): EventInput {
    const title = clean(document.title, LIMITS.maxNameLength);
    return { t: 'pv', pa: page.sanitizedPath, ti: title || undefined };
  }

  #sessionStart(): EventInput {
    const params = new URLSearchParams(location.search);
    const utm: Record<string, string> = {};
    for (const [k, v] of params) {
      if (k.startsWith('utm_') && v)
        utm[truncate(k.slice(4), LIMITS.maxNameLength)] = truncate(v, 200);
    }
    const event: EventInput = {
      t: 'ss',
      sw: window.screen?.width ?? 0,
      sh: window.screen?.height ?? 0,
      lang: navigator.language,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    if (Object.keys(utm).length > 0) event.utm = utm;
    const referrer = this.#externalReferrer();
    if (referrer) event.r = referrer;
    return event;
  }

  #externalReferrer(): string | undefined {
    if (!document.referrer) return undefined;
    try {
      const url = new URL(document.referrer);
      if (url.origin === location.origin) return undefined;
      return `${url.host}${url.pathname === '/' ? '' : routeTemplate(url.pathname)}`;
    } catch {
      return undefined;
    }
  }

  ref(el: Element): ElementRef {
    const { trackAttribute, maskAllText } = this.config;
    const route = this.#currentRoute();
    const kind = kindOf(el);
    const label = labelOf(el, kind, maskAllText);
    // Frameworks reuse DOM nodes for different elements (`cond ? <A/> : <B/>`, changing
    // `data-track`), so a cached description only holds while its inputs are unchanged.
    const inputs = `${kind}|${el.getAttribute(ANNOTATION_ATTR)}|${el.getAttribute(trackAttribute)}`;
    let d = this.#described.get(el);
    if (
      !d ||
      d.inputs !== inputs ||
      (isFallback(d.def) && (d.route !== route || label !== (d.def.l ?? '')))
    ) {
      d = { def: describe(el, { route, trackAttr: trackAttribute, maskAllText }), inputs, route };
      this.#described.set(el, d);
    }
    this.#batcher.define(d.def);
    // Annotated and tracked identities survive caption changes; the caption travels as a variant.
    const variant = !isFallback(d.def) && label && label !== d.def.l;
    return variant ? { el: d.def.id, lb: label } : { el: d.def.id };
  }

  markClick(ref: ElementRef): void {
    this.#lastClick = { time: Date.now(), ref, errored: false, failures: 0 };
  }

  recentClick(windowMs: number): Click | null {
    const click = this.#lastClick;
    return click && Date.now() - click.time <= windowMs ? click : null;
  }

  // ------------------------------------------------------------------ pages & routes

  onPage(hooks: PageHooks): void {
    this.#hooks.push(hooks);
  }

  /**
   * Route of the page events belong to. During navigation the URL has already changed while the
   * old page is still ending, so this is the page's route, not the one derived from `location`.
   */
  #currentRoute(): string {
    return this.#page?.route ?? this.#route();
  }

  #sanitizePath(path: string): string {
    const sanitized = safe(() => this.config.sanitizeUrl?.(path))();
    return truncate(
      typeof sanitized === 'string' ? sanitized : routeTemplate(path),
      LIMITS.maxRouteLength,
    );
  }

  #route(path = location.pathname, sanitizedPath?: string): string {
    if (this.#routeOverride?.path === path) return this.#routeOverride.route;
    const route = safe(() => this.config.route?.(path))();
    return typeof route === 'string'
      ? truncate(route, LIMITS.maxRouteLength)
      : (sanitizedPath ?? this.#sanitizePath(path));
  }

  /** Called by framework adapters with the router's template for the current path. */
  setRoute(template: string): void {
    const route = truncate(template, LIMITS.maxRouteLength);
    this.#routeOverride = { path: location.pathname, route };
    const page = this.#page;
    if (page && page.path === location.pathname && page.route !== route) {
      page.route = route;
      this.#batcher.rewriteRoute(page.seq, route);
      // Cached fallback identities include the route and re-resolve on next use; modules that
      // hold ids for later (impressions) refresh theirs.
      for (const h of this.#hooks) safe(() => h.route?.(page))();
    }
  }

  #navigate(reason: NavReason): void {
    this.activity.signal();
    if (reason === 'restore') {
      if (!this.#page) this.#beginPage();
      return;
    }
    if (reason !== 'unload' && this.#page?.path === location.pathname) return;
    this.#endPage(reason);
    if (reason !== 'unload') this.#beginPage();
  }

  #beginPage(): void {
    const path = location.pathname;
    const sanitizedPath = this.#sanitizePath(path);
    const page = {
      seq: ++this.#pageSeq,
      route: this.#route(path, sanitizedPath),
      path,
      sanitizedPath,
      start: Date.now(),
    };
    this.#page = page;
    this.emit(this.#pageview(page));
    for (const h of this.#hooks) safe(() => h.start?.(page))();
  }

  #endPage(reason: NavReason): void {
    this.#report((h, page) => h.end?.(page, reason));
    this.#page = null;
  }

  /** Runs hooks in which the current page reports on itself (end, hidden). */
  #report(run: (hooks: PageHooks, page: PageInfo) => void): void {
    const page = this.#page;
    if (!page) return;
    const reporting = this.#reporting;
    this.#reporting = true;
    try {
      for (const h of this.#hooks) safe(run)(h, page);
    } finally {
      this.#reporting = reporting;
    }
  }

  // ------------------------------------------------------------------ delivery

  flush(mode: FlushMode): void {
    this.#delivery.flush(mode);
  }
}
