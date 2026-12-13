import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { usePadKeys } from './pad-keys';

// ⚠️ 05 v1.0.91 QA26-6: THE keyboard of every on-screen PIN pad (sign-in and its take-over prompt, the answer sheet's
// PIN step, the manager phone's approvals): heard with the focus anywhere in its layer or on <body>; never a typed
// field's keys, never under another open dialog.

let m: Mounted;
afterEach(() => m?.unmount());

function Pad({ heard, inDialog = true }: { heard: string[]; inDialog?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  usePadKeys(ref, (k) => (/^\d$/.test(k) ? (heard.push(k), true) : false));
  const pad = (
    <div ref={ref} data-pad="">
      <button type="button">1</button>
    </div>
  );
  return inDialog ? (
    <div role="dialog">
      <p data-msg="">Sana is signed in on this device</p>
      {pad}
    </div>
  ) : (
    pad
  );
}

describe('[05 v1.0.91 QA26-6] usePadKeys', () => {
  it('a digit with the focus on <body> (a tap on the message) or on a key reaches the pad, once', () => {
    const heard: string[] = [];
    m = mount();
    m.render(<Pad heard={heard} />);
    m.key(document.body, '4');
    m.key(m.container.querySelector('[data-pad] button'), '2');
    m.key(m.container.querySelector('[data-msg]'), '7');
    expect(heard).toEqual(['4', '2', '7']);
  });

  it('a typed field keeps its digits; a pad under another open dialog hears nothing; Ctrl+digit is the browser’s', () => {
    const heard: string[] = [];
    m = mount();
    m.render(<Pad heard={heard} />);
    const field = document.body.appendChild(document.createElement('input'));
    m.key(field, '1');
    field.remove();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '2', ctrlKey: true, bubbles: true }));
    const top = document.body.appendChild(document.createElement('div'));
    top.setAttribute('role', 'dialog');
    m.key(document.body, '3');
    top.remove();
    expect(heard).toEqual([]);
  });

  it('a pad on the page (no dialog) hears nothing while a dialog is open over it', () => {
    const heard: string[] = [];
    m = mount();
    m.render(<Pad heard={heard} inDialog={false} />);
    m.key(document.body, '5');
    const top = document.body.appendChild(document.createElement('div'));
    top.setAttribute('role', 'dialog');
    m.key(document.body, '6');
    top.remove();
    expect(heard).toEqual(['5']);
  });
});
