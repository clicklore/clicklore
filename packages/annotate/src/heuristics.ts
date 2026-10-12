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

/**
 * HTML and SVG elements. Lowercase JSX tags outside this set belong to non-DOM renderers
 * (react-three-fiber's `<mesh onClick>`) and are left alone; custom elements qualify by their `-`.
 */
const DOM_TAGS = new Set(
  [
    'a abbr address area article aside audio b bdi bdo blockquote body br button canvas caption',
    'cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset',
    'figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input',
    'ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup',
    'option output p picture pre progress q rp rt ruby s samp script search section select slot',
    'small source span strong style sub summary sup table tbody td template textarea tfoot th',
    'thead time title tr track u ul var video wbr',
    // SVG
    'svg g path circle ellipse line polygon polyline rect text tspan textPath use image',
    'foreignObject symbol',
  ]
    .join(' ')
    .split(' '),
);

const SKIPPED_TAGS = new Set(['html', 'head', 'body', 'script', 'style', 'meta', 'title', 'link']);
const SKIPPED_COMPONENTS = new Set(['Fragment', 'Suspense', 'StrictMode', 'Profiler']);
const COMPONENT_SUFFIX =
  /(Button|Btn|Link|NavLink|MenuItem|Item|Tab|Trigger|Checkbox|Switch|Radio|Select|Input|Textarea|Toggle|Option|Chip|Action)$/;
const CONTEXT_SUFFIX = /(Provider|Consumer|Context)$/;

/**
 * Events that make an element worth annotating, as `[DOM/Vue event, React prop, click target]`.
 * Click targets get the `*` flag. Form-level events such as submit or change don't: otherwise
 * clicks on a form's empty space would count as clicks on the form.
 */
const EVENTS: ReadonlyArray<readonly [dom: string, react: string, click: boolean]> = [
  ['click', 'onClick', true],
  ['dblclick', 'onDoubleClick', true],
  ['mousedown', 'onMouseDown', true],
  ['mouseup', 'onMouseUp', true],
  ['pointerdown', 'onPointerDown', true],
  ['pointerup', 'onPointerUp', true],
  ['touchstart', 'onTouchStart', true],
  ['touchend', 'onTouchEnd', true],
  ['keydown', 'onKeyDown', false],
  ['keyup', 'onKeyUp', false],
  ['submit', 'onSubmit', false],
  ['change', 'onChange', false],
  ['input', 'onInput', false],
  ['select', 'onSelect', false],
  ['toggle', 'onToggle', false],
  // Component callbacks (Radix and friends); Vue spells them `@checked-change` or `@checkedChange`.
  ['checkedchange', 'onCheckedChange', false],
  ['valuechange', 'onValueChange', false],
];
const REACT_EVENTS = new Map(EVENTS.map(([, react, click]) => [react, click]));
const VUE_EVENTS = new Map(EVENTS.map(([dom, , click]) => [dom, click]));

function withoutCapture(name: string): string {
  return name.endsWith('Capture') ? name.slice(0, -7) : name;
}

/** `@checked-change` and `@checkedChange` -> `checkedchange`. */
function vueEvent(event: string): string {
  return event.toLowerCase().replaceAll('-', '');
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

/** React props that make an element worth annotating. */
export function isInteractionProp(name: string): boolean {
  return REACT_EVENTS.has(withoutCapture(name));
}

/** React props that make an element a click target (the `*` flag). */
export function isClickProp(name: string): boolean {
  return REACT_EVENTS.get(withoutCapture(name)) === true;
}

/** Vue `@event` names that make an element worth annotating, including component `update:*` events. */
export function isInteractionEvent(event: string): boolean {
  return VUE_EVENTS.has(vueEvent(event)) || event.startsWith('update:');
}

/** Vue `@event` names that make an element a click target (the `*` flag). */
export function isClickEvent(event: string): boolean {
  return VUE_EVENTS.get(vueEvent(event)) === true;
}

export function isSkippedTag(tag: string): boolean {
  const last = tag.slice(tag.lastIndexOf('.') + 1);
  return SKIPPED_TAGS.has(tag) || SKIPPED_COMPONENTS.has(last) || CONTEXT_SUFFIX.test(last);
}

export function isInteractiveTag(tag: string, component: boolean): boolean {
  return component ? COMPONENT_SUFFIX.test(tag) : INTRINSIC_TAGS.has(tag);
}

/** Known HTML/SVG elements and custom elements (`my-button`). */
export function isDomTag(tag: string): boolean {
  return DOM_TAGS.has(tag) || tag.includes('-');
}

/** Vue component tags: `el-button` -> `ElButton`, so heuristics see one spelling. */
export function pascalCase(tag: string): string {
  return tag
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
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
