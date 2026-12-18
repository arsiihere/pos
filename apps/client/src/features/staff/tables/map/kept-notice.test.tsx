import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import { KeptNotice } from './DineFloor';

// ⚠️ 02a v1.1.23 DN-74: the person had already acted when the sign-in's landing was due — the tablet never moved them;
// the floor says so: "<table>'s order isn't sent · Open" (Open goes to that order's screen).

const KEPT = { table_id: 'TBL-7', table_name: 'T7', href: '/order/dine_in/TBL-7?free=1&guests=2' };
let m: Mounted;
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

describe('[02a v1.1.23 DN-74] the floor notice of a restored unsent order', () => {
  it('"T7\'s order isn\'t sent · Open"; Open goes to its order screen', () => {
    m = mount();
    let opened = 0;
    m.render(<KeptNotice kept={KEPT} onOpen={() => (opened += 1)} />);
    const el = m.container.querySelector<HTMLElement>('[data-kept-unsent]')!;
    expect(el.textContent).toContain("T7's order isn't sent");
    m.click(m.button('Open', el));
    expect(opened).toBe(1);
  });

  it('Urdu', () => {
    setLanguage('ur');
    m = mount();
    m.render(<KeptNotice kept={KEPT} onOpen={() => undefined} />);
    const el = m.container.querySelector<HTMLElement>('[data-kept-unsent]')!;
    expect(el.textContent).toContain('\u2068T7\u2069 کا آرڈر نہیں بھیجا گیا'); // the name is bidi-isolated (fill)
    expect(el.textContent).toContain('کھولیں');
  });
});
