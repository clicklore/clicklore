import { describe, expect, it } from 'vitest';
import { fieldValue, isSensitive } from './capture/values';

function field<T extends Element>(markup: string): T {
  document.body.innerHTML = markup;
  return document.body.querySelector('input,textarea,select') as T;
}

describe('isSensitive', () => {
  it('blocks secrets and payment fields', () => {
    for (const markup of [
      '<input type="password">',
      '<input type="hidden" name="csrf">',
      '<input autocomplete="cc-number">',
      '<input autocomplete="one-time-code">',
      '<input name="card_number">',
      '<input aria-label="Security code">',
      '<input placeholder="API key">',
      '<input id="user-pin">',
      // a "show password" toggle turned the field into a plain text input
      '<label>Password <input type="text"></label>',
      '<span id="l">Card verification</span><input aria-labelledby="l">',
    ]) {
      expect(isSensitive(field(markup)), markup).toBe(true);
    }
  });

  it('allows ordinary fields', () => {
    for (const markup of [
      '<input type="search" placeholder="Search projects">',
      '<input name="project_name">',
      '<textarea name="feedback"></textarea>',
      '<select name="plan"></select>',
      '<input name="spinner">',
      '<label>Project name <input type="text"></label>',
    ]) {
      expect(isSensitive(field(markup)), markup).toBe(false);
    }
  });
});

describe('fieldValue', () => {
  it('describes selects, checkboxes and radios like a person would', () => {
    const select = field<HTMLSelectElement>(
      '<select><option value="t">Team</option><option value="p" selected>Pro plan</option></select>',
    );
    expect(fieldValue(select, false)).toBe('Pro plan');
    const box = field<HTMLInputElement>('<input type="checkbox" checked>');
    expect(fieldValue(box, false)).toBe('checked');
    const radio = field<HTMLInputElement>(
      '<input type="radio" value="m" aria-label="Monthly" checked>',
    );
    expect(fieldValue(radio, false)).toBe('Monthly');
    const text = field<HTMLInputElement>('<input value="relaunch">');
    expect(fieldValue(text, false)).toBe('relaunch');
  });
});
