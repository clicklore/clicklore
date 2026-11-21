import type { WireEvent } from '@clicklore/protocol';
import type { ResolvedConfig } from './config';
import { safe } from './safe';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before the client stamps it with time and route. */
export type EventInput = DistributiveOmit<WireEvent, 'ts' | 'p'>;

/** Reference to a described element, ready to spread into an element event. */
export interface ElementRef {
  el: string;
  lb?: string;
}

/** A click, as the likely cause of what follows it (errors, failed requests). */
export interface Click {
  time: number;
  ref: ElementRef;
  /** set once an error was attributed to this click, so one click yields one error_click */
  errored: boolean;
  /** failed requests attributed to this click so far */
  failures: number;
}

/** Why a page ended (or, for `restore`, came back from the back/forward cache). */
export type NavReason = 'push' | 'replace' | 'pop' | 'unload' | 'restore';

export interface PageInfo {
  seq: number;
  route: string;
  path: string;
  sanitizedPath: string;
  start: number;
}

export interface PageHooks {
  start?(page: PageInfo): void;
  /** Runs before the page_leave event is emitted, while the ending page is still current. */
  end?(page: PageInfo, reason: NavReason): void;
  /**
   * The tab was hidden and is about to be flushed. Mobile browsers may discard a hidden tab
   * without any further event, so report what is already final.
   */
  hidden?(page: PageInfo): void;
  /** The page's route arrived late (`setRoute`): ids computed under the old route are stale. */
  route?(page: PageInfo): void;
}

/** Signals that something happened in response to a user action (used for dead-click detection). */
export interface Activity {
  signal(): void;
  /**
   * Calls back after `ms` with whether any activity was observed in that window. The returned
   * function ends the window early (the callback still runs once).
   */
  watch(ms: number, done: (active: boolean) => void): () => void;
}

/** What capture modules can do. Each module is a function `(ctx) => teardown`. */
export interface Ctx {
  readonly config: ResolvedConfig;
  /** CSS selector matching interactive elements. */
  readonly interactive: string;
  readonly activity: Activity;
  emit(event: EventInput): void;
  ref(el: Element): ElementRef;
  onPage(hooks: PageHooks): void;
  /** Records a click as the cause of what follows; only the clicks module calls this. */
  markClick(ref: ElementRef): void;
  /**
   * The last click if it happened at most `windowMs` ago. Take it when the effect starts (e.g. a
   * request is sent), so a later click cannot steal the attribution.
   */
  recentClick(windowMs: number): Click | null;
}

export type Module = (ctx: Ctx) => () => void;

/** `addEventListener` returning its own removal, so modules can collect teardowns. */
export function listen<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: AddEventListenerOptions,
): () => void;
export function listen(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: AddEventListenerOptions,
): () => void {
  const opts = { capture: true, passive: true, ...options };
  const guarded = safe(handler);
  safe(() => target.addEventListener(type, guarded, opts))();
  return safe(() => target.removeEventListener(type, guarded, opts));
}
