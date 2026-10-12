import { LIMITS } from '@clicklore/protocol';
import type { Ctx, Module } from '../context';
import { isIgnored } from '../elements';

/** Fraction of an element that must be on screen to count as seen. */
const VISIBLE_RATIO = 0.5;
/** Added DOM nodes are scanned in idle time, batched. */
const SCAN_DELAY_MS = 250;

/**
 * Records which interactive elements users actually saw, once per page view. This is what turns
 * click counts into usage rates and makes "nobody uses this" distinguishable from "nobody sees this".
 */
export const impressions: Module = (ctx: Ctx) => {
  if (typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => undefined;
  }

  let seen = new Set<string>();
  let observed = new WeakSet<Element>();
  let pending: Element[] = [];
  let scanTimer: ReturnType<typeof setTimeout> | null = null;

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < VISIBLE_RATIO) continue;
        io.unobserve(entry.target);
        if (seen.size >= LIMITS.maxImpressionsPerEvent) continue;
        seen.add(ctx.ref(entry.target).el);
      }
    },
    { threshold: VISIBLE_RATIO },
  );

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

  const mo = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) if (node instanceof Element) pending.push(node);
    }
    if (pending.length > 0 && scanTimer === null)
      scanTimer = setTimeout(flushPending, SCAN_DELAY_MS);
  });

  ctx.onPage({
    start() {
      // Elements that persist across SPA navigations (nav bars) count again on the new page.
      io.disconnect();
      seen = new Set();
      observed = new WeakSet();
      scan(document);
    },
    end() {
      flushPending();
      if (seen.size > 0) ctx.emit({ t: 'im', els: [...seen] });
      seen = new Set();
    },
  });

  mo.observe(document.documentElement, { childList: true, subtree: true });

  return () => {
    mo.disconnect();
    io.disconnect();
    if (scanTimer !== null) clearTimeout(scanTimer);
  };
};
