import { extname } from 'node:path';
import { ANNOTATION_ATTR, formatAnnotation } from '@clicklore/protocol';
import { MagicString, type SourceMap } from 'magic-string';
import { parseSync, visitorKeys } from 'oxc-parser';
import {
  fileComponent,
  INTERACTIVE_ROLES,
  isClickProp,
  isDomTag,
  isInteractionProp,
  isInteractiveTag,
  isSkippedTag,
  relativeSource,
} from './heuristics';
import { type AnnotateOptions, isIncluded } from './options';
import { elementShape, isKeyAttribute, type SignatureAttribute, Signatures } from './signature';

/** Cheap test for JSX (`<tag`, `<>`) so most non-JSX files are never parsed. */
export const JSX_HINT = /<[A-Za-z_$>]/;

interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

function isNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    'start' in value &&
    typeof value.start === 'number' &&
    'end' in value &&
    typeof value.end === 'number'
  );
}

function identifierName(value: unknown): string | undefined {
  return isNode(value) && typeof value.name === 'string' ? value.name : undefined;
}

function jsxName(node: AstNode): string | undefined {
  const segments: string[] = [];
  let current = node;
  while (current.type === 'JSXMemberExpression') {
    const property = identifierName(current.property);
    if (!property || !isNode(current.object)) return undefined;
    segments.push(property);
    current = current.object;
  }
  const name = current.type === 'JSXIdentifier' ? identifierName(current) : undefined;
  if (!name) return undefined;
  segments.push(name);
  return segments.reverse().join('.');
}

function isComponentInitializer(value: unknown): boolean {
  let current = value;
  while (isNode(current)) {
    switch (current.type) {
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
      case 'ClassExpression':
        return true;
      case 'CallExpression':
        current = Array.isArray(current.arguments) ? current.arguments[0] : undefined;
        break;
      case 'ParenthesizedExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
        current = current.expression;
        break;
      default:
        return false;
    }
  }
  return false;
}

/** Named functions and classes (declarations or expressions, as in `memo(function SaveBar…)`). */
function componentName(node: AstNode): string | undefined {
  let name: string | undefined;
  switch (node.type) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
      name = identifierName(node.id);
      break;
    case 'VariableDeclarator':
      if (isComponentInitializer(node.init)) name = identifierName(node.id);
      break;
  }
  return name && /^[A-Z]/.test(name) ? name : undefined;
}

function literalString(value: unknown): string | undefined {
  if (!isNode(value)) return undefined;
  if (value.type === 'JSXExpressionContainer') return literalString(value.expression);
  return value.type === 'Literal' && typeof value.value === 'string' ? value.value : undefined;
}

/** Source text of an attribute value: the string of a literal, the code of an expression. */
function valueText(value: unknown, code: string): string {
  if (!isNode(value)) return '';
  if (value.type === 'Literal' && typeof value.value === 'string') return value.value;
  const inner = value.type === 'JSXExpressionContainer' ? value.expression : value;
  return isNode(inner) ? code.slice(inner.start, inner.end) : '';
}

interface Opening {
  clickable: boolean;
  insertion: number;
  shape: string;
}

function openingInfo(node: AstNode, code: string): Opening | undefined {
  if (!isNode(node.name)) return undefined;
  const tag = jsxName(node.name);
  if (!tag || isSkippedTag(tag)) return undefined;
  // Lowercase tags and factories such as motion.div must render DOM elements.
  const last = tag.slice(tag.lastIndexOf('.') + 1);
  if (/^[a-z]/.test(last) && !isDomTag(last)) return undefined;
  const component = node.name.type === 'JSXMemberExpression' || /^[A-Z]/.test(tag);
  let interactive = false;
  let clickable = false;
  let navigation = false;
  let role = false;
  const attributes: SignatureAttribute[] = [];

  if (Array.isArray(node.attributes)) {
    for (const attribute of node.attributes) {
      if (!isNode(attribute) || attribute.type !== 'JSXAttribute') continue;
      const name = identifierName(attribute.name);
      if (name === ANNOTATION_ATTR) return undefined;
      if (!name) continue;
      if (isInteractionProp(name)) interactive = true;
      if (isClickProp(name)) clickable = true;
      if (name === 'href' || (component && name === 'to')) navigation = true;
      if (name === 'role') role = INTERACTIVE_ROLES.has(literalString(attribute.value) ?? '');
      const keyed = /^on[A-Z]/.test(name) || isKeyAttribute(name);
      attributes.push([name, keyed ? valueText(attribute.value, code) : undefined]);
    }
  }

  if (!interactive && !navigation && !(role && !component) && !isInteractiveTag(tag, component)) {
    return undefined;
  }

  // Generic JSX type arguments must stay attached to the tag name.
  const insertion = isNode(node.typeArguments) ? node.typeArguments.end : node.name.end;
  return { clickable, insertion, shape: elementShape(tag, attributes) };
}

function lineStarts(code: string): number[] {
  const starts = [0];
  for (let i = 0; i < code.length; i++) {
    const char = code.charCodeAt(i);
    if (char === 13) {
      if (code.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    } else if (char === 10 || char === 0x2028 || char === 0x2029) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function lineAt(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((starts[middle] ?? 0) <= offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

function walk(root: AstNode, fallback: string, visit: (node: AstNode, component: string) => void) {
  const stack = [{ node: root, component: fallback }];
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) break;
    const { node } = entry;
    const component = componentName(node) ?? entry.component;
    visit(node, component);
    // oxc's child keys skip scalar fields, which makes the walk about a third faster.
    for (const key of visitorKeys[node.type] ?? Object.keys(node)) {
      const value = node[key];
      if (isNode(value)) stack.push({ node: value, component });
      else if (Array.isArray(value)) {
        for (const child of value) {
          if (isNode(child)) stack.push({ node: child, component });
        }
      }
    }
  }
}

/** TypeScript only allows JSX in `.tsx`; everything else the options include is parsed as JSX. */
function parserLang(filename: string): 'tsx' | 'jsx' | undefined {
  const extension = extname(filename);
  if (extension === '.tsx') return 'tsx';
  return extension === '.ts' || extension === '.mts' || extension === '.cts' ? undefined : 'jsx';
}

export function annotateJsx(
  code: string,
  filename: string,
  options: AnnotateOptions,
): { code: string; map: SourceMap } | null {
  const lang = parserLang(filename);
  if (!lang || !JSX_HINT.test(code) || !isIncluded(filename, options)) return null;

  let program: unknown;
  try {
    const parsed = parseSync(filename, code, { lang });
    if (parsed.errors.some((error) => error.severity === 'Error')) return null;
    program = parsed.program;
  } catch {
    return null;
  }
  if (!isNode(program)) return null;

  const elements: Array<Opening & { component: string; start: number }> = [];
  walk(program, fileComponent(filename), (node, component) => {
    if (node.type !== 'JSXOpeningElement') return;
    const info = openingInfo(node, code);
    if (info) elements.push({ ...info, component, start: node.start });
  });
  if (!elements.length) return null;

  // Signature ordinals follow source order; the walk does not.
  elements.sort((a, b) => a.start - b.start);
  const starts = lineStarts(code);
  const source = relativeSource(filename, options.root ?? process.cwd());
  const signatures = new Signatures();
  const s = new MagicString(code);
  for (const element of elements) {
    const value = formatAnnotation({
      interactive: element.clickable,
      component: element.component,
      source: `${source}:${lineAt(starts, element.start)}`,
      signature: signatures.next(element.component, element.shape),
    });
    s.appendLeft(element.insertion, ` ${ANNOTATION_ATTR}={${JSON.stringify(value)}}`);
  }

  return {
    code: s.toString(),
    map: s.generateMap({ hires: 'boundary', source: filename, includeContent: true }),
  };
}
