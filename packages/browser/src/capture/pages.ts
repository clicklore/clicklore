import { type Ctx, listen, type Module } from '../context';

/** Leaving a page via "back" this soon after arriving counts as a quick back. */
const QUICK_BACK_MS = 5000;

export type NavReason = 'push' | 'replace' | 'pop' | 'unload' | 'restore';

export interface Navigator_ {
  navigate(reason: NavReason): void;
}

function scrollDepth(): number {
  const doc = document.documentElement;
  const height = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  if (height <= 0) return 100;
  return Math.min(100, Math.round(((window.scrollY + window.innerHeight) / height) * 100));
}

/**
 * Page lifecycle: SPA navigation (History API), visible time, scroll depth and quick backs.
 * Page start/end themselves are owned by the client so every module sees the same boundaries.
 */
export function pages(nav: Navigator_): Module {
  return (ctx: Ctx) => {
    let visibleMs = 0;
    let visibleSince = 0;
    let maxScroll = 0;
    let scrollQueued = false;
    let lastReason: NavReason = 'push';

    const pauseVisible = () => {
      if (visibleSince) visibleMs += Date.now() - visibleSince;
      visibleSince = 0;
    };
    const resumeVisible = () => {
      if (!visibleSince && document.visibilityState === 'visible') visibleSince = Date.now();
    };

    ctx.onPage({
      start() {
        visibleMs = 0;
        visibleSince = 0;
        resumeVisible();
        maxScroll = scrollDepth();
      },
      end(page) {
        pauseVisible();
        ctx.emit({ t: 'pl', d: visibleMs, sd: maxScroll });
        const stayed = Date.now() - page.start;
        if (lastReason === 'pop' && stayed < QUICK_BACK_MS) ctx.emit({ t: 'qb', d: stayed });
      },
    });

    const go = (reason: NavReason) => {
      lastReason = reason;
      nav.navigate(reason);
    };

    const history = window.history;
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    const patchedPush = function (this: History, ...args: Parameters<History['pushState']>) {
      originalPush.apply(this, args);
      go('push');
    };
    const patchedReplace = function (this: History, ...args: Parameters<History['replaceState']>) {
      originalReplace.apply(this, args);
      go('replace');
    };
    history.pushState = patchedPush;
    history.replaceState = patchedReplace;

    const offs = [
      listen(window, 'popstate', () => go('pop')),
      listen(window, 'scroll', () => {
        if (scrollQueued) return;
        scrollQueued = true;
        requestAnimationFrame(() => {
          scrollQueued = false;
          maxScroll = Math.max(maxScroll, scrollDepth());
        });
      }),
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          pauseVisible();
          ctx.flush('unload');
        } else {
          resumeVisible();
        }
      }),
      listen(window, 'pagehide', () => {
        lastReason = 'unload';
        nav.navigate('unload');
        ctx.flush('unload');
      }),
      listen(window, 'pageshow', (e) => {
        if (e.persisted) nav.navigate('restore');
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
