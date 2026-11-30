import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { DeskShift } from '../data/types';
import { createShiftFixture, FIXTURE_THRESHOLD_MINOR } from '../testing/manager-fake';
import { ShiftClose } from './ShiftClose';

// 05 v1.0.50 (DESK QA round 3, docs/reviews/05-desk-qa3.md): My shift and the shift close — QA's steps replayed.

const PKT = 5 * 3_600_000;
let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

const MODES = [
  { mode_id: 'cash', kind: 'cash' },
  { mode_id: 'card', kind: 'card' },
  { mode_id: 'qr_easypaisa', kind: 'static_qr' },
  { mode_id: 'qr_jazzcash', kind: 'static_qr' },
];
/** QA's C1 shift: card 13,973 and wallets 9,518 (Easypaisa 5,000 + JazzCash 4,518, the JazzCash one not verified) */
function qaShift(over: Partial<DeskShift> = {}) {
  const data = createShiftFixture();
  const base = data.shift;
  data.shift = async () => {
    const r = await base();
    if (!r.ok) return r;
    const s = r.data;
    return {
      ok: true,
      data: {
        ...s,
        takings: [
          s.takings[0]!,
          { mode_id: 'card', mode_name: 'Card', payment_class: 'digital', in_minor: 1_397_300, out_minor: 0, change_minor: 0, payments_count: 9, by: [] },
          { mode_id: 'qr_easypaisa', mode_name: 'Easypaisa', payment_class: 'digital', in_minor: 500_000, out_minor: 0, change_minor: 0, payments_count: 2, by: [] },
          { mode_id: 'qr_jazzcash', mode_name: 'JazzCash', payment_class: 'digital', in_minor: 451_800, out_minor: 0, change_minor: 0, payments_count: 1, by: [] },
        ],
        unverified: { count: 1, amount_minor: 451_800 },
        cash_to_safe: { count: 1, amount_minor: 2_000_000, entries: [{ entry_id: 'D-1', amount_minor: 2_000_000, bag_no: null, at: 0 }] },
        ...over,
      },
    };
  };
  return data;
}
const side = () => $$('.dk-side .dk-kv').map((k) => k.textContent);

describe('[05 v1.0.50 QD-9, R3-9, F10] "Card" in My shift is card-class only; each wallet is its own line; unverified marked', () => {
  it('C1 opens My shift: "Card Rs 13,973" (QA: "Card Rs 23,491" = card + wallets 9,518); Easypaisa and JazzCash on their own lines', async () => {
    m.render(<ShiftClose data={qaShift()} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={() => undefined} modes={MODES} />);
    await flush(8);
    const rows = side();
    expect(rows).toContain('CardRs 13,973');
    expect(rows).not.toContain('CardRs 23,491');
    expect(rows).toContain('EasypaisaRs 5,000');
    expect(rows.find((r) => r!.startsWith('JazzCash'))).toBe('JazzCashRs 4,518');
    expect(rows).toContain('Wallet payments to verify1 to verify · Rs 4,518');
  });

  it('without a modes list (an older config), the card-kind default mode alone is Card', async () => {
    m.render(<ShiftClose data={qaShift()} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={() => undefined} />);
    await flush(8);
    expect(side()).toContain('CardRs 13,973');
  });
});

describe('[05 v1.0.50 R3-Q4, MUST RUN 6] My shift lists the cash taken to the safe', () => {
  it('one drop of Rs 20,000: "Cash to safe · 1 Rs 20,000"', async () => {
    m.render(<ShiftClose data={qaShift()} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={() => undefined} modes={MODES} />);
    await flush(8);
    expect(side()).toContain('Cash to safe · 1Rs 20,000');
  });
});
