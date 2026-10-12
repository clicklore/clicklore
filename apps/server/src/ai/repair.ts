/**
 * Validate-then-repair for model tool arguments.
 *
 * Chat models produce a small, predictable set of contract slips (null for an omitted optional
 * field, arrays as JSON strings, `{}` for an empty array, a bare string for a one-item array,
 * numbers as strings, wrong enum casing, out-of-range limits). Arguments are validated as-is and
 * executed unchanged when valid; otherwise only the failing paths are repaired, then validated
 * again. What still fails goes back to the model as a readable error so it can retry.
 */

export interface Schema {
  type?: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, Schema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  enum?: readonly (string | number)[];
  items?: Schema;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  maxItems?: number;
  pattern?: string;
}

type Path = Array<string | number>;
type IssueKind = 'type' | 'required' | 'additional' | 'enum' | 'range' | 'length' | 'pattern';

export interface Issue {
  path: Path;
  kind: IssueKind;
  /** the schema the value at `path` failed (for type/enum/range/length/pattern) */
  schema: Schema;
  message: string;
}

export type RepairResult =
  | { ok: true; value: Record<string, unknown>; repairs: string[] }
  | { ok: false; error: string };

const MAX_PASSES = 3;

export function validate(schema: Schema, value: unknown, path: Path = []): Issue[] {
  const at = path.length === 0 ? 'arguments' : path.join('.');
  if (!matchesType(schema.type, value)) {
    return [{ path, kind: 'type', schema, message: `${at} must be ${describeType(schema)}` }];
  }
  const issues: Issue[] = [];
  if (schema.enum && !schema.enum.includes(value as string | number)) {
    issues.push({
      path,
      kind: 'enum',
      schema,
      message: `${at} must be one of ${schema.enum.join(', ')}`,
    });
  }
  if (typeof value === 'number') {
    if (
      (schema.minimum !== undefined && value < schema.minimum) ||
      (schema.maximum !== undefined && value > schema.maximum)
    ) {
      issues.push({
        path,
        kind: 'range',
        schema,
        message: `${at} must be between ${schema.minimum ?? '-∞'} and ${schema.maximum ?? '∞'}`,
      });
    }
  }
  if (typeof value === 'string') {
    if (
      (schema.minLength !== undefined && value.length < schema.minLength) ||
      (schema.maxLength !== undefined && value.length > schema.maxLength)
    ) {
      issues.push({ path, kind: 'length', schema, message: `${at} has the wrong length` });
    } else if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      issues.push({ path, kind: 'pattern', schema, message: `${at} must match ${schema.pattern}` });
    }
  }
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      issues.push({
        path,
        kind: 'length',
        schema,
        message: `${at} has more than ${schema.maxItems} items`,
      });
    }
    if (schema.items) {
      value.forEach((item, i) => {
        issues.push(...validate(schema.items as Schema, item, [...path, i]));
      });
    }
  }
  if (isPlainObject(value) && schema.type === 'object') {
    for (const key of schema.required ?? []) {
      if (value[key] === undefined) {
        issues.push({
          path: [...path, key],
          kind: 'required',
          schema,
          message: `${[...path, key].join('.')} is required`,
        });
      }
    }
    for (const [key, child] of Object.entries(value)) {
      const childSchema = propertySchema(schema, key);
      if (!childSchema) {
        if (schema.additionalProperties === false) {
          issues.push({
            path: [...path, key],
            kind: 'additional',
            schema,
            message: `${key} is not a known argument`,
          });
        }
        continue;
      }
      issues.push(...validate(childSchema, child, [...path, key]));
    }
  }
  return issues;
}

/** Parses and repairs a tool call's JSON arguments string against `schema`. */
export function repairArguments(schema: Schema, raw: string): RepairResult {
  let value = parseArguments(raw);
  const repairs: string[] = [];
  if (value === undefined) return { ok: false, error: 'Arguments must be a JSON object.' };
  if (typeof value === 'string') {
    // double-encoded arguments: "{\"metric\":...}"
    const inner = parseArguments(value);
    if (isPlainObject(inner)) {
      value = inner;
      repairs.push('decoded double-encoded arguments');
    }
  }
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const issues = validate(schema, value);
    if (issues.length === 0) return { ok: true, value: value as Record<string, unknown>, repairs };
    let changed = false;
    for (const issue of issues) {
      const fix = repairIssue(schema, value, issue);
      if (!fix) continue;
      value = fix.root;
      repairs.push(fix.note);
      changed = true;
    }
    if (!changed) {
      return { ok: false, error: `Invalid arguments: ${issues.map((i) => i.message).join('; ')}.` };
    }
  }
  const remaining = validate(schema, value);
  if (remaining.length === 0) return { ok: true, value: value as Record<string, unknown>, repairs };
  return { ok: false, error: `Invalid arguments: ${remaining.map((i) => i.message).join('; ')}.` };
}

function parseArguments(raw: string): unknown {
  if (raw.trim() === '') return {};
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

interface Fix {
  root: unknown;
  note: string;
}

function repairIssue(rootSchema: Schema, root: unknown, issue: Issue): Fix | null {
  const { path } = issue;
  const at = path.join('.') || 'arguments';
  const current = getAt(root, path);

  if (issue.kind === 'additional')
    return { root: deleteAt(root, path), note: `dropped unknown ${at}` };

  if (issue.kind === 'type') {
    if (current === null && path.length > 0 && !isRequired(rootSchema, path)) {
      return { root: deleteAt(root, path), note: `omitted null ${at}` };
    }
    const coerced = coerce(issue.schema, current);
    return coerced === undefined
      ? null
      : { root: setAt(root, path, coerced.value), note: `${coerced.note} ${at}` };
  }

  if (issue.kind === 'enum' && typeof current === 'string' && issue.schema.enum) {
    const matches = issue.schema.enum.filter(
      (option) =>
        typeof option === 'string' && option.toLowerCase() === current.trim().toLowerCase(),
    );
    return matches.length === 1
      ? { root: setAt(root, path, matches[0]), note: `normalised ${at}` }
      : null;
  }

  if (issue.kind === 'range' && typeof current === 'number') {
    const { minimum = -Infinity, maximum = Infinity } = issue.schema;
    return {
      root: setAt(root, path, Math.min(maximum, Math.max(minimum, current))),
      note: `clamped ${at}`,
    };
  }

  if (issue.kind === 'length') {
    if (
      typeof current === 'string' &&
      issue.schema.maxLength !== undefined &&
      current.length > issue.schema.maxLength
    ) {
      return {
        root: setAt(root, path, current.slice(0, issue.schema.maxLength)),
        note: `truncated ${at}`,
      };
    }
    if (Array.isArray(current) && issue.schema.maxItems !== undefined) {
      return {
        root: setAt(root, path, current.slice(0, issue.schema.maxItems)),
        note: `truncated ${at}`,
      };
    }
  }
  return null;
}

function coerce(schema: Schema, value: unknown): { value: unknown; note: string } | undefined {
  switch (schema.type) {
    case 'array': {
      if (typeof value === 'string') {
        const parsed = parseArguments(value);
        if (Array.isArray(parsed)) return { value: parsed, note: 'parsed stringified array' };
        return { value: [value], note: 'wrapped string as array' };
      }
      if (isPlainObject(value) && Object.keys(value).length === 0) {
        return { value: [], note: 'replaced {} with []' };
      }
      return undefined;
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'string' || value.trim() === '') return undefined;
      const n = Number(value.trim());
      if (!Number.isFinite(n)) return undefined;
      return { value: schema.type === 'integer' ? Math.round(n) : n, note: 'parsed number' };
    }
    case 'boolean':
      if (value === 'true' || value === 'false')
        return { value: value === 'true', note: 'parsed boolean' };
      return undefined;
    case 'string':
      if (typeof value === 'number' || typeof value === 'boolean') {
        return { value: String(value), note: 'stringified' };
      }
      return undefined;
    case 'object': {
      if (typeof value !== 'string') return undefined;
      const parsed = parseArguments(value);
      return isPlainObject(parsed)
        ? { value: parsed, note: 'parsed stringified object' }
        : undefined;
    }
    default:
      return undefined;
  }
}

function matchesType(type: Schema['type'], value: unknown): boolean {
  switch (type) {
    case undefined:
      return true;
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
  }
}

function describeType(schema: Schema): string {
  if (schema.type === 'array')
    return `an array${schema.items?.type ? ` of ${schema.items.type}s` : ''}`;
  if (schema.type === 'object') return 'an object';
  if (schema.type === 'integer') return 'an integer';
  return `a ${schema.type}`;
}

function isRequired(root: Schema, path: Path): boolean {
  const parent = schemaAt(root, path.slice(0, -1));
  const key = path.at(-1);
  return typeof key === 'string' && (parent?.required ?? []).includes(key);
}

function schemaAt(root: Schema, path: Path): Schema | undefined {
  let current: Schema | undefined = root;
  for (const key of path) {
    if (!current) return undefined;
    current = typeof key === 'number' ? current.items : propertySchema(current, key);
  }
  return current;
}

/** Own properties only: `constructor` or `toString` must not resolve to a schema. */
function propertySchema(schema: Schema, key: string): Schema | undefined {
  return schema.properties && Object.hasOwn(schema.properties, key)
    ? schema.properties[key]
    : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getAt(root: unknown, path: Path): unknown {
  let current = root;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

/** Immutable set: returns a new root with `value` at `path`. */
function setAt(root: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value;
  const [key, ...rest] = path as [string | number, ...Path];
  if (Array.isArray(root)) {
    const copy = [...root];
    copy[key as number] = setAt(copy[key as number], rest, value);
    return copy;
  }
  const record = isPlainObject(root) ? root : {};
  return { ...record, [key]: setAt(record[key as string], rest, value) };
}

function deleteAt(root: unknown, path: Path): unknown {
  if (path.length === 0) return root;
  const parentPath = path.slice(0, -1);
  const key = path.at(-1) as string | number;
  const parent = getAt(root, parentPath);
  if (Array.isArray(parent)) {
    return setAt(
      root,
      parentPath,
      parent.filter((_, i) => i !== key),
    );
  }
  if (!isPlainObject(parent)) return root;
  const { [key as string]: _removed, ...rest } = parent;
  return setAt(root, parentPath, rest);
}
