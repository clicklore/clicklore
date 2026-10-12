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
  type Module,
  type NavReason,
  type PageHooks,
  type PageInfo,
} from './context';
import { Delivery, type FlushMode, RetryStore } from './delivery';
import { describe, interactiveSelector, kindOf, labelOf } from './elements';
import { isUuid, uuidv4 } from './ids';
import { routeTemplate } from './routes';
import { Sessions } from './session';
import { createStore, type KeyValueStore, readJson } from './storage';
import { clean, redactPersonal, truncate } from './text';
import { createTransport, type Transport } from './transport';

type Consent = 'in' | 'out';

/** Storage keys that identify the visitor or hold their data: anon, user, groups, session, retries. */
const VISITOR_KEYS = ['a', 'u', 'g', 's', 'q'];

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
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.some(([, v]) => typeof v !== 'string')) return undefined;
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

  private readonly store: KeyValueStore;
  private readonly batcher = new Batcher();
  private readonly sessions: Sessions;
  private readonly delivery: Delivery;
  private readonly hooks: PageHooks[] = [];
  private readonly described = new WeakMap<Element, Described>();
  private teardowns: Array<() => void> = [];
  private running = false;
  /** cancels a start deferred until a prerendered page is shown */
  private deferred: (() => void) | null = null;
  private lastClick: Click | null = null;
  private anonId: string;
  private userId: string | undefined;
  private groups: Record<string, string> | undefined;
  private sessionId = '';
  private page: PageInfo | null = null;
  private pageSeq = 0;
  /** set while the page reports itself (end, hidden): see `emit` */
  private reporting = false;
  private routeOverride: { path: string; route: string } | null = null;

  /** `transport` replaces the network (tests); by default batches go to the configured host. */
  constructor(config: ClickloreConfig, transport?: Transport) {
    this.config = resolveConfig(config);
    this.interactive = interactiveSelector(this.config.trackAttribute);
    this.store = createStore(this.config.storagePrefix);
    this.sessions = new Sessions(this.store, this.config.sessionTimeoutMs);
    this.delivery = new Delivery(
      this.batcher,
      // Capture the page's fetch before network instrumentation wraps it.
      transport ?? createTransport(this.config.endpoint, window.fetch.bind(window)),
      new RetryStore(this.store),
      () => ({
        anonId: this.anonId,
        sessionId: this.sessionId,
        userId: this.userId,
        groups: this.groups,
      }),
      this.config,
    );
    this.activity = createActivity(document);
    // Stored ids are only read here: nothing is written before capture is allowed.
    const storedAnon = this.store.get('a');
    this.anonId = isUuid(storedAnon) ? storedAnon : uuidv4();
    this.userId = truncate(this.store.get('u') ?? '', LIMITS.maxIdLength) || undefined;
    this.groups = storedGroups(readJson(this.store, 'g'));
  }

  // ------------------------------------------------------------------ lifecycle

  start(): void {
    if (this.running || this.deferred || !this.allowed()) return;
    if ((document as Document & { prerendering?: boolean }).prerendering) {
      // A prerendered page may never be shown: start when (if) the user actually navigates to it.
      const go = () => {
        this.deferred = null;
        this.start();
      };
      document.addEventListener('prerenderingchange', go, { once: true });
      this.deferred = () => document.removeEventListener('prerenderingchange', go);
      return;
    }
    this.running = true;
    this.persistIds();
    this.delivery.start();
    const c = this.config.capture;
    const modules: Module[] = [];
    if (c.pages) modules.push(pages({ navigate: (r) => this.navigate(r) }));
    if (c.clicks) modules.push(clicks);
    if (c.impressions) modules.push(impressions);
    if (c.forms) modules.push(forms);
    // Governed by `captureInputValues` and per-field `data-cl-capture`, not by `capture.forms`.
    modules.push(fieldValues);
    if (c.errors) modules.push(errors);
    if (c.network) modules.push(network);
    if (c.slowInteractions) modules.push(slowInteractions);
    if (c.copy) modules.push(copy);
    for (const m of modules) this.teardowns.push(m(this));
    this.teardowns.push(
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState !== 'hidden') return;
        this.report((h, page) => h.hidden?.(page));
        this.flush('unload');
      }),
      listen(window, 'pagehide', () => {
        this.navigate('unload');
        this.flush('unload');
      }),
      listen(window, 'pageshow', (e) => {
        if (e.persisted) this.navigate('restore');
      }),
    );
    this.beginPage();
  }

  stop(): void {
    if (this.running) {
      this.endPage('unload');
      // Teardowns may still emit (e.g. a rage burst in progress): before the final flush.
      this.teardown();
      this.flush('normal');
    }
    this.halt();
  }

  private halt(): void {
    this.running = false;
    this.delivery.stop();
    this.deferred?.();
    this.deferred = null;
  }

  private teardown(): void {
    for (const t of this.teardowns.splice(0)) t();
    this.hooks.length = 0;
    this.activity.dispose();
    this.page = null;
  }

  private allowed(): boolean {
    const consent = this.store.get('c') as Consent | null;
    if (consent === 'out') return false;
    if (this.config.requireConsent && consent !== 'in') return false;
    return !(this.config.respectDoNotTrack && doNotTrack());
  }

  optIn(): void {
    this.store.set('c', 'in');
    this.start();
  }

  /** Stops capture and forgets the visitor locally: nothing still queued or stored is sent. */
  optOut(): void {
    this.store.set('c', 'out');
    // Halt first: whatever the teardowns emit is dropped, and no page end or final flush runs.
    this.halt();
    this.teardown();
    this.delivery.discard();
    for (const key of VISITOR_KEYS) this.store.remove(key);
    this.sessions.clear();
    this.sessionId = '';
    this.anonId = uuidv4();
  }

  // ------------------------------------------------------------------ identity

  identify(userId: string, traits?: Record<string, unknown>): void {
    const id = truncate(String(userId), LIMITS.maxIdLength);
    if (!id) return;
    if (id !== this.userId) {
      // Events captured so far belong to the previous identity, and so do unsent traits.
      this.flush('normal');
      this.batcher.setTraits(undefined);
      this.userId = id;
      this.persistIds();
    }
    if (traits) this.batcher.setTraits(sanitizeProps(traits, false));
    this.emit({ t: 'id' });
  }

  group(type: string, id: string): void {
    this.flush('normal');
    this.groups = {
      ...this.groups,
      [truncate(type, LIMITS.maxNameLength)]: truncate(String(id), LIMITS.maxIdLength),
    };
    this.persistIds();
  }

  /** Forgets the user (logout): new anonymous id and a new session, starting on this page. */
  reset(): void {
    this.flush('normal');
    this.batcher.setTraits(undefined);
    this.userId = undefined;
    this.groups = undefined;
    this.anonId = uuidv4();
    this.persistIds();
    this.sessions.clear();
    this.sessionId = '';
    if (this.page) this.emit(this.pageview(this.page));
  }

  get anonymousId(): string {
    return this.anonId;
  }

  /** The session of the last event; null before capture starts (this never starts a session). */
  get currentSessionId(): string | null {
    return this.sessionId || null;
  }

  /** Ids stay in memory until capture is allowed; from then on storage mirrors them. */
  private persistIds(): void {
    if (!this.running) return;
    this.store.set('a', this.anonId);
    if (this.userId) this.store.set('u', this.userId);
    else this.store.remove('u');
    if (this.groups) this.store.set('g', JSON.stringify(this.groups));
    else this.store.remove('g');
  }

  // ------------------------------------------------------------------ events

  track(name: string, props?: Record<string, unknown>): void {
    const n = clean(name, LIMITS.maxNameLength);
    if (!n) return;
    const pr = sanitizeProps(props, true);
    this.emit(Object.keys(pr).length > 0 ? { t: 'cu', n, pr } : { t: 'cu', n });
  }

  emit(input: EventInput): void {
    if (!this.running) return;
    const now = Date.now();
    // What a page reports about itself belongs to its session, even if that expired meanwhile:
    // closing a tab left idle is not a new visit.
    const session = this.reporting && this.sessionId ? null : this.sessions.current(now);
    if (session && session.id !== this.sessionId) {
      // Events queued so far belong to the previous session.
      if (this.sessionId) this.flush('normal');
      this.sessionId = session.id;
      if (session.isNew) {
        this.push(this.stamp(this.sessionStart(), now));
        // A session that starts mid-page (timeout, reset) opens with the page it starts on.
        if (input.t !== 'pv' && this.page) this.push(this.stamp(this.pageview(this.page), now));
      }
    }
    this.push(this.stamp(input, now));
  }

  private stamp(input: EventInput, ts: number): WireEvent {
    return { ...input, ts, p: this.currentRoute() } as WireEvent;
  }

  private push(event: WireEvent): void {
    if (this.config.debug) console.debug('[clicklore]', event.t, event);
    this.batcher.push(event, this.page?.seq ?? this.pageSeq);
    this.delivery.queued();
  }

  private pageview(page: PageInfo): EventInput {
    const title = clean(document.title, LIMITS.maxNameLength);
    return title ? { t: 'pv', pa: page.path, ti: title } : { t: 'pv', pa: page.path };
  }

  private sessionStart(): EventInput {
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
    const referrer = this.externalReferrer();
    if (referrer) event.r = referrer;
    return event;
  }

  private externalReferrer(): string | undefined {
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
    const route = this.currentRoute();
    const kind = kindOf(el);
    const label = labelOf(el, kind, maskAllText);
    // Frameworks reuse DOM nodes for different elements (`cond ? <A/> : <B/>`, changing
    // `data-track`), so a cached description only holds while its inputs are unchanged.
    const inputs = `${kind}|${el.getAttribute(ANNOTATION_ATTR)}|${el.getAttribute(trackAttribute)}`;
    let d = this.described.get(el);
    if (
      !d ||
      d.inputs !== inputs ||
      (isFallback(d.def) && (d.route !== route || label !== (d.def.l ?? '')))
    ) {
      d = { def: describe(el, { route, trackAttr: trackAttribute, maskAllText }), inputs, route };
      this.described.set(el, d);
    }
    this.batcher.define(d.def);
    // Annotated and tracked identities survive caption changes; the caption travels as a variant.
    const variant = !isFallback(d.def) && label && label !== d.def.l;
    return variant ? { el: d.def.id, lb: label } : { el: d.def.id };
  }

  markClick(ref: ElementRef): void {
    this.lastClick = { time: Date.now(), ref, errored: false, failures: 0 };
  }

  recentClick(windowMs: number): Click | null {
    const click = this.lastClick;
    return click && Date.now() - click.time <= windowMs ? click : null;
  }

  // ------------------------------------------------------------------ pages & routes

  onPage(hooks: PageHooks): void {
    this.hooks.push(hooks);
  }

  /**
   * Route of the page events belong to. During navigation the URL has already changed while the
   * old page is still ending, so this is the page's route, not the one derived from `location`.
   */
  private currentRoute(): string {
    return this.page?.route ?? this.route();
  }

  route(): string {
    const path = location.pathname;
    if (this.routeOverride?.path === path) return this.routeOverride.route;
    return truncate(this.config.route?.(path) ?? routeTemplate(path), LIMITS.maxRouteLength);
  }

  /** Called by framework adapters with the router's template for the current path. */
  setRoute(template: string): void {
    const route = truncate(template, LIMITS.maxRouteLength);
    this.routeOverride = { path: location.pathname, route };
    const page = this.page;
    if (page && page.path === location.pathname && page.route !== route) {
      page.route = route;
      this.batcher.rewriteRoute(page.seq, route);
      // Cached fallback identities include the route and re-resolve on next use; modules that
      // hold ids for later (impressions) refresh theirs.
      for (const h of this.hooks) h.route?.(page);
    }
  }

  private navigate(reason: NavReason): void {
    this.activity.signal();
    if (reason === 'restore') {
      if (!this.page) this.beginPage();
      return;
    }
    if (reason !== 'unload' && this.page?.path === location.pathname) return;
    this.endPage(reason);
    if (reason !== 'unload') this.beginPage();
  }

  private beginPage(): void {
    this.page = {
      seq: ++this.pageSeq,
      route: this.route(),
      path: location.pathname,
      start: Date.now(),
    };
    this.emit(this.pageview(this.page));
    for (const h of this.hooks) h.start?.(this.page);
  }

  private endPage(reason: NavReason): void {
    this.report((h, page) => h.end?.(page, reason));
    this.page = null;
  }

  /** Runs hooks in which the current page reports on itself (end, hidden). */
  private report(run: (hooks: PageHooks, page: PageInfo) => void): void {
    const page = this.page;
    if (!page) return;
    this.reporting = true;
    for (const h of this.hooks) run(h, page);
    this.reporting = false;
  }

  // ------------------------------------------------------------------ delivery

  flush(mode: FlushMode): void {
    this.delivery.flush(mode);
  }
}
