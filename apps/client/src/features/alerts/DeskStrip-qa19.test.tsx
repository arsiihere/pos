import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOW, row } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskAlertStrip } from './DeskStrip';

// ⚠️ 05 v1.0.80 QA19-25 (NIT): the desk strip showed "No new requests" next to an Open button (open alerts that are not
// manager requests — a Ready card, a notice — still open in the sheet). The strip names what Open shows: "1 new alert"
// / "n new alerts"; "No new requests" stands alone, never beside Open.

let m: Mounted;
let host: HTMLElement;
beforeEach(() => {
  m = mount();
  host = document.createElement('div');
  host.setAttribute('data-alert-strip', '');
  document.body.appendChild(host);
});
afterEach(() => {
  m.unmount();
  host.remove();
  setLanguage('en');
});

const ready = (id: string) => row({ alert_id: id, kind: 'ready_to_serve', family: 'action' });
const strip = () => host.querySelector<HTMLElement>('[data-strip]')!;

describe('[05 v1.0.80 QA19-25] no Open beside "No new requests"', () => {
  for (const [lang, none, one, two] of [
    ['en', 'No new requests', '1 new alert·Open', '2 new alerts·Open'],
    ['ur', 'کوئی نئی درخواست نہیں', '1 نیا الرٹ·کھولیں', '2 نئے الرٹ·کھولیں'],
  ] as const)
    it(`no request open, other alerts open → "1 new alert · Open"; nothing → "No new requests" alone (${lang})`, async () => {
      setLanguage(lang);
      m.render(<DeskAlertStrip rows={[ready('R1')]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
      await flush(4);
      expect(strip().textContent).not.toContain(none);
      expect(strip().textContent).toContain(one);
      m.render(<DeskAlertStrip rows={[ready('R1'), ready('R2')]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
      await flush(4);
      expect(strip().textContent).toContain(two);
      strip().querySelector<HTMLButtonElement>('button')!.click();
      await flush(4);
      expect(document.querySelector('[data-strip-sheet] h2')!.textContent, 'the sheet says what it lists').toBe(two.split('·')[0]);
      m.render(<DeskAlertStrip rows={[]} nowMs={NOW} noApprover={false} onOpen={() => {}} />);
      await flush(4);
      expect(strip().textContent).toBe(none);
      expect(strip().querySelector('button')).toBeNull();
    });
});
