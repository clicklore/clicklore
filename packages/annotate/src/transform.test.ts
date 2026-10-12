import { parseSync } from 'oxc-parser';
import { describe, expect, it } from 'vitest';
import { annotateJsx } from './transform';

const root = '/project';
const filename = '/project/src/ui/button.tsx';

function transform(code: string, file = filename) {
  const out = annotateJsx(code, file, { root });
  expect(out).not.toBeNull();
  if (!out) throw new Error('Expected an annotation');
  expect(parseSync(file, out.code).errors).toEqual([]);
  return out;
}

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

  it.each(['div', 'Button', 'label', 'motion.button'])(
    'marks %s with an interaction handler',
    (tag) => {
      const out = transform(`const View = () => <${tag} onClick={handleClick} />;`);
      expect(out.code).toContain(`<${tag} data-cl={"*View src/ui/button.tsx:1"}`);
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

  it.each(['Foo.Trigger', 'SaveButton', 'RouterLink', 'NavLink', 'MenuItem', 'Input', 'Action'])(
    'recognizes the component name %s',
    (tag) => {
      const out = transform(`const View = () => <${tag} />;`);
      expect(out.code).toContain(`<${tag} data-cl={"View src/ui/button.tsx:1"}`);
    },
  );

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
    const out = transform('const View = () => <button />;');
    expect(annotateJsx(out.code, filename, { root })).toBeNull();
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
  ])('names variable components initialized by %s', (init) => {
    const out = transform(`const SaveButton = ${init};`);
    expect(out.code).toContain('data-cl={"SaveButton src/ui/button.tsx:1"}');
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

  it('bails out for non-JSX files, files without angle brackets, and invalid source', () => {
    expect(annotateJsx('const View = () => <button />;', '/project/src/view.ts', {})).toBeNull();
    expect(annotateJsx('const View = 1;', filename, {})).toBeNull();
    expect(annotateJsx('const View = () => <button', filename, {})).toBeNull();
  });

  it.each([
    '/project/node_modules/pkg/view.tsx',
    '/project/.next/view.tsx',
    '/project/dist/view.tsx',
  ])('excludes generated or dependency files: %s', (file) => {
    expect(annotateJsx('const View = () => <button />;', file, {})).toBeNull();
  });
});
