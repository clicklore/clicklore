import { Client } from './client';
import type { ClickloreConfig } from './config';

export type { CaptureOptions, ClickloreConfig } from './config';
export { SDK_VERSION } from './config';

/**
 * Page-wide slot claimed by the running copy of the SDK. A page can load two copies (script tag
 * plus npm, or two tags); both capturing would count everything twice.
 */
const SLOT: unique symbol = Symbol.for('clicklore');
type Slot = { [SLOT]?: Client };

let client: Client | null = null;
let warned = false;
/** Calls made before `init()` (e.g. identify in a provider that renders first) are replayed. */
const pending: Array<(c: Client) => void> = [];

function withClient(fn: (c: Client) => void): void {
  // On the server this module lives as long as the process: queueing would mix up requests.
  if (typeof window === 'undefined') return;
  if (client) fn(client);
  else if (pending.length < 100) pending.push(fn);
}

/**
 * Starts capturing. Safe to call during SSR (no-op) and more than once (later calls are ignored).
 * When another copy of the SDK already runs on the page, this one warns and stays inactive.
 */
export function init(config: ClickloreConfig): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || client) return;
  const slot = globalThis as Slot;
  if (slot[SLOT]) {
    if (!warned)
      console.warn('[clicklore] another copy of the SDK is already running; ignoring init()');
    warned = true;
    return;
  }
  client = new Client(config);
  slot[SLOT] = client;
  client.start();
  for (const fn of pending.splice(0)) fn(client);
}

/** Records a custom event. */
export function track(name: string, props?: Record<string, unknown>): void {
  withClient((c) => c.track(name, props));
}

/** Associates this visitor with your user id; traits (email, plan…) show up on their profile. */
export function identify(userId: string, traits?: Record<string, unknown>): void {
  withClient((c) => c.identify(userId, traits));
}

/** Associates this visitor with a group, e.g. `group('org', 'acme')`. */
export function group(type: string, id: string): void {
  withClient((c) => c.group(type, id));
}

/** Forgets the identified user (call on logout). */
export function reset(): void {
  withClient((c) => c.reset());
}

/** Tells Clicklore the route template for the current URL, e.g. `/projects/[id]`. */
export function setRoute(template: string): void {
  withClient((c) => c.setRoute(template));
}

export function optIn(): void {
  withClient((c) => c.optIn());
}

export function optOut(): void {
  withClient((c) => c.optOut());
}

/** Sends queued events now. */
export function flush(): void {
  client?.flush('normal');
}

/** Stops capturing and removes all listeners and patches. */
export function shutdown(): void {
  if (!client) return;
  client.stop();
  const slot = globalThis as Slot;
  if (slot[SLOT] === client) delete slot[SLOT];
  client = null;
}

export function getAnonymousId(): string | null {
  return client?.anonymousId ?? null;
}

export function getSessionId(): string | null {
  return client?.currentSessionId ?? null;
}

/**
 * The public API as one object: what framework adapters hand out (e.g. `useClicklore()`), so
 * every adapter exposes the same functions.
 */
export const clicklore = {
  track,
  identify,
  group,
  reset,
  setRoute,
  optIn,
  optOut,
  flush,
  shutdown,
  getAnonymousId,
  getSessionId,
} as const;

export type ClickloreApi = typeof clicklore;
