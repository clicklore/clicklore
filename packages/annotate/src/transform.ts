import { ANNOTATION_ATTR, formatAnnotation } from '@clicklore/protocol';
import { MagicString, type SourceMap } from 'magic-string';
import { parseSync } from 'oxc-parser';
import {
  fileComponent,
  INTERACTIVE_ROLES,
  isClickProp,
  isInteractionProp,
  isInteractiveTag,
  isSkippedTag,
  relativeSource,
} from './heuristics';
import { type AnnotateOptions, isIncluded } from './options';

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

function componentName(node: AstNode): string | undefined {
  if (
    node.type !== 'FunctionDeclaration' &&
    node.type !== 'ClassDeclaration' &&
    !(node.type === 'VariableDeclarator' && isComponentInitializer(node.init))
  ) {
    return undefined;
  }
  const name = identifierName(node.id);
  return name && /^[A-Z]/.test(name) ? name : undefined;
}

function literalString(value: unknown): string | undefined {
  if (!isNode(value)) return undefined;
  if (value.type === 'JSXExpressionContainer') return literalString(value.expression);
  return value.type === 'Literal' && typeof value.value === 'string' ? value.value : undefined;
}

function openingInfo(node: AstNode): { clickable: boolean; insertion: number } | undefined {
  if (!isNode(node.name)) return undefined;
  const tag = jsxName(node.name);
  if (!tag || isSkippedTag(tag)) return undefined;
  const component = node.name.type === 'JSXMemberExpression' || /^[A-Z]/.test(tag);
  let interactive = false;
  let clickable = false;
  let navigation = false;
  let role = false;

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
    }
  }

  if (!interactive && !navigation && !(role && !component) && !isInteractiveTag(tag, component)) {
    return undefined;
  }

  // Generic JSX type arguments must stay attached to the tag name.
  const insertion = isNode(node.typeArguments) ? node.typeArguments.end : node.name.end;
  return { clickable, insertion };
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
    for (const value of Object.values(node)) {
      if (isNode(value)) stack.push({ node: value, component });
      else if (Array.isArray(value)) {
        for (const child of value) {
          if (isNode(child)) stack.push({ node: child, component });
        }
      }
    }
  }
}

export function annotateJsx(
  code: string,
  filename: string,
  options: AnnotateOptions,
): { code: string; map: SourceMap } | null {
  if (!code.includes('<') || !/\.[jt]sx$/.test(filename) || !isIncluded(filename, options)) {
    return null;
  }

  let program: unknown;
  try {
    const parsed = parseSync(filename, code, { lang: filename.endsWith('.tsx') ? 'tsx' : 'jsx' });
    if (parsed.errors.some((error) => error.severity === 'Error')) return null;
    program = parsed.program;
  } catch {
    return null;
  }
  if (!isNode(program)) return null;

  const starts = lineStarts(code);
  const source = relativeSource(filename, options.root ?? process.cwd());
  const s = new MagicString(code);
  let changed = false;
  walk(program, fileComponent(filename), (node, component) => {
    if (node.type !== 'JSXOpeningElement') return;
    const info = openingInfo(node);
    if (!info) return;
    const value = formatAnnotation({
      interactive: info.clickable,
      component,
      source: `${source}:${lineAt(starts, node.start)}`,
    });
    s.appendLeft(info.insertion, ` ${ANNOTATION_ATTR}={${JSON.stringify(value)}}`);
    changed = true;
  });

  return changed
    ? {
        code: s.toString(),
        map: s.generateMap({ hires: 'boundary', source: filename, includeContent: true }),
      }
    : null;
}
