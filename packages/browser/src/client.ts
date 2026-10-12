import { LIMITS, type Scalar, type WireEvent } from '@clicklore/protocol';
import { createActivity } from './activity';
import { Batcher } from './batcher';
import { clicks } from './capture/clicks';
import { copy } from './capture/copy';
import { errors } from './capture/errors';
import { forms } from './capture/forms';
import { impressions } from './capture/impressions';
import { network } from './capture/network';
import { type NavReason, pages } from './capture/pages';
import { slowInteractions } from './capture/slow';
import { fieldValues } from './capture/values';
import { type ClickloreConfig, type ResolvedConfig, resolveConfig } from './config';
import type {
  Activity,
  Ctx,
  ElementRef,
  EventInput,
  LastClick,
  Module,
  PageHooks,
  PageInfo,
} from './context';
import { type Described, describe, interactiveSelector, labelOf } from './elements';
import { isUuid, uuidv4 } from './ids';
import { routeTemplate } from './routes';
import { Sessions } from './session';
import { createStore, type KeyValueStore } from './storage';
import { clean, truncate } from './text';
import { createTransport, type Transport } from './transport';

const RETRY_BASE_MS = 2000;
/** The first batch of a page load goes out quickly, so the Live hint is learned early. */
const FIRST_FLUSH_MS = 1000;
/** Flush interval while someone watches the project live, and how long that lasts per hint. */
const LIVE_FLUSH_MS = 500;
const LIVE_WINDOW_MS = 60_000;

type Consent = 'in' | 'out';

function sanitizeProps(props: Record<string, unknown> | undefined): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  if (!props) return out;
  let count = 0;
  for (const [key, value] of Object.entries(props)) {
    if (count >= LIMITS.maxPropKeys) break;
    const k = truncate(key, LIMITS.maxNameLength);
    if (value === null || typeof value === 'boolean') out[k] = value;
    else if (typeof value === 'number') out[k] = Number.isFinite(value) ? value : null;
    else if (typeof value === 'string') out[k] = truncate(value, LIMITS.maxPropValueLength);
    else if (value instanceof Date) out[k] = value.toISOString();
    else continue;
    count++;
  }
  return out;
}

function doNotTrack(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

export class Client implements Ctx {
  readonly config: ResolvedConfig;
  readonly interactive: string;
  readonly activity: Activity & { dispose(): void };
  lastClick: LastClick | null = null;

  private readonly store: KeyValueStore;
  private readonly batcher: Batcher;
  private readonly sessions: Sessions;
  private readonly transport: Transport;
  private readonly hooks: PageHooks[] = [];
  private readonly described = new WeakMap<Element, Described & { route: string }>();
  private teardowns: Array<() => void> = [];
  private running = false;
  private anonId: string;
  private userId: string | undefined;
  private groups: Record<string, string> | undefined;
  private sessionId = '';
  private page: PageInfo | null = null;
  private pageSeq = 0;
  private routeOverride: { path: string; route: string } | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private flushedOnce = false;
  private liveUntil = 0;

  constructor(config: ClickloreConfig) {
    this.config = resolveConfig(config);
    this.interactive = interactiveSelector(this.config.trackAttribute);
    this.store = createStore(this.config.storagePrefix);
    this.batcher = new Batcher(this.store);
    this.sessions = new Sessions(this.store, this.config.sessionTimeoutMs);
    // Capture the page's fetch before network instrumentation wraps it.
    this.transport = createTransport(this.config.endpoint, window.fetch.bind(window));
    this.activity = createActivity(document);
    const storedAnon = this.store.get('a');
    this.anonId = isUuid(storedAnon) ? storedAnon : this.newAnonId();
    this.userId = this.store.get('u') ?? undefined;
    const groups = this.store.get('g');
    this.groups = groups ? (JSON.parse(groups) as Record<string, string>) : undefined;
  }

  // ------------------------------------------------------------------ lifecycle

  start(): void {
    if (this.running || !this.allowed()) return;
    this.running = true;
    const c = this.config.capture;
    const modules: Module[] = [];
    if (c.pages) modules.push(pages({ navigate: (r) => this.navigate(r) }));
    if (c.clicks) modules.push(clicks);
    if (c.impressions) modules.push(impressions);
    if (c.forms) modules.push(forms, fieldValues);
    if (c.errors) modules.push(errors);
    if (c.network) modules.push(network);
    if (c.slowInteractions) modules.push(slowInteractions);
    if (c.copy) modules.push(copy);
    for (const m of modules) this.teardowns.push(m(this));
    this.beginPage();
    if (this.batcher.pendingRetries > 0) this.scheduleRetry(0);
  }

  stop(): void {
    if (!this.running) return;
    if (this.page) this.endPage();
    this.flush('normal');
    for (const t of this.teardowns.splice(0)) t();
    this.hooks.length = 0;
    this.activity.dispose();
    this.running = false;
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

  optOut(): void {
    this.store.set('c', 'out');
    this.batcher.clear();
    this.batcher.takeRetries();
    this.stop();
  }

  // ------------------------------------------------------------------ identity

  identify(userId: string, traits?: Record<string, unknown>): void {
    const id = truncate(String(userId), LIMITS.maxIdLength);
    if (!id) return;
    if (id !== this.userId) {
      // Events captured so far belong to the previous identity.
      this.flush('normal');
      this.userId = id;
      this.store.set('u', id);
    }
    if (traits) this.batcher.setTraits(sanitizeProps(traits));
    this.emit({ t: 'id' });
  }

  group(type: string, id: string): void {
    this.flush('normal');
    this.groups = {
      ...this.groups,
      [truncate(type, LIMITS.maxNameLength)]: truncate(String(id), LIMITS.maxIdLength),
    };
    this.store.set('g', JSON.stringify(this.groups));
  }

  reset(): void {
    this.flush('normal');
    this.userId = undefined;
    this.groups = undefined;
    this.store.remove('u');
    this.store.remove('g');
    this.anonId = this.newAnonId();
    this.sessionId = this.sessions.start(Date.now());
  }

  get anonymousId(): string {
    return this.anonId;
  }

  get currentSessionId(): string {
    return this.sessionId || this.sessions.current(Date.now()).id;
  }

  private newAnonId(): string {
    const id = uuidv4();
    this.store.set('a', id);
    return id;
  }

  // ------------------------------------------------------------------ events

  track(name: string, props?: Record<string, unknown>): void {
    const n = clean(name, LIMITS.maxNameLength);
    if (!n) return;
    const pr = sanitizeProps(props);
    this.emit(Object.keys(pr).length > 0 ? { t: 'cu', n, pr } : { t: 'cu', n });
  }

  emit(input: EventInput): void {
    if (!this.running) return;
    const now = Date.now();
    const session = this.sessions.current(now);
    if (session.id !== this.sessionId) {
      if (this.sessionId) this.flush('normal');
      this.sessionId = session.id;
      if (session.isNew) this.push(this.sessionStart(now));
    }
    this.push({ ...input, ts: now, p: this.currentRoute() } as WireEvent);
  }

  private push(event: WireEvent): void {
    if (this.config.debug) console.debug('[clicklore]', event.t, event);
    this.batcher.push(event, this.page?.seq ?? this.pageSeq);
    if (this.batcher.size >= this.config.flushAt) queueMicrotask(() => this.flush('normal'));
    else this.scheduleFlush();
  }

  private sessionStart(now: number): WireEvent {
    const params = new URLSearchParams(location.search);
    const utm: Record<string, string> = {};
    for (const [k, v] of params) {
      if (k.startsWith('utm_') && v)
        utm[truncate(k.slice(4), LIMITS.maxNameLength)] = truncate(v, 200);
    }
    const event: WireEvent = {
      t: 'ss',
      ts: now,
      p: this.currentRoute(),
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
    const route = this.currentRoute();
    let d = this.described.get(el);
    // Fallback identities depend on the route; annotated/tracked ones don't.
    const stable = d !== undefined && (d.def.s !== undefined || d.def.tr !== undefined);
    if (!d || (!stable && d.route !== route)) {
      d = { ...describe(el, this.describeOptions(route)), route };
      this.described.set(el, d);
      this.batcher.define(d.def);
      return { el: d.def.id };
    }
    this.batcher.define(d.def);
    if (!stable) return { el: d.def.id };
    // Stable identities survive caption changes; the current caption travels as a variant.
    const label = labelOf(el, d.def.k, this.config.maskAllText);
    return label && label !== d.def.l ? { el: d.def.id, lb: label } : { el: d.def.id };
  }

  private describeOptions(route: string) {
    return { route, trackAttr: this.config.trackAttribute, maskAllText: this.config.maskAllText };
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
    if (this.page && this.page.path === location.pathname && this.page.route !== route) {
      this.page.route = route;
      this.batcher.rewriteRoute(this.page.seq, route);
    }
  }

  private navigate(reason: NavReason): void {
    this.activity.signal();
    if (reason === 'restore') {
      if (!this.page) this.beginPage();
      return;
    }
    if (reason !== 'unload' && this.page?.path === location.pathname) return;
    if (this.page) this.endPage();
    if (reason !== 'unload') this.beginPage();
  }

  private beginPage(): void {
    const path = location.pathname;
    this.page = { seq: ++this.pageSeq, route: this.route(), path, start: Date.now() };
    const title = clean(document.title, LIMITS.maxNameLength);
    this.emit(title ? { t: 'pv', pa: path, ti: title } : { t: 'pv', pa: path });
    for (const h of this.hooks) h.start?.(this.page);
  }

  private endPage(): void {
    const page = this.page;
    if (!page) return;
    for (const h of this.hooks) h.end?.(page);
    this.page = null;
  }

  // ------------------------------------------------------------------ delivery

  private scheduleFlush(): void {
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => this.flush('normal'), this.flushDelay());
  }

  private flushDelay(): number {
    if (Date.now() < this.liveUntil) return Math.min(LIVE_FLUSH_MS, this.config.flushIntervalMs);
    if (!this.flushedOnce) return Math.min(FIRST_FLUSH_MS, this.config.flushIntervalMs);
    return this.config.flushIntervalMs;
  }

  flush(mode: 'normal' | 'unload'): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    for (;;) {
      const batch = this.batcher.take({
        anonId: this.anonId,
        sessionId: this.sessionId || this.sessions.current(Date.now()).id,
        userId: this.userId,
        groups: this.groups,
      });
      if (!batch) return;
      if (mode === 'unload') {
        if (!this.transport.beacon(batch)) this.batcher.saveForRetry(batch, 0);
      } else {
        this.flushedOnce = true;
        void this.transport.send(batch).then(({ result, live }) => {
          if (live) this.liveUntil = Date.now() + LIVE_WINDOW_MS;
          if (result !== 'retry') return;
          this.batcher.saveForRetry(batch, 1);
          this.scheduleRetry();
        });
      }
    }
  }

  private scheduleRetry(delay = RETRY_BASE_MS * 2 ** Math.min(this.retryAttempt, 5)): void {
    if (this.retryTimer !== null) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.retry();
    }, delay);
  }

  private async retry(): Promise<void> {
    let failed = false;
    for (const stored of this.batcher.takeRetries()) {
      const { result } = await this.transport.send(stored.batch);
      if (result === 'retry') {
        failed = true;
        this.batcher.saveForRetry(stored.batch, stored.attempts + 1);
      }
    }
    this.retryAttempt = failed ? this.retryAttempt + 1 : 0;
    if (failed) this.scheduleRetry();
  }
}
