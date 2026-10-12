import { compileTemplate } from '@vue/compiler-sfc';
import { describe, expect, it } from 'vitest';
import { clickloreVue } from './vue';

const root = '/project';
const filename = '/project/src/user-profile.vue';

function compile(source: string) {
  const result = compileTemplate({
    source,
    filename,
    id: 'test-component',
    compilerOptions: { nodeTransforms: [clickloreVue({ root })] },
  });
  expect(result.errors).toEqual([]);
  return result.code;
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

  it.each(['@click.stop', 'v-on:click', '@mousedown', '@pointerup'])(
    'marks the %s event directive as a click target',
    (directive) => {
      expect(compile(`<div ${directive}="handler" />`)).toContain(
        '"data-cl": "*UserProfile src/user-profile.vue:1"',
      );
    },
  );

  it.each(['@submit', '@change', '@input', '@keydown'])(
    'annotates the %s event directive without the click flag',
    (directive) => {
      expect(compile(`<div ${directive}="handler" />`)).toContain(
        '"data-cl": "UserProfile src/user-profile.vue:1"',
      );
    },
  );

  it('annotates component suffixes, navigation bindings, and literal interactive roles', () => {
    const code = compile(
      '<SaveButton /><Widget :to="target" /><div :href="target" /><span role="tab" />',
    );
    expect(code.match(/"data-cl"/g)).toHaveLength(4);
    expect(code).not.toContain('*UserProfile');
  });

  it('leaves non-interactive nodes and structural components alone', () => {
    const code = compile(
      '<div /><span /><label /><Widget /><span role="dialog" /><ThemeProvider @click="handler" /><Suspense @click="handler" />',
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
      expect(result.code).toContain(`"data-cl": "${component} src/${file}:1"`);
    }
  });
});
