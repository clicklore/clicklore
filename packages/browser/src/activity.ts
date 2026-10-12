import type { Activity } from './context';

/** One open watch window: did anything happen while it was open? */
interface WatchWindow {
  active: boolean;
}

/**
 * Detects whether the page reacted to a user action. Observers only run while at least one watch
 * window is open, so idle pages pay nothing.
 */
export function createActivity(doc: Document): Activity & { dispose(): void } {
  const open = new Set<WatchWindow>();
  let observer: MutationObserver | null = null;
  const signal = () => {
    for (const w of open) w.active = true;
  };
  // Not `selectionchange`: clicking text moves the caret asynchronously, which is not a reaction.
  const events = ['focusin', 'scroll'] as const;

  function start() {
    if (observer) return;
    observer = new MutationObserver(signal);
    observer.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    for (const type of events) doc.addEventListener(type, signal, true);
    doc.defaultView?.addEventListener('blur', signal);
  }

  function stop() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
    for (const type of events) doc.removeEventListener(type, signal, true);
    doc.defaultView?.removeEventListener('blur', signal);
  }

  return {
    signal,
    watch(ms, done) {
      const w: WatchWindow = { active: false };
      open.add(w);
      start();
      const finish = () => {
        if (!open.delete(w)) return;
        clearTimeout(timer);
        if (open.size === 0) stop();
        done(w.active);
      };
      const timer = setTimeout(finish, ms);
      return finish;
    },
    dispose() {
      open.clear();
      stop();
    },
  };
}
