import { beforeEach, describe, expect, it } from 'vitest';
import {
  describe as describeEl,
  interactiveSelector,
  isIgnored,
  isMasked,
  kindOf,
  resolveTarget,
  stableSelector,
} from './elements';

const opts = { route: '/settings', trackAttr: 'data-track', maskAllText: false };
const selector = interactiveSelector('data-track');

function html(markup: string): HTMLElement {
  document.body.innerHTML = markup;
  return document.body;
}

function q(sel: string): Element {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
}

function pathOf(el: Element): EventTarget[] {
  const path: EventTarget[] = [];
  for (let cur: Node | null = el; cur; cur = cur.parentNode) path.push(cur);
  return path;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('kindOf', () => {
  it('maps tags, input types and roles', () => {
    html(`
      <a id="a" href="/x"></a><button id="b"></button><input id="t"><input id="c" type="checkbox">
      <input id="s" type="submit"><div id="r" role="tab"></div><select id="sel"></select>
      <div id="m" role="menuitemradio"></div><summary id="sum"></summary>`);
    expect(kindOf(q('#a'))).toBe('link');
    expect(kindOf(q('#b'))).toBe('button');
    expect(kindOf(q('#t'))).toBe('input');
    expect(kindOf(q('#c'))).toBe('checkbox');
    expect(kindOf(q('#s'))).toBe('button');
    expect(kindOf(q('#r'))).toBe('tab');
    expect(kindOf(q('#sel'))).toBe('select');
    expect(kindOf(q('#m'))).toBe('menuitem');
    expect(kindOf(q('#sum'))).toBe('button');
  });
});

describe('describe', () => {
  it('labels buttons by text and fields by their label, never by value', () => {
    html(`
      <button id="save">  Save
        changes </button>
      <label for="email">Work email</label><input id="email" value="jane@acme.io">
      <input id="ph" placeholder="Search projects" value="secret">
      <button id="icon"><svg aria-label="Close dialog"></svg></button>
      <button id="aria" aria-label="Delete project">🗑</button>`);
    expect(describeEl(q('#save'), opts).l).toBe('Save changes');
    expect(describeEl(q('#email'), opts).l).toBe('Work email');
    expect(describeEl(q('#ph'), opts).l).toBe('Search projects');
    expect(describeEl(q('#icon'), opts).l).toBe('Close dialog');
    expect(describeEl(q('#aria'), opts).l).toBe('Delete project');
  });

  it('never takes the text of rich-text editors as their label (it is what the user typed)', () => {
    html(`
      <div id="ce" contenteditable="true" data-cl="*Editor src/Editor.tsx:5">Dear Jane, my PIN</div>
      <div id="tb" role="textbox" data-cl="*Notes src/Notes.tsx:8">private notes</div>
      <div id="ph" contenteditable="true" aria-placeholder="Write a comment">typed text</div>
      <div id="named" contenteditable="true" aria-label="Message body">typed text</div>`);
    expect(describeEl(q('#ce'), opts).l).toBeUndefined();
    expect(describeEl(q('#tb'), opts).l).toBeUndefined();
    expect(describeEl(q('#ph'), opts).l).toBe('Write a comment');
    expect(describeEl(q('#named'), opts).l).toBe('Message body');
  });

  it('does not capture long content as a label', () => {
    html(`<div id="card" data-cl="*Card src/Card.tsx:3">${'lorem ipsum '.repeat(40)}</div>`);
    expect(describeEl(q('#card'), opts).l).toBeUndefined();
  });

  it('labels clickable containers by explicit names or short captions, leaving out row and card content', () => {
    html(`
      <table><tbody><tr id="row" data-cl="*Row src/Row.tsx:3"><td>Jane Doe</td><td>Acme</td></tr></tbody></table>
      <div id="card" style="cursor: pointer"><span>Jane Doe</span><span>Acme</span></div>
      <div id="named" data-cl="*Card src/Card.tsx:3" title="Open account">Jane Doe</div>
      <div id="caption" data-cl="*Card src/Card.tsx:3">View account</div>
      <div id="tab" role="tab"><span>Account history and previous invoices</span></div>`);
    const card = resolveTarget(pathOf(q('#card')), selector)!;
    expect(describeEl(card, opts).l).toBeUndefined();
    expect(describeEl(q('#row'), opts).l).toBeUndefined();
    expect(describeEl(q('#named'), opts).l).toBe('Open account');
    expect(describeEl(q('#caption'), opts).l).toBe('View account');
    expect(describeEl(q('#tab'), opts).l).toBe('Account history and previous invoices');
  });

  it('follows ignore and mask ancestors across nested shadow roots', () => {
    html('<div data-cl-ignore><div id="host" data-cl-mask></div></div>');
    const outer = q('#host').attachShadow({ mode: 'open' });
    const innerHost = document.createElement('div');
    outer.append(innerHost);
    const inner = innerHost.attachShadow({ mode: 'open' });
    const field = document.createElement('input');
    inner.append(field);
    expect(isIgnored(field)).toBe(true);
    expect(isMasked(field)).toBe(true);
  });

  it('honours masking', () => {
    html(`<div data-cl-mask><button id="b">Pay jane</button></div><button id="c">Visible</button>`);
    expect(describeEl(q('#b'), opts).l).toBeUndefined();
    expect(describeEl(q('#c'), { ...opts, maskAllText: true }).l).toBeUndefined();
  });

  it('uses annotation and track identities independent of label and route', () => {
    html(`
      <button id="a1" data-cl="*Row src/Row.tsx:9">Open Alpha</button>
      <button id="a2" data-cl="*Row src/Row.tsx:9">Open Beta</button>
      <button id="t" data-track="export-csv">Export</button>`);
    const a1 = describeEl(q('#a1'), opts);
    const a2 = describeEl(q('#a2'), { ...opts, route: '/other' });
    expect(a1.id).toBe(a2.id);
    expect(a1).toMatchObject({ k: 'button', c: 'Row', s: 'src/Row.tsx:9' });
    expect(a1.sel).toBeUndefined();
    const t = describeEl(q('#t'), opts);
    expect(t.tr).toBe('export-csv');
  });

  it('keeps annotated identities across line moves when the annotation has a signature', () => {
    html(`
      <button id="a" data-cl="*Toolbar src/Toolbar.tsx:10 #k3">Save</button>
      <button id="b" data-cl="*Toolbar src/Toolbar.tsx:42 #k3">Save</button>
      <button id="c" data-cl="*Toolbar src/Toolbar.tsx:42 #z9">Save</button>`);
    const a = describeEl(q('#a'), opts);
    expect(a).toMatchObject({ c: 'Toolbar', s: 'src/Toolbar.tsx:10' });
    expect(describeEl(q('#b'), opts).id).toBe(a.id);
    expect(describeEl(q('#c'), opts).id).not.toBe(a.id);
  });

  it('falls back to route + label + stable selector', () => {
    html(`<form id="login"><button name="go">Sign in</button></form>`);
    const def = describeEl(q('button'), opts);
    expect(def.sel).toBe('form#login>button[name="go"]');
    expect(describeEl(q('button'), { ...opts, route: '/x' }).id).not.toBe(def.id);
  });

  it('keeps one identity for app chrome across routes', () => {
    html(
      `<header><button id="menu">Account</button></header><main><button id="m">Save</button></main>`,
    );
    expect(describeEl(q('#menu'), opts).id).toBe(
      describeEl(q('#menu'), { ...opts, route: '/other' }).id,
    );
    expect(describeEl(q('#m'), opts).id).not.toBe(
      describeEl(q('#m'), { ...opts, route: '/other' }).id,
    );
  });

  it('records link targets as route templates', () => {
    html(
      `<a id="l" href="/projects/123?tab=1">Project</a><a id="e" href="https://docs.example.com/guide">Docs</a>`,
    );
    expect(describeEl(q('#l'), opts).h).toBe('/projects/:id');
    expect(describeEl(q('#e'), opts).h).toBe('docs.example.com/guide');
  });
});

describe('stableSelector', () => {
  it('skips generated ids', () => {
    html(`<div id=":r1:"><div id="radix-:r3:"><button data-testid="buy">Buy</button></div></div>`);
    expect(stableSelector(q('button'))).toBe('button[data-testid="buy"]');
    html(`<section id="pricing"><div><button>Buy</button></div></section>`);
    expect(stableSelector(q('button'))).toBe('section#pricing>div>button');
  });
});

describe('stableSelector values', () => {
  it('skips generated test ids and names, and truncates long ones', () => {
    html(
      `<form data-testid="checkout"><div data-testid="row-48213"><input name="item_99812"></div></form>`,
    );
    expect(stableSelector(q('input'))).toBe('form[data-testid="checkout"]>div>input[type=text]');
    const long = `field_${'x'.repeat(80)}`;
    html(`<section id="s"><input name="${long}"></section>`);
    expect(stableSelector(q('input'))).toBe(`section#s>input[name="${long.slice(0, 40)}"]`);
  });
});

describe('resolveTarget', () => {
  it('ignores clicks on a label with a control (the control gets its own click)', () => {
    html(`
      <label id="l" for="agree"><span id="t">I agree</span></label><input id="agree" type="checkbox">
      <label id="wrap" style="cursor: pointer"><span id="w">Remember me</span><input id="cb" type="checkbox"></label>
      <label id="plain"><button id="b">Help</button></label>`);
    expect(resolveTarget(pathOf(q('#t')), selector)).toBeNull();
    expect(resolveTarget(pathOf(q('#w')), selector)).toBeNull();
    expect(resolveTarget(pathOf(q('#cb')), selector)).toBe(q('#cb'));
    expect(resolveTarget(pathOf(q('#b')), selector)).toBe(q('#b'));
  });

  it('climbs to the nearest interactive ancestor', () => {
    html(`<button id="b"><span><svg id="icon"></svg></span></button>`);
    expect(resolveTarget(pathOf(q('#icon')), selector)).toBe(q('#b'));
  });

  it('treats annotated elements with handlers as interactive', () => {
    html(`<div id="card" data-cl="*Card src/Card.tsx:3"><p id="p">text</p></div>`);
    expect(resolveTarget(pathOf(q('#p')), selector)).toBe(q('#card'));
  });

  it('treats cursor:pointer elements as buttons and names them by their text', () => {
    html(`<span id="fake" style="cursor: pointer">Watch demo</span>`);
    const target = resolveTarget(pathOf(q('#fake')), selector)!;
    expect(target).toBe(q('#fake'));
    expect(describeEl(target, opts)).toMatchObject({ k: 'button', l: 'Watch demo' });
  });

  it('returns null for plain content', () => {
    html(`<main><p id="p">text</p></main>`);
    expect(resolveTarget(pathOf(q('#p')), selector)).toBeNull();
  });
});
