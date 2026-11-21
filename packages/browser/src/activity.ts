import { type Activity, listen } from './context';
import { safe } from './safe';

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
  let offs: Array<() => void> = [];
  const signal = safe(() => {
    for (const w of open) w.active = true;
  });

  function start() {
    if (observer) return;
    observer = new MutationObserver(signal);
    observer.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    // Clicking text moves the caret asynchronously, so selection changes don't count.
    offs = [listen(doc, 'focusin', signal), listen(doc, 'scroll', signal)];
    if (doc.defaultView) offs.push(listen(doc.defaultView, 'blur', signal, { capture: false }));
  }

  function stop() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
    for (const off of offs.splice(0)) off();
  }

  return {
    signal,
    watch(ms, done) {
      const w: WatchWindow = { active: false };
      open.add(w);
      start();
      const finish = safe(() => {
        if (!open.delete(w)) return;
        clearTimeout(timer);
        if (open.size === 0) stop();
        done(w.active);
      });
      const timer = setTimeout(finish, ms);
      return finish;
    },
    dispose() {
      open.clear();
      stop();
    },
  };
}
