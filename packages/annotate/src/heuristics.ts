import { basename, extname, relative } from 'node:path';

const INTRINSIC_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  'form',
  'option',
]);

const SKIPPED_TAGS = new Set(['html', 'head', 'body', 'script', 'style', 'meta', 'title', 'link']);
const SKIPPED_COMPONENTS = new Set(['Fragment', 'Suspense', 'StrictMode', 'Profiler']);
const COMPONENT_SUFFIX =
  /(Button|Link|NavLink|MenuItem|Item|Tab|Trigger|Checkbox|Switch|Radio|Select|Input|Textarea|Toggle|Option|Chip|Action)$/;
const CONTEXT_SUFFIX = /(Provider|Consumer|Context)$/;
/** Props that make an element worth annotating. */
const INTERACTION_PROP =
  /^on(Click|DoubleClick|MouseDown|MouseUp|PointerDown|PointerUp|TouchStart|TouchEnd|KeyDown|KeyUp|Submit|Change|Input|Select|CheckedChange|ValueChange|Toggle)$/;
/**
 * Props that make an element a click target (the `*` flag). Form-level handlers such as onSubmit or
 * onChange don't: otherwise clicks on a form's empty space would count as clicks on the form.
 */
const CLICK_PROP =
  /^on(Click|DoubleClick|MouseDown|MouseUp|PointerDown|PointerUp|TouchStart|TouchEnd)$/;

function withoutCapture(name: string): string {
  return name.endsWith('Capture') ? name.slice(0, -7) : name;
}

export const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'checkbox',
  'radio',
  'switch',
  'option',
  'combobox',
  'treeitem',
]);

export function isInteractionProp(name: string): boolean {
  return INTERACTION_PROP.test(withoutCapture(name));
}

export function isClickProp(name: string): boolean {
  return CLICK_PROP.test(withoutCapture(name));
}

export function isSkippedTag(tag: string): boolean {
  const last = tag.slice(tag.lastIndexOf('.') + 1);
  return SKIPPED_TAGS.has(tag) || SKIPPED_COMPONENTS.has(last) || CONTEXT_SUFFIX.test(last);
}

export function isInteractiveTag(tag: string, component: boolean): boolean {
  return component ? COMPONENT_SUFFIX.test(tag) : INTRINSIC_TAGS.has(tag);
}

export function fileComponent(filename: string): string {
  const normalized = filename.replaceAll('\\', '/');
  const stem = basename(normalized, extname(normalized));
  return (
    stem
      .split(/[^a-zA-Z0-9]+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('') || 'Component'
  );
}

export function relativeSource(filename: string, root: string): string {
  return relative(root, filename).replaceAll('\\', '/');
}
