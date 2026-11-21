import type { ElementKind } from '@clicklore/protocol';
import { type Ctx, type ElementRef, listen, type Module } from '../context';
import { kindOf, resolveTarget } from '../elements';
import { safe } from '../safe';

/** A click is a rage click when ≥3 land within 1s of each other inside a 30px radius. */
const RAGE_WINDOW_MS = 1000;
const RAGE_RADIUS_PX = 30;
const RAGE_MIN_CLICKS = 3;
/** A click with no visible reaction within this window is a dead click. */
const DEAD_WINDOW_MS = 1000;

interface Burst {
  ref: ElementRef;
  x: number;
  y: number;
  n: number;
  last: number;
  timer: ReturnType<typeof setTimeout>;
}

export class RageDetector {
  private burst: Burst | null = null;
  private readonly finish = safe(() => this.end());

  constructor(private readonly onRage: (ref: ElementRef, clicks: number) => void) {}

  add(time: number, x: number, y: number, ref: ElementRef): void {
    const b = this.burst;
    if (b && time - b.last <= RAGE_WINDOW_MS && Math.hypot(x - b.x, y - b.y) <= RAGE_RADIUS_PX) {
      clearTimeout(b.timer);
      b.n++;
      b.last = time;
      b.timer = setTimeout(this.finish, RAGE_WINDOW_MS);
      return;
    }
    this.end();
    this.burst = {
      ref,
      x,
      y,
      n: 1,
      last: time,
      timer: setTimeout(this.finish, RAGE_WINDOW_MS),
    };
  }

  end(): void {
    const b = this.burst;
    if (!b) return;
    clearTimeout(b.timer);
    this.burst = null;
    if (b.n >= RAGE_MIN_CLICKS) this.onRage(b.ref, b.n);
  }
}

/** Controls whose effect is often invisible to the DOM (focus, native state) can't be "dead". */
const NEVER_DEAD: ReadonlySet<ElementKind> = new Set([
  'input',
  'textarea',
  'select',
  'checkbox',
  'radio',
  'option',
  'form',
]);

function canBeDead(el: Element, e: MouseEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (NEVER_DEAD.has(kindOf(el)) || (el as HTMLElement).isContentEditable) return false;
  if (
    el.localName === 'a' &&
    (el.hasAttribute('download') || el.getAttribute('target') === '_blank')
  ) {
    return false;
  }
  return !(el as HTMLButtonElement).disabled;
}

export const clicks: Module = (ctx: Ctx) => {
  const rage = new RageDetector((ref, n) => ctx.emit({ t: 'rc', ...ref, n }));
  /**
   * Open dead-click windows by element id. A burst on one element yields one dead click, not five.
   * Pressing anywhere else closes the other windows early: whatever happens next (focus moving at
   * pointerdown, the next click's effects) reacts to the new interaction, not the old one.
   */
  const watching = new Map<string, { element: Element; finish: () => void }>();

  const offDown = listen(document, 'pointerdown', (e) => {
    const target = e.target instanceof Node ? e.target : null;
    for (const w of watching.values()) {
      if (!target || !w.element.contains(target)) w.finish();
    }
  });

  const off = listen(document, 'click', (e) => {
    if (!e.isTrusted) return;
    const target = resolveTarget(e.composedPath(), ctx.interactive);
    if (!target) return;
    const ref = ctx.ref(target);
    const time = Date.now();
    ctx.emit({ t: 'ck', ...ref });
    ctx.markClick(ref);
    rage.add(time, e.clientX, e.clientY, ref);
    if (canBeDead(target, e) && !watching.has(ref.el)) {
      const finish = ctx.activity.watch(DEAD_WINDOW_MS, (active) => {
        watching.delete(ref.el);
        if (!active) ctx.emit({ t: 'dc', ...ref });
      });
      watching.set(ref.el, { element: target, finish });
    }
  });

  return () => {
    off();
    offDown();
    rage.end();
  };
};
