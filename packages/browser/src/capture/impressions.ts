import { LIMITS } from '@clicklore/protocol';
import type { Ctx, Module } from '../context';
import { isIgnored } from '../elements';
import { safe } from '../safe';

/** Fraction of an element that must be on screen to count as seen. */
const VISIBLE_RATIO = 0.5;
/** Added DOM nodes are scanned in idle time, batched. */
const SCAN_DELAY_MS = 250;

/**
 * Records which interactive elements users actually saw, once per page view. This is what turns
 * click counts into usage rates and makes "nobody uses this" distinguishable from "nobody sees this".
 *
 * Reported when the page ends and whenever the tab is hidden (a hidden mobile tab may be discarded
 * without ending), each element at most once per page view.
 */
export const impressions: Module = (ctx: Ctx) => {
  if (typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }

  /** Seen and not reported yet, with their ids (refreshed when the route arrives late). */
  let seen = new Map<Element, string>();
  let reported = new Set<string>();
  let observed = new WeakSet<Element>();
  let pending: Element[] = [];
  let scanTimer: ReturnType<typeof setTimeout> | null = null;

  function onEntries(entries: IntersectionObserverEntry[]) {
    for (const entry of entries) {
      if (!entry.isIntersecting || entry.intersectionRatio < VISIBLE_RATIO) continue;
      io.unobserve(entry.target);
      if (isIgnored(entry.target)) continue;
      if (seen.size + reported.size >= LIMITS.maxImpressionsPerEvent) continue;
      seen.set(entry.target, ctx.ref(entry.target).el);
    }
  }

  const io = new IntersectionObserver(safe(onEntries), { threshold: VISIBLE_RATIO });

  function observe(el: Element) {
    if (observed.has(el) || isIgnored(el)) return;
    observed.add(el);
    io.observe(el);
  }

  function scan(root: ParentNode) {
    if (root instanceof Element && root.matches(ctx.interactive)) observe(root);
    for (const el of root.querySelectorAll(ctx.interactive)) observe(el);
  }

  function flushPending() {
    scanTimer = null;
    const roots = pending;
    pending = [];
    for (const root of roots) if (root.isConnected) scan(root);
  }

  function report() {
    // Visibility changes the observer has not delivered yet.
    onEntries(io.takeRecords());
    const els: string[] = [];
    for (const id of seen.values()) {
      if (reported.has(id)) continue;
      reported.add(id);
      els.push(id);
    }
    seen = new Map();
    if (els.length > 0) ctx.emit({ t: 'im', els });
  }

  const mo = new MutationObserver(
    safe((records: MutationRecord[]) => {
      for (const record of records) {
        for (const node of record.addedNodes) if (node instanceof Element) pending.push(node);
      }
      if (pending.length > 0 && scanTimer === null)
        scanTimer = setTimeout(safe(flushPending), SCAN_DELAY_MS);
    }),
  );

  ctx.onPage({
    start() {
      // Elements that persist across SPA navigations (nav bars) count again on the new page.
      io.disconnect();
      seen = new Map();
      reported = new Set();
      observed = new WeakSet();
      scan(document);
    },
    hidden: report,
    end: report,
    route() {
      for (const el of seen.keys()) seen.set(el, ctx.ref(el).el);
    },
  });

  mo.observe(document.documentElement, { childList: true, subtree: true });

  return () => {
    mo.disconnect();
    io.disconnect();
    if (scanTimer !== null) clearTimeout(scanTimer);
  };
};
