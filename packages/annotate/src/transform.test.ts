import { type Annotation, elementId, parseAnnotation } from '@clicklore/protocol';
import { parseSync } from 'oxc-parser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { annotateJsx } from './transform';

vi.mock('oxc-parser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('oxc-parser')>();
  return { ...actual, parseSync: vi.fn(actual.parseSync) };
});

const root = '/project';
const filename = '/project/src/ui/button.tsx';

/** Output with signatures removed, for assertions about everything else. */
function transform(code: string, file = filename) {
  const out = annotateJsx(code, file, { root });
  expect(out).not.toBeNull();
  if (!out) throw new Error('Expected an annotation');
  const lang = file.endsWith('.tsx') ? 'tsx' : 'jsx';
  expect(parseSync(file, out.code, { lang }).errors).toEqual([]);
  return { ...out, code: out.code.replace(/ #[0-9a-z]+"/g, '"') };
}

function annotations(code: string, file = filename): Annotation[] {
  const out = annotateJsx(code, file, { root });
  if (!out) return [];
  return [...out.code.matchAll(/data-cl=\{("(?:[^"\\]|\\.)*")\}/g)].map((match) => {
    const annotation = parseAnnotation(JSON.parse(match[1] ?? '""') as string);
    if (!annotation) throw new Error(`Unparseable annotation ${match[1]}`);
    return annotation;
  });
}

function signatures(code: string, file = filename): Array<string | undefined> {
  return annotations(code, file).map((a) => a.signature);
}

beforeEach(() => {
  vi.mocked(parseSync).mockClear();
});

describe('annotateJsx', () => {
  it('annotates an intrinsic button with its enclosing component', () => {
    const out = transform('function SaveButton() { return <button>Save</button>; }');
    expect(out.code).toContain('<button data-cl={"SaveButton src/ui/button.tsx:1"}>');
  });

  it.each(['a', 'button', 'input', 'select', 'textarea', 'summary', 'form', 'option'])(
    'annotates the intrinsic %s tag',
    (tag) => {
      const out = transform(`const View = () => <${tag} />;`);
      expect(out.code).toContain(`<${tag} data-cl={"View src/ui/button.tsx:1"}`);
    },
  );

  it.each(['div', 'span', 'label', 'section', 'svg', 'Widget'])(
    'leaves a non-interactive %s untouched',
    (tag) => {
      expect(annotateJsx(`const View = () => <${tag} />;`, filename, { root })).toBeNull();
    },
  );

  it.each(['div', 'Button', 'label', 'motion.button', 'circle', 'my-element'])(
    'marks %s with an interaction handler',
    (tag) => {
      const out = transform(`const View = () => <${tag} onClick={handleClick} />;`);
      expect(out.code).toContain(`<${tag} data-cl={"*View src/ui/button.tsx:1"}`);
    },
  );

  it.each(['mesh', 'group', 'boxGeometry', 'a.mesh'])(
    'leaves lowercase non-DOM renderer tags alone: %s',
    (tag) => {
      expect(
        annotateJsx(`const View = () => <${tag} onClick={handler} />;`, filename, {}),
      ).toBeNull();
    },
  );

  it.each([
    'Click',
    'DoubleClick',
    'MouseDown',
    'MouseUp',
    'PointerDown',
    'PointerUp',
    'TouchStart',
    'TouchEnd',
  ])('marks on%s (and its capture variant) as a click target', (event) => {
    for (const suffix of ['', 'Capture']) {
      const out = transform(`const View = () => <div on${event}${suffix}={handler} />;`);
      expect(out.code).toContain('data-cl={"*View src/ui/button.tsx:1"}');
    }
  });

  it.each([
    'KeyDown',
    'KeyUp',
    'Submit',
    'Change',
    'Input',
    'Select',
    'CheckedChange',
    'ValueChange',
    'Toggle',
  ])('annotates on%s (and its capture variant) without the click flag', (event) => {
    for (const suffix of ['', 'Capture']) {
      const out = transform(`const View = () => <div on${event}${suffix}={handler} />;`);
      expect(out.code).toContain('data-cl={"View src/ui/button.tsx:1"}');
    }
  });

  it.each(['onFocus', 'onMouseMove', 'onClickOutside', 'onclick'])(
    'does not treat %s as an interaction prop',
    (prop) => {
      expect(annotateJsx(`const View = () => <div ${prop}={handler} />`, filename, {})).toBeNull();
    },
  );

  it.each(['Link href="/home"', 'Widget to="/home"', 'div href="/home"'])(
    'annotates navigation without a star: %s',
    (tag) => {
      const out = transform(`const View = () => <${tag} />;`);
      expect(out.code).toContain('data-cl={"View src/ui/button.tsx:1"}');
    },
  );

  it.each([
    'Foo.Trigger',
    'SaveButton',
    'VBtn',
    'RouterLink',
    'NavLink',
    'MenuItem',
    'Input',
    'Action',
  ])('recognizes the component name %s', (tag) => {
    const out = transform(`const View = () => <${tag} />;`);
    expect(out.code).toContain(`<${tag} data-cl={"View src/ui/button.tsx:1"}`);
  });

  it.each([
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
  ])('recognizes the literal interactive ARIA role %s', (role) => {
    for (const value of [`"${role}"`, `{'${role}'}`]) {
      const out = transform(`const View = () => <div role=${value} />;`);
      expect(out.code).toContain('data-cl={"View src/ui/button.tsx:1"}');
    }
  });

  it.each(['role="dialog"', 'role={role}', 'to="/home"'])(
    'leaves non-interactive intrinsic props alone: %s',
    (prop) => {
      expect(annotateJsx(`const View = () => <div ${prop} />;`, filename, {})).toBeNull();
    },
  );

  it.each([
    'Fragment',
    'React.Fragment',
    'Suspense',
    'StrictMode',
    'Profiler',
    'Ctx.Provider',
    'Ctx.Consumer',
    'ThemeProvider',
    'ThemeContext',
    'html',
    'head',
    'body',
    'script',
    'style',
    'meta',
    'title',
    'link',
  ])('never annotates %s, even with an interaction prop', (tag) => {
    expect(
      annotateJsx(`const View = () => <${tag} onClick={handler} />;`, filename, {}),
    ).toBeNull();
  });

  it('walks through fragments and providers to annotate their children', () => {
    const out = transform('const View = () => <><Ctx.Provider><button /></Ctx.Provider></>;');
    expect(out.code).toBe(
      'const View = () => <><Ctx.Provider><button data-cl={"View src/ui/button.tsx:1"} /></Ctx.Provider></>;',
    );
  });

  it('does not replace explicit annotations and is idempotent', () => {
    const code = 'const View = () => <button data-cl="custom" onClick={handler} />;';
    expect(annotateJsx(code, filename, {})).toBeNull();
    const out = annotateJsx('const View = () => <button />;', filename, { root });
    expect(annotateJsx(out?.code ?? '', filename, { root })).toBeNull();
  });

  it('inserts before all props, including spreads', () => {
    const out = transform('const Button = (p) => <button {...p} disabled />;');
    expect(out.code).toBe(
      'const Button = (p) => <button data-cl={"Button src/ui/button.tsx:1"} {...p} disabled />;',
    );
  });

  it.each([
    '() => <button />',
    'function () { return <button />; }',
    'memo(() => <button />)',
    'React.memo(() => <button />)',
    'forwardRef((props, ref) => <button ref={ref} />)',
    'observer(() => <button />)',
    'memo(forwardRef(() => <button />))',
    '(() => <button />) satisfies Component',
    'memo(() => <button />) as Component',
    'class extends Component { render() { return <button />; } }',
  ])('names variable components initialized by %s', (init) => {
    const out = transform(`const SaveButton = ${init};`);
    expect(out.code).toContain('data-cl={"SaveButton src/ui/button.tsx:1"}');
  });

  it.each([
    [
      'export default forwardRef(function Input(props, ref) { return <input ref={ref} />; });',
      'Input',
    ],
    ['export default memo(function SaveBar() { return <button />; });', 'SaveBar'],
    ['export const Bar = memo(function SaveBar() { return <button />; });', 'SaveBar'],
    [
      'export default class Settings extends Component { render() { return <button />; } }',
      'Settings',
    ],
    ['register(class Toolbar { render() { return <button />; } });', 'Toolbar'],
  ])('names components after named function and class expressions: %s', (code, name) => {
    const out = transform(code, '/project/src/anonymous.tsx');
    expect(out.code).toContain(`data-cl={"${name} src/anonymous.tsx:1"}`);
  });

  it('ignores lowercase named function expressions', () => {
    const out = transform(
      'function List() { return items.map(function row() { return <a />; }); }',
    );
    expect(out.code).toContain('data-cl={"List src/ui/button.tsx:1"}');
  });

  it('uses the nearest capitalized function and retains it inside unnamed callbacks', () => {
    const out = transform(
      'function Outer() { function Inner() { return <button />; } return list.map(() => <input />); }',
    );
    expect(out.code).toContain('<button data-cl={"Inner src/ui/button.tsx:1"}');
    expect(out.code).toContain('<input data-cl={"Outer src/ui/button.tsx:1"}');
  });

  it('names class components and ignores object methods', () => {
    const out = transform(
      'class SaveForm { render() { return <button />; } } const obj = { Other() { return <input />; } };',
    );
    expect(out.code).toContain('<button data-cl={"SaveForm src/ui/button.tsx:1"}');
    expect(out.code).toContain('<input data-cl={"Button src/ui/button.tsx:1"}');
  });

  it.each(['function () { return <button />; }', '() => <button />'])(
    'falls back to a PascalCased filename for an anonymous default export',
    (expression) => {
      const out = transform(`export default ${expression}`, '/project/src/user_profile-card.tsx');
      expect(out.code).toContain('data-cl={"UserProfileCard src/user_profile-card.tsx:1"}');
    },
  );

  it('ignores lowercase functions and non-function variables as component names', () => {
    const out = transform(
      'function helper() { const Button = <button />; return Button; }',
      '/project/src/unrelated-view.tsx',
    );
    expect(out.code).toContain('data-cl={"UnrelatedView src/unrelated-view.tsx:1"}');
  });

  it.each(['\n', '\r\n', '\r', '\u2028', '\u2029'])(
    'uses one-based opening-element line numbers with %j separators',
    (newline) => {
      const out = transform(
        [
          '// 😊 before JSX',
          'function View() {',
          '  return (',
          '    <button',
          '      onClick={handler}',
          '    />',
          '  );',
          '}',
        ].join(newline),
      );
      expect(out.code).toContain('data-cl={"*View src/ui/button.tsx:4"}');
    },
  );

  it('supports JSX files', () => {
    const out = transform('export function View() { return <button />; }', '/project/src/view.jsx');
    expect(out.code).toContain('data-cl={"View src/view.jsx:1"}');
  });

  it.each(['/project/src/view.js', '/project/src/view.mjs'])(
    'parses JavaScript files as JSX: %s',
    (file) => {
      const out = transform('export function View() { return <button onClick={go} />; }', file);
      expect(out.code).toContain(`data-cl={"*View ${file.slice(root.length + 1)}:1"}`);
    },
  );

  it('does not parse JavaScript without JSX and leaves other invalid JSX alone', () => {
    expect(
      annotateJsx('export const lt = (a, b) => a < b;', '/project/src/math.js', {}),
    ).toBeNull();
    expect(
      annotateJsx('export const f = (a, b) => a < 1;', '/project/src/math.mjs', {}),
    ).toBeNull();
    expect(parseSync).not.toHaveBeenCalled();
    // Comparisons that look like tags still parse as plain JavaScript.
    expect(annotateJsx('export const lt = (a, b) => a <b;', '/project/src/math.js', {})).toBeNull();
    expect(
      annotateJsx(
        '// @flow\nconst f = (x: number) => <a onClick={x} />;',
        '/project/src/flow.js',
        {},
      ),
    ).toBeNull();
  });

  it('never parses TypeScript without the x as JSX', () => {
    expect(
      annotateJsx('const f = <T,>(x: T) => <button />;', '/project/src/view.ts', {}),
    ).toBeNull();
    expect(annotateJsx('const v = <button />;', '/project/src/view.mts', {})).toBeNull();
    expect(parseSync).not.toHaveBeenCalled();
  });

  it('supports TypeScript generic arrows and generic JSX components', () => {
    const out = transform(
      'const f = <T,>(x: T) => x; const View = () => <Button<Props> {...p} />;',
    );
    expect(out.code).toContain('<Button<Props> data-cl={"View src/ui/button.tsx:1"} {...p}');
  });

  it('escapes source paths as JavaScript strings', () => {
    const file = '/project/src/odd"name.tsx';
    const out = transform('const View = () => <button />;', file);
    expect(out.code).toContain(`data-cl={${JSON.stringify('View src/odd"name.tsx:1')}}`);
  });

  it('returns a source map with the original content', () => {
    const code = 'const View = () => <button />;';
    const out = transform(code);
    expect(out.map.version).toBe(3);
    expect(out.map.sources).toEqual([filename]);
    expect(out.map.sourcesContent).toEqual([code]);
    expect(out.map.mappings.length).toBeGreaterThan(0);
  });

  it('bails out for TypeScript files, files without tags, and invalid source', () => {
    expect(annotateJsx('const View = () => <button />;', '/project/src/view.ts', {})).toBeNull();
    expect(annotateJsx('const View = 1;', filename, {})).toBeNull();
    expect(annotateJsx('const View = () => <button', filename, {})).toBeNull();
  });

  it.each([
    '/project/node_modules/pkg/view.tsx',
    '/project/.next/view.tsx',
    '/project/dist/view.tsx',
    '/project/src/dist/view.js',
    '/packages/ui/dist/view.js',
    '/project/node_modules/.pnpm/pkg/node_modules/pkg/view.jsx',
  ])('excludes generated or dependency files: %s', (file) => {
    expect(annotateJsx('const View = () => <button />;', file, { root })).toBeNull();
  });

  it('matches exclusions below the root only, so projects inside a dist directory work', () => {
    const out = annotateJsx('const View = () => <button />;', '/srv/dist/app/src/view.tsx', {
      root: '/srv/dist/app',
    });
    expect(out?.code).toMatch(/data-cl=\{"View src\/view\.tsx:1 #[0-9a-z]+"\}/);
    expect(
      annotateJsx('const View = () => <button />;', '/srv/dist/app/dist/view.tsx', {
        root: '/srv/dist/app',
      }),
    ).toBeNull();
  });

  it('tests custom include and exclude patterns against root-relative paths', () => {
    const options = { root, include: /^src\/.*\.tsx$/, exclude: /^src\/legacy\// };
    const code = 'const View = () => <button />;';
    expect(annotateJsx(code, '/project/src/view.tsx', options)).not.toBeNull();
    expect(annotateJsx(code, '/project/src/legacy/view.tsx', options)).toBeNull();
    expect(annotateJsx(code, '/project/test/view.tsx', options)).toBeNull();
    expect(annotateJsx(code, '/project/src/view.jsx', options)).toBeNull();
  });
});

describe('signatures', () => {
  const view = (body: string) => `function View() {\n  return (\n    <>\n${body}\n    </>\n  );\n}`;

  it('adds a base36 signature that the protocol parses back', () => {
    const [annotation] = annotations('const View = () => <button onClick={save} />;');
    expect(annotation).toEqual({
      interactive: true,
      component: 'View',
      source: 'src/ui/button.tsx:1',
      signature: expect.stringMatching(/^[0-9a-z]{1,11}$/),
    });
  });

  it('keeps the signature and element id when lines are inserted above', () => {
    const before = annotations(view('<button onClick={save}>Save</button>'));
    const after = annotations(
      `import { x } from 'y';\n\n// moved down\n${view('<button onClick={save}>Save</button>')}`,
    );
    expect(before[0]?.source).toBe('src/ui/button.tsx:4');
    expect(after[0]?.source).toBe('src/ui/button.tsx:7');
    expect(after[0]?.signature).toBe(before[0]?.signature);
    const id = (a: Annotation | undefined) =>
      elementId({
        kind: 'button',
        route: '/',
        component: a?.component,
        source: a?.source,
        signature: a?.signature,
      });
    expect(id(after[0])).toBe(id(before[0]));
  });

  it('ignores text, children, formatting, and non-key attribute values', () => {
    const base = signatures(
      'const View = () => <button className="a" onClick={() => save(1)}>Save</button>;',
    );
    expect(
      signatures(
        'const View = () => (\n  <button\n    className={cx("b")}\n    onClick={() =>\n      save(1)\n    }\n  >\n    <Icon /> Store\n  </button>\n);',
      ),
    ).toEqual(base);
  });

  it('changes when a handler, a key attribute, the tag, or the attribute names change', () => {
    const base = signatures('const View = () => <button onClick={save} />;')[0];
    const variants = [
      'const View = () => <button onClick={saveDraft} />;',
      'const View = () => <button onClick={save} type="submit" />;',
      'const View = () => <button onClick={save} disabled />;',
      'const View = () => <Button onClick={save} />;',
      'const View = () => <button onMouseDown={save} />;',
    ].map((code) => signatures(code)[0]);
    expect(new Set([base, ...variants]).size).toBe(variants.length + 1);
  });

  it('tells links apart by their target rather than their order', () => {
    const nav = signatures(view('<a href="/">Home</a>\n<a href="/settings">Settings</a>'));
    const reordered = signatures(view('<a href="/settings">Settings</a>\n<a href="/">Home</a>'));
    expect(new Set(nav).size).toBe(2);
    expect(reordered).toEqual([nav[1], nav[0]]);
  });

  it('gives identical elements distinct signatures in source order, keeping the first one', () => {
    const single = signatures(view('<button onClick={save} />'));
    const twice = signatures(view('<button onClick={save} />\n<button onClick={save} />'));
    const thrice = signatures(
      view(
        '<button onClick={save} />\n<div>\n<button onClick={save} />\n</div>\n<button onClick={save} />',
      ),
    );
    expect(twice[0]).toBe(single[0]);
    expect(new Set(twice).size).toBe(2);
    expect(thrice.slice(0, 2)).toEqual(twice);
    expect(new Set(thrice).size).toBe(3);
  });

  it('counts duplicates per component', () => {
    const out = annotations(
      'function A() { return <button />; }\nfunction B() { return <button />; }',
    );
    expect(out.map((a) => a.component)).toEqual(['A', 'B']);
    expect(out[0]?.signature).toBe(out[1]?.signature);
  });

  it('shares one signature across list items rendered from one node', () => {
    const out = annotateJsx(
      'const List = () => items.map((item) => <a key={item.id} href={item.url}>{item.title}</a>);',
      filename,
      { root },
    );
    expect(out?.code.match(/data-cl=/g)).toHaveLength(1);
  });
});
