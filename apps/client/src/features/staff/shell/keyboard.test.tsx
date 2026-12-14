import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { isTextField, KB_MIN, keyboardUp, useKeyboardUp } from './keyboard';

// ⚠️ 02b v1.0.62 DN-B85 (QA25T-23): the keyboard is up while a text field has focus and the window is KB_MIN shorter
// than the tallest it has been at this width; the root reads data-kb="up" (the phone bars step aside).

function field(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host.firstElementChild as HTMLElement;
}

function resize(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
  window.dispatchEvent(new Event('resize'));
}

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  document.body.innerHTML = '';
  resize(1024, 768);
});

describe('[02b v1.0.62 DN-B85, QA25T-23] the keyboard', () => {
  it('a text field is a typed input, a textarea or an editable element — not a button, a checkbox, a read-only field', () => {
    expect(isTextField(field('<input type="search">'))).toBe(true);
    expect(isTextField(field('<input>'))).toBe(true);
    expect(isTextField(field('<input type="tel">'))).toBe(true);
    expect(isTextField(field('<textarea></textarea>'))).toBe(true);
    expect(isTextField(field('<input type="checkbox">'))).toBe(false);
    expect(isTextField(field('<input readonly>'))).toBe(false);
    expect(isTextField(field('<button>x</button>'))).toBe(false);
    expect(isTextField(null)).toBe(false);
  });

  it('up only with a text field focused and the window KB_MIN shorter than its tallest (the TCL: 928 → 552)', () => {
    const search = field('<input type="search">');
    expect(keyboardUp(552, 928, search)).toBe(true);
    expect(keyboardUp(928 - KB_MIN + 1, 928, search)).toBe(false);
    expect(keyboardUp(552, 928, field('<button>x</button>'))).toBe(false);
  });

  it('the hook marks the root while the keyboard is up, clears it when the field loses focus; a rotation starts anew', async () => {
    resize(600, 928);
    m = mount();
    function Shell() {
      useKeyboardUp();
      return <input type="search" aria-label="search" />;
    }
    m.render(<Shell />);
    await flush();
    const input = document.querySelector('input')!;
    input.focus();
    resize(600, 552);
    expect(document.documentElement.dataset['kb']).toBe('up');
    input.blur();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.documentElement.dataset['kb']).toBeUndefined();
    // a turn to landscape (a new width) is a new tallest height: 528 is not "the keyboard"
    input.focus();
    resize(1000, 528);
    expect(document.documentElement.dataset['kb']).toBeUndefined();
    m.unmount();
    m = undefined;
    expect(document.documentElement.dataset['kb']).toBeUndefined();
  });
});
