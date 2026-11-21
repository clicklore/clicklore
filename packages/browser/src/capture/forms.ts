import { type Ctx, type ElementRef, listen, type Module } from '../context';
import { isIgnored } from '../elements';
import { safe } from '../safe';

const FIELD =
  'input:not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable=true]';
/** Frameworks mark fields invalid asynchronously after a submit attempt. */
const ARIA_INVALID_DELAY_MS = 400;

interface FormState {
  ref: ElementRef;
  fields: Set<string>;
  last: string;
  submitted: boolean;
}

function fieldOf(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const field = target.closest(FIELD);
  return field && !isIgnored(field) ? field : null;
}

/**
 * Field interaction without values: which fields users type into, which fail validation, which
 * forms get submitted and which get abandoned.
 */
export const forms: Module = (ctx: Ctx) => {
  let touched = new Set<string>();
  let invalid = new Set<string>();
  let formStates = new Map<HTMLFormElement, FormState>();

  function stateOf(form: HTMLFormElement): FormState {
    let state = formStates.get(form);
    if (!state) {
      state = { ref: ctx.ref(form), fields: new Set(), last: '', submitted: false };
      formStates.set(form, state);
    }
    return state;
  }

  function fieldError(field: Element) {
    if (isIgnored(field)) return;
    const ref = ctx.ref(field);
    if (invalid.has(ref.el)) return;
    invalid.add(ref.el);
    ctx.emit({ t: 'fe', ...ref });
  }

  function checkAriaInvalid(scope: ParentNode) {
    setTimeout(
      safe(() => {
        for (const field of scope.querySelectorAll('[aria-invalid="true"]')) fieldError(field);
      }),
      ARIA_INVALID_DELAY_MS,
    );
  }

  ctx.onPage({
    start() {
      touched = new Set();
      invalid = new Set();
      formStates = new Map();
    },
    end() {
      for (const state of formStates.values()) {
        if (state.submitted || state.fields.size === 0) continue;
        ctx.emit({ t: 'fb', ...state.ref, n: state.fields.size, lf: state.last });
      }
    },
  });

  const offs = [
    listen(document, 'input', (e) => {
      if (!e.isTrusted) return;
      const field = fieldOf(e.target);
      if (!field) return;
      const ref = ctx.ref(field);
      if (!touched.has(ref.el)) {
        touched.add(ref.el);
        ctx.emit({ t: 'fi', ...ref });
      }
      const form = (field as HTMLInputElement).form;
      if (form) {
        const state = stateOf(form);
        state.fields.add(ref.el);
        state.last = ref.el;
      }
    }),
    // `invalid` does not bubble, but capture-phase listeners on the document still see it.
    listen(document, 'invalid', (e) => {
      const field = fieldOf(e.target);
      if (field) fieldError(field);
    }),
    listen(document, 'focusout', (e) => {
      const field = fieldOf(e.target);
      if (field?.getAttribute('aria-invalid') === 'true') fieldError(field);
    }),
    listen(document, 'submit', (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || isIgnored(form)) return;
      const state = stateOf(form);
      state.submitted = true;
      ctx.emit({ t: 'fs', ...state.ref });
      checkAriaInvalid(form);
    }),
  ];

  return () => {
    for (const off of offs) off();
  };
};
