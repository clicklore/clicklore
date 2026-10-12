import { ANNOTATION_ATTR, formatAnnotation } from '@clicklore/protocol';
import type { CompilerOptions } from '@vue/compiler-sfc';
import {
  fileComponent,
  INTERACTIVE_ROLES,
  isClickEvent,
  isInteractionEvent,
  isInteractiveTag,
  isSkippedTag,
  pascalCase,
  relativeSource,
} from './heuristics';
import { elementShape, isKeyAttribute, type SignatureAttribute, Signatures } from './signature';

// compiler-sfc re-exports CompilerOptions, but not NodeTransform or the AST enums.
type NodeTransform = NonNullable<CompilerOptions['nodeTransforms']>[number];
type VueNode = Parameters<NodeTransform>[0];
type VueElement = Extract<VueNode, { type: 1 }>;
type Directive = Extract<VueElement['props'][number], { type: 7 }>;

function directiveArgument(prop: Directive): string | undefined {
  return prop.arg?.type === 4 && prop.arg.isStatic ? prop.arg.content : undefined;
}

interface Template {
  component: string;
  source: string;
  signatures: Signatures;
}

/**
 * Template node transform for `@vitejs/plugin-vue` (`compilerOptions.nodeTransforms`). Needs Vue
 * 3.4+, whose compiler keeps source locations on the template AST that plugin-vue reuses.
 */
export function clickloreVue(options: { root?: string } = {}): NodeTransform {
  const root = options.root ?? process.cwd();
  // Keyed by the template's root node: signature ordinals restart for every compilation (HMR too).
  const templates = new WeakMap<object, Template>();

  return (node, context) => {
    if (node.type !== 1 /* ELEMENT */ || (node.tagType !== 0 && node.tagType !== 1)) return;
    const isComponent = node.tagType === 1;
    const tag = isComponent ? pascalCase(node.tag) : node.tag;
    if (isSkippedTag(tag)) return;
    let interactive = false;
    let clickable = false;
    let navigation = false;
    let role = false;
    const attributes: SignatureAttribute[] = [];
    for (const prop of node.props) {
      if (prop.type === 6 /* ATTRIBUTE */) {
        if (prop.name === ANNOTATION_ATTR) return;
        if (prop.name === 'href' || (isComponent && prop.name === 'to')) navigation = true;
        if (prop.name === 'role') role = INTERACTIVE_ROLES.has(prop.value?.content ?? '');
        attributes.push([prop.name, isKeyAttribute(prop.name) ? prop.value?.content : undefined]);
        continue;
      }
      const argument = directiveArgument(prop);
      // The original expression text; the compiler may already have rewritten `exp.content`.
      const expression = prop.exp?.loc.source;
      if (prop.name === 'bind' && argument) {
        if (argument === ANNOTATION_ATTR) return;
        if (argument === 'href' || (isComponent && argument === 'to')) navigation = true;
        // `:href` without a value is shorthand for `:href="href"`.
        attributes.push([
          argument,
          isKeyAttribute(argument) ? (expression ?? argument) : undefined,
        ]);
      } else if (prop.name === 'on' && argument) {
        if (isInteractionEvent(argument)) interactive = true;
        if (isClickEvent(argument)) clickable = true;
        attributes.push([`@${argument}`, expression ?? '']);
      } else if (prop.name === 'model') {
        interactive = true;
        attributes.push([argument ? `v-model:${argument}` : 'v-model', expression ?? '']);
      } else {
        attributes.push([prop.rawName ?? `v-${prop.name}`, undefined]);
      }
    }
    if (
      !interactive &&
      !navigation &&
      !(role && !isComponent) &&
      !isInteractiveTag(tag, isComponent)
    ) {
      return;
    }
    let template = templates.get(context.root);
    if (!template) {
      template = {
        component: fileComponent(context.filename),
        source: relativeSource(context.filename, root),
        signatures: new Signatures(),
      };
      templates.set(context.root, template);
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
          component: template.component,
          source: `${template.source}:${loc.start.line}`,
          signature: template.signatures.next('', elementShape(tag, attributes)),
        }),
        loc,
      },
      loc,
    });
  };
}
