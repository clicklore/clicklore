import { type Annotation, parseAnnotation } from '@clicklore/protocol';
import { compileTemplate, parse } from '@vue/compiler-sfc';
import { describe, expect, it } from 'vitest';
import { clickloreVue } from './vue';

const root = '/project';
const filename = '/project/src/user-profile.vue';

function compileRaw(source: string, nodeTransform = clickloreVue({ root })) {
  const result = compileTemplate({
    source,
    filename,
    id: 'test-component',
    compilerOptions: { nodeTransforms: [nodeTransform] },
  });
  expect(result.errors).toEqual([]);
  return result.code;
}

/** Compiled code with signatures removed, for assertions about everything else. */
function compile(source: string) {
  return compileRaw(source).replace(/ #[0-9a-z]+"/g, '"');
}

function annotations(code: string): Annotation[] {
  return [...code.matchAll(/"data-cl": ("(?:[^"\\]|\\.)*")/g)].map((match) => {
    const annotation = parseAnnotation(JSON.parse(match[1] ?? '""') as string);
    if (!annotation) throw new Error(`Unparseable annotation ${match[1]}`);
    return annotation;
  });
}

function signatures(source: string, nodeTransform?: ReturnType<typeof clickloreVue>) {
  return annotations(compileRaw(source, nodeTransform)).map((a) => a.signature);
}

describe('clickloreVue', () => {
  it('annotates button event handlers and RouterLink navigation', () => {
    const code = compile(
      '<div>\n<button @click="save">Save</button>\n<RouterLink to="/home">Home</RouterLink>\n</div>',
    );
    expect(code).toContain('"data-cl": "*UserProfile src/user-profile.vue:2"');
    expect(code).toContain('"data-cl": "UserProfile src/user-profile.vue:3"');
    expect(code.match(/"data-cl"/g)).toHaveLength(2);
  });

  it.each([
    '@click.stop',
    'v-on:click',
    '@dblclick',
    '@mousedown',
    '@pointerup',
    '@touchstart',
    '@touchend',
  ])('marks the %s event directive as a click target', (directive) => {
    expect(compile(`<div ${directive}="handler" />`)).toContain(
      '"data-cl": "*UserProfile src/user-profile.vue:1"',
    );
  });

  it.each([
    '@submit',
    '@change',
    '@input',
    '@keydown',
    '@keyup.enter',
    '@toggle',
    '@checked-change',
    '@valueChange',
    '@update:model-value',
  ])('annotates the %s event directive without the click flag', (directive) => {
    expect(compile(`<div ${directive}="handler" />`)).toContain(
      '"data-cl": "UserProfile src/user-profile.vue:1"',
    );
  });

  it('annotates component suffixes, navigation bindings, and literal interactive roles', () => {
    const code = compile(
      '<SaveButton /><Widget :to="target" /><div :href="target" /><span role="tab" />',
    );
    expect(code.match(/"data-cl"/g)).toHaveLength(4);
    expect(code).not.toContain('*UserProfile');
  });

  it.each([
    '<el-button>Save</el-button>',
    '<v-btn>Save</v-btn>',
    '<router-link to="/home">Home</router-link>',
    '<el-input v-model="email" />',
    '<custom-field v-model:value="email" />',
    '<widget-panel @click="open" />',
  ])('treats kebab-case components like PascalCase ones: %s', (source) => {
    expect(compile(source)).toMatch(/"data-cl": "\*?UserProfile src\/user-profile\.vue:1"/);
  });

  it('treats v-model as an interaction without the click flag', () => {
    const code = compile('<Widget v-model="value" /><div><input v-model="query" /></div>');
    expect(code.match(/"data-cl": "UserProfile src\/user-profile\.vue:1"/g)).toHaveLength(2);
  });

  it('leaves non-interactive nodes and structural components alone', () => {
    const code = compile(
      '<div /><span /><label /><Widget /><span role="dialog" /><ThemeProvider @click="handler" /><theme-provider @click="handler" /><Suspense @click="handler" />',
    );
    expect(code).not.toContain('data-cl');
  });

  it('preserves existing static and bound annotations', () => {
    const code = compile(
      '<button data-cl="custom" @click="save" /><button :data-cl="annotation" />',
    );
    expect(code).toContain('"data-cl": "custom"');
    expect(code).toContain('"data-cl": _ctx.annotation');
    expect(code).not.toContain('UserProfile');
  });

  it('can reuse the transform across SFCs', () => {
    const nodeTransform = clickloreVue({ root });
    for (const file of ['first-view.vue', 'second-view.vue']) {
      const result = compileTemplate({
        source: '<button />',
        filename: `${root}/src/${file}`,
        id: file,
        compilerOptions: { nodeTransforms: [nodeTransform] },
      });
      expect(result.errors).toEqual([]);
      const component = file === 'first-view.vue' ? 'FirstView' : 'SecondView';
      expect(result.code).toMatch(new RegExp(`"data-cl": "${component} src/${file}:1 #[0-9a-z]+"`));
    }
  });

  it('uses SFC file lines when plugin-vue passes the descriptor AST (Vue 3.4+)', () => {
    const sfc = [
      '<script setup lang="ts">',
      'const save = () => {};',
      '</script>',
      '',
      '<template>',
      '  <form>',
      '    <button @click="save">Save</button>',
      '  </form>',
      '</template>',
    ].join('\n');
    const { descriptor, errors } = parse(sfc, { filename });
    expect(errors).toEqual([]);
    const template = descriptor.template;
    if (!template?.ast) throw new Error('Expected a template AST');
    const nodeTransform = clickloreVue({ root });
    const compileSfc = () => {
      const result = compileTemplate({
        source: template.content,
        ast: template.ast,
        filename,
        id: 'sfc',
        compilerOptions: { nodeTransforms: [nodeTransform] },
      });
      expect(result.errors).toEqual([]);
      return annotations(result.code);
    };
    const first = compileSfc();
    expect(first.map((a) => a.source)).toEqual([
      'src/user-profile.vue:6',
      'src/user-profile.vue:7',
    ]);
    // A transformed AST can't be reused, so compiler-sfc parses a fresh one (new ordinals).
    expect(compileSfc()).toEqual(first);
  });
});

describe('Vue signatures', () => {
  it('keeps signatures when lines are inserted above', () => {
    const before = annotations(compileRaw('<div>\n<button @click="save">Save</button>\n</div>'));
    const after = annotations(
      compileRaw('<div>\n<p>Intro</p>\n\n<p>More</p>\n<button @click="save">Save</button>\n</div>'),
    );
    expect(before[0]?.source).toBe('src/user-profile.vue:2');
    expect(after[0]?.source).toBe('src/user-profile.vue:5');
    expect(after[0]?.signature).toMatch(/^[0-9a-z]{1,11}$/);
    expect(after[0]?.signature).toBe(before[0]?.signature);
  });

  it('ignores text, formatting and non-key attributes but not handlers or key attributes', () => {
    const base = signatures('<button class="a" @click="save( 1 )">Save</button>')[0];
    expect(signatures('<button class="b"\n  @click="save(1)"\n>Store</button>')[0]).toBe(base);
    const variants = [
      '<button @click="saveDraft(1)" class="a" />',
      '<button v-on:click="save(1)" class="a" type="submit" />',
      '<button @mousedown="save(1)" class="a" />',
      '<a @click="save(1)" class="a" />',
    ].map((source) => signatures(source)[0]);
    expect(new Set([base, ...variants]).size).toBe(variants.length + 1);
    // `@click` and `v-on:click` are the same directive.
    expect(signatures('<button v-on:click="save(1)" class="a" />')[0]).toBe(base);
    // `el-button` and `ElButton` are the same component.
    expect(signatures('<el-button @click="go" />')).toEqual(signatures('<ElButton @click="go" />'));
  });

  it('gives identical elements distinct signatures and restarts for every compilation', () => {
    const nodeTransform = clickloreVue({ root });
    const single = signatures('<button @click="save" />', nodeTransform);
    const source = '<div><button @click="save" /><p><button @click="save" /></p></div>';
    const first = signatures(source, nodeTransform);
    const second = signatures(source, nodeTransform);
    expect(first[0]).toBe(single[0]);
    expect(new Set(first).size).toBe(2);
    expect(second).toEqual(first);
  });

  it('shares one signature across v-for items', () => {
    const code = compileRaw(
      '<a v-for="item in items" :key="item.id" :href="item.url">{{ item.title }}</a>',
    );
    expect(code.match(/"data-cl"/g)).toHaveLength(1);
  });
});
