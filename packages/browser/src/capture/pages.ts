import { type Ctx, listen, type Module, type NavReason } from '../context';

/** Leaving a page via "back" this soon after arriving counts as a quick back. */
const QUICK_BACK_MS = 5000;

export interface PageNavigator {
  navigate(reason: NavReason): void;
}

function scrollDepth(): number {
  const doc = document.documentElement;
  const height = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  if (height <= 0) return 100;
  return Math.min(100, Math.round(((window.scrollY + window.innerHeight) / height) * 100));
}

/**
 * SPA navigation (History API), visible time, scroll depth and quick backs. Page start/end
 * themselves (including unload and the back/forward cache) are owned by the client, so every
 * module sees the same boundaries.
 *
 * Known gap: `page_leave` is final only when the page ends. A hidden mobile tab that the browser
 * discards never ends, so its visible time and scroll depth are lost (as are form abandons).
 * Reporting on `visibilitychange` instead needs repeated, cumulative values per page view that
 * the server de-duplicates (max per page view); today's rollups sum every `pl` they receive.
 */
export function pages(nav: PageNavigator): Module {
  return (ctx: Ctx) => {
    let visibleMs = 0;
    let visibleSince = 0;
    let maxScroll = 0;
    let scrollQueued = false;

    const pauseVisible = () => {
      if (visibleSince) visibleMs += Date.now() - visibleSince;
      visibleSince = 0;
    };
    const resumeVisible = () => {
      if (!visibleSince && document.visibilityState === 'visible') visibleSince = Date.now();
    };
    const measureScroll = () => {
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(() => {
        scrollQueued = false;
        maxScroll = Math.max(maxScroll, scrollDepth());
      });
    };

    ctx.onPage({
      start() {
        visibleMs = 0;
        visibleSince = 0;
        resumeVisible();
        // On SPA navigation the URL changes before the router renders the new page and resets
        // the scroll position: measuring now would report the previous page's depth.
        maxScroll = 0;
        measureScroll();
      },
      end(page, reason) {
        pauseVisible();
        ctx.emit({ t: 'pl', d: visibleMs, sd: maxScroll });
        const stayed = Date.now() - page.start;
        if (reason === 'pop' && stayed < QUICK_BACK_MS) ctx.emit({ t: 'qb', d: stayed });
      },
    });

    const history = window.history;
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    const patchedPush = function (this: History, ...args: Parameters<History['pushState']>) {
      originalPush.apply(this, args);
      nav.navigate('push');
    };
    const patchedReplace = function (this: History, ...args: Parameters<History['replaceState']>) {
      originalReplace.apply(this, args);
      nav.navigate('replace');
    };
    history.pushState = patchedPush;
    history.replaceState = patchedReplace;

    const offs = [
      listen(window, 'popstate', () => nav.navigate('pop')),
      listen(window, 'scroll', measureScroll),
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState === 'hidden') pauseVisible();
        else resumeVisible();
      }),
    ];

    return () => {
      // Only unpatch if nobody wrapped our patch afterwards; otherwise we'd drop their wrapper.
      if (history.pushState === patchedPush) history.pushState = originalPush;
      if (history.replaceState === patchedReplace) history.replaceState = originalReplace;
      for (const off of offs) off();
    };
  };
}
