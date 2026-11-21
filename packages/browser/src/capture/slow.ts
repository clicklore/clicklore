import type { Ctx, Module } from '../context';
import { resolveTarget } from '../elements';
import { safe } from '../safe';

interface EventTimingEntry extends PerformanceEntry {
  interactionId?: number;
  target?: Node | null;
}

function pathOf(node: Node): EventTarget[] {
  const path: EventTarget[] = [];
  for (let cur: Node | null = node; cur; cur = cur.parentNode) path.push(cur);
  return path;
}

/** Interactions whose visual response took ≥ `slowInteractionMs` (Event Timing API, as used by INP). */
export const slowInteractions: Module = (ctx: Ctx) => {
  if (
    typeof PerformanceObserver === 'undefined' ||
    !PerformanceObserver.supportedEntryTypes?.includes('event')
  ) {
    return () => undefined;
  }
  const reported = new Set<number>();
  const observer = new PerformanceObserver(
    safe((list: PerformanceObserverEntryList) => {
      for (const entry of list.getEntries() as EventTimingEntry[]) {
        const id = entry.interactionId;
        if (!id || reported.has(id) || entry.duration < ctx.config.slowInteractionMs) continue;
        const target = entry.target;
        if (!target) continue;
        const el = resolveTarget(pathOf(target), ctx.interactive);
        if (!el) continue;
        reported.add(id);
        ctx.emit({ t: 'si', ...ctx.ref(el), d: Math.round(entry.duration) });
      }
    }),
  );
  observer.observe({
    type: 'event',
    durationThreshold: 104,
    buffered: false,
  } as PerformanceObserverInit);
  return () => observer.disconnect();
};
