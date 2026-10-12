import { type Ctx, listen, type Module } from '../context';
import { contextElement, isIgnored } from '../elements';

/** Copying is a strong "this was useful" signal. Only the element is recorded, never the text. */
export const copy: Module = (ctx: Ctx) =>
  listen(document, 'copy', () => {
    const selection = document.getSelection();
    const el = contextElement(selection?.anchorNode ?? null, ctx.config.trackAttribute);
    if (!el || isIgnored(el)) return;
    ctx.emit({ t: 'cp', ...ctx.ref(el) });
  });
