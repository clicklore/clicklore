import { ANNOTATION_ATTR, formatAnnotation } from '@clicklore/protocol';
import type { CompilerOptions } from '@vue/compiler-sfc';
import {
  fileComponent,
  INTERACTIVE_ROLES,
  isInteractiveTag,
  isSkippedTag,
  relativeSource,
} from './heuristics';

// compiler-sfc re-exports CompilerOptions, but not NodeTransform or the AST enums.
type NodeTransform = NonNullable<CompilerOptions['nodeTransforms']>[number];
type VueNode = Parameters<NodeTransform>[0];
type VueElement = Extract<VueNode, { type: 1 }>;
type Directive = Extract<VueElement['props'][number], { type: 7 }>;

const INTERACTION_EVENTS = new Set(['click', 'submit', 'change', 'input', 'keydown']);
/** Events that make an element a click target (the `*` flag); see `isClickProp` for JSX. */
const CLICK_EVENTS = new Set([
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
]);

function directiveArgument(prop: Directive): string | undefined {
  return prop.arg?.type === 4 && prop.arg.isStatic ? prop.arg.content : undefined;
}

export function clickloreVue(options: { root?: string } = {}): NodeTransform {
  const root = options.root ?? process.cwd();
  let lastFilename: string | undefined;
  let component = '';
  let source = '';

  return (node, context) => {
    if (node.type !== 1 /* ELEMENT */ || (node.tagType !== 0 && node.tagType !== 1)) return;
    if (isSkippedTag(node.tag)) return;
    const isComponent = node.tagType === 1;
    let interactive = false;
    let clickable = false;
    let navigation = false;
    let role = false;
    for (const prop of node.props) {
      if (prop.type === 6 /* ATTRIBUTE */) {
        if (prop.name === ANNOTATION_ATTR) return;
        if (prop.name === 'href' || (isComponent && prop.name === 'to')) navigation = true;
        if (prop.name === 'role') role = INTERACTIVE_ROLES.has(prop.value?.content ?? '');
      } else {
        const argument = directiveArgument(prop);
        if (prop.name === 'bind') {
          if (argument === ANNOTATION_ATTR) return;
          if (argument === 'href' || (isComponent && argument === 'to')) navigation = true;
        }
        if (prop.name === 'on' && argument) {
          if (INTERACTION_EVENTS.has(argument) || CLICK_EVENTS.has(argument)) interactive = true;
          if (CLICK_EVENTS.has(argument)) clickable = true;
        }
      }
    }
    if (
      !interactive &&
      !navigation &&
      !(role && !isComponent) &&
      !isInteractiveTag(node.tag, isComponent)
    ) {
      return;
    }
    if (context.filename !== lastFilename) {
      lastFilename = context.filename;
      component = fileComponent(context.filename);
      source = relativeSource(context.filename, root);
    }
    const { loc } = node;
    node.props.push({
      type: 6 /* ATTRIBUTE */,
      name: ANNOTATION_ATTR,
      nameLoc: loc,
      value: {
        type: 2 /* TEXT */,
        content: formatAnnotation({
          interactive: clickable,
          component,
          source: `${source}:${loc.start.line}`,
        }),
        loc,
      },
      loc,
    });
  };
}
