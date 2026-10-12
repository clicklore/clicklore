import type { WireEvent } from '@clicklore/protocol';
import type { ResolvedConfig } from './config';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** An event before the client stamps it with time and route. */
export type EventInput = DistributiveOmit<WireEvent, 'ts' | 'p'>;

/** Reference to a described element, ready to spread into an element event. */
export interface ElementRef {
  el: string;
  lb?: string;
}

export interface LastClick {
  time: number;
  ref: ElementRef;
  /** set once an error was attributed to this click, so one click yields one error_click */
  errored: boolean;
  failures: number;
}

export interface PageInfo {
  seq: number;
  route: string;
  path: string;
  start: number;
}

export interface PageHooks {
  start?(page: PageInfo): void;
  /** Runs before the page_leave event is emitted, while the ending page is still current. */
  end?(page: PageInfo): void;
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
  lastClick: LastClick | null;
  flush(mode: 'normal' | 'unload'): void;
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
): () => void {
  const opts = { capture: true, passive: true, ...options };
  target.addEventListener(type, handler, opts);
  return () => target.removeEventListener(type, handler, opts);
}
