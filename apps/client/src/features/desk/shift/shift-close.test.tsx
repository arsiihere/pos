import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { reasonReady, ShiftClose, type ShiftCloseProps } from './ShiftClose';
import { createShiftFixture, FIXTURE_THRESHOLD_MINOR, FRAME_NOTES, type ShiftFixture } from '../testing/manager-fake';

// 05 v1.0.43 DU-20 (frames ShiftClose, ShiftCloseConfirm, ShiftCloseResult, ShiftHandover, ShiftCloseUrdu; CHANGES §4
// row Shift): the blind count by notes (DB-10), the confirm before CountShift (DG-13), the Cash difference with its
// reason above the threshold (D-13, G-13), the handover to the next cashier (DG-7), on the test fake
// (desk/testing/manager-fake.ts).

const PKT = 5 * 3_600_000;
let m: Mounted;
let data: ShiftFixture;
let done: ReturnType<typeof vi.fn<(how: string) => void>>;
beforeEach(() => {
  m = mount();
  done = vi.fn<(how: string) => void>();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function screen(over: Partial<ShiftCloseProps> = {}, fx: Parameters<typeof createShiftFixture>[0] = {}) {
  data = createShiftFixture(fx);
  m.render(<ShiftClose data={data} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={done} {...over} />);
  await flush(8);
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(2);
};
const type = async (s: string) => {
  for (const k of s) await press(k);
};
/** the frame's count through the keys: each row picked, its count typed */
async function countFrame() {
  const rows = $$('.dk-cnt');
  const counts = [FRAME_NOTES.n5000, FRAME_NOTES.n1000, FRAME_NOTES.n500, FRAME_NOTES.n100, FRAME_NOTES.n50, FRAME_NOTES.n20, FRAME_NOTES.n10];
  for (const [i, n] of counts.entries()) {
    m.click(rows[i]);
    await type(String(n));
  }
  m.click(rows[7]);
  await type('70');
}

describe('[05 v1.0.43 DU-20; DB-10, B23] Count the drawer (frame ShiftClose)', () => {
  it('note rows Rs 5,000 … Rs 10 and Coins; this shift (card, cash hidden, petty, advances, wallet to verify); my shift', async () => {
    await screen();
    expect($('.dk-h h1')!.textContent).toBe('Count the drawer');
    expect($$('.dk-cnt .note').map((n) => n.textContent)).toEqual(['Rs 5,000', 'Rs 1,000', 'Rs 500', 'Rs 100', 'Rs 50', 'Rs 20', 'Rs 10', 'Coins']);
    const side = $$('.dk-side .dk-card')[0]!;
    expect($$('.dk-side .dk-card')[0]!.querySelector('h2')!.textContent).toBe('This shift');
    expect([...side.querySelectorAll('.dk-kv')].map((k) => k.textContent)).toEqual([
      'CardRs 48,200',
      'Cashcounted at close',
      'Petty cash out−Rs 400',
      'Advances not settledRs 1,000',
      'Cash to safeRs 0', // ⚠️ 05 v1.0.50 R3-Q4: My shift lists the cash taken to the safe
      'Wallet payments to verify3 to verify · Rs 8,420',
    ]);
    expect($$('.dk-side .dk-card')[1]!.textContent).toBe('My shiftSince 12:45 PM · Counter 1 drawer · started with Rs 5,000');
    expect(m.button('Hand over to next cashier')).toBeTruthy();
  });

  // ⚠️ 05 v1.0.76 QA17 NIT 34: the side panel showed only "Petty cash out −Rs 350", never the +1,000 in
  it('[05 v1.0.76 QA17 NIT 34] this shift lists petty cash in next to petty cash out', async () => {
    await screen({}, { pettyIn: 100_000 });
    const side = [...$$('.dk-side .dk-card')[0]!.querySelectorAll('.dk-kv')].map((k) => k.textContent);
    expect(side.slice(2, 4)).toEqual(['Petty cash out−Rs 400', 'Petty cash inRs 1,000']);
  });

  it('typing into the picked row, + and −, the counted sum; no expected figure anywhere before the count (B23)', async () => {
    await screen();
    await countFrame();
    expect($('.dk-sum .money')!.textContent).toBe('Rs 54,500');
    expect($$('.dk-cnt')[3]!.querySelector('.money')!.textContent).toBe('Rs 4,700');
    m.click($$('.dk-cnt')[3]!.querySelectorAll('button')[1]);
    expect($$('.dk-cnt')[3]!.querySelector('.n')!.textContent).toBe('48');
    m.click($$('.dk-cnt')[3]!.querySelectorAll('button')[0]);
    expect($$('.dk-cnt')[3]!.querySelector('.n')!.textContent).toBe('47');
    expect($('.dk-cnt.is-sel .note')!.textContent).toBe('Rs 100');
    expect(m.container.innerHTML).not.toContain('55,050');
  });

  it('Backspace takes the last digit off; ↓ moves to the next row', async () => {
    await screen();
    await type('42');
    await press('Backspace');
    expect($$('.dk-cnt')[0]!.querySelector('.n')!.textContent).toBe('4');
    await press('ArrowDown');
    expect($('.dk-cnt.is-sel .note')!.textContent).toBe('Rs 1,000');
  });
});

// ⚠️ 05 v1.0.50 QD-4 (R3-9, F10): QA's shift — card 13,973, wallets 9,518; "Card Rs 23,491" (card + wallets) was the bug
describe('[05 v1.0.50 QD-4, R3-9 F10] the shift close side: "Card" = card methods only; wallets their own line; unverified marked', () => {
  it('[05 v1.0.50 QD-4, R3-9] Card Rs 13,973 (never 23,491); Wallets Rs 9,518; the wallet payments to verify still marked', async () => {
    data = createShiftFixture();
    const real = data.shift;
    data.shift = async () => {
      const r = await real();
      if (!r.ok) return r;
      const take = (mode_id: string, mode_kind: string, amt: number) => ({ mode_id, mode_name: mode_id, mode_kind, payment_class: 'digital' as const, in_minor: amt, out_minor: 0, change_minor: 0, payments_count: 1, by: [] });
      r.data.takings = [r.data.takings[0]!, take('card', 'card', 1_000_000), take('card_hbl', 'card', 397_300), take('easypaisa', 'static_qr', 651_800), take('jazzcash', 'static_qr', 300_000)];
      r.data.unverified = { count: 2, amount_minor: 240_000 };
      return r;
    };
    m.render(<ShiftClose data={data} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={done} />);
    await flush(8);
    const side = [...$$('.dk-side .dk-card')[0]!.querySelectorAll('.dk-kv')].map((k) => k.textContent);
    expect(side[0]).toBe('CardRs 13,973');
    expect(side[1]).toBe('WalletsRs 9,518');
    expect(side).toContain('Wallet payments to verify2 to verify · Rs 2,400');
    expect(m.text()).not.toContain('23,491');
  });
});

describe('[05 v1.0.40 DG-13; B15] Count done asks first (frame ShiftCloseConfirm)', () => {
  it('Enter → "Close your shift with Rs 54,500 counted?"; Count again sends nothing and recounts from zero (05 v1.0.47 QA-29, F46); Yes → CountShift with the notes', async () => {
    await screen();
    await countFrame();
    await press('Enter');
    expect($('.tk-dlg h2')!.textContent).toBe('Close your shift with Rs 54,500 counted?');
    expect($('.tk-dlg p')!.textContent).toBe('After this you can’t take money until you open a new shift.');
    expect($$('.tk-dlg__acts button').map((b) => b.textContent)).toEqual(['Count again', 'Yes, close shift']);
    m.click(m.button('Count again'));
    await flush(2);
    expect($('.tk-dlg')).toBeNull();
    expect(data.calls).toEqual([]);
    // F46: a real recount — every row back to 0, counted Rs 0; the cashier counts again
    expect($$('.dk-cnt').every((r) => /(^|\D)0(\D|$)/.test(r.textContent ?? ''))).toBe(true);
    await countFrame();
    m.click(m.button('Count done — show the difference'));
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'CountShift', payload: { shift_id: 'SH-SANA', counted_minor: 5_450_000, notes: FRAME_NOTES } }]);
  });

  it('offline: Count done is off and opens nothing (B12)', async () => {
    await screen({ online: false });
    expect(m.button('Count done — show the difference').getAttribute('aria-disabled')).toBe('true');
    await press('Enter');
    expect($('.tk-dlg')).toBeNull();
  });
});

describe('[05 v1.0.43 DU-20; D-13] Cash difference (frame ShiftCloseResult)', () => {
  // ⚠️ 05 v1.0.59 QA7-3 (R7-3, R6-9): a difference's reason is picked in the confirm, BEFORE the close — one CountShift
  // carries it; there is no reason step after the close
  it('[05 v1.0.59 QA7-3] the reason first: Yes is off until a reason is picked; CountShift carries the reason and the note; the result shows counted · should be · short', async () => {
    await screen();
    await countFrame();
    await press('Enter');
    await flush(6);
    expect($('.tk-dlg .dk-fld label')!.textContent).toBe('Rs 550 short — why? (needed to close)');
    expect($$('.tk-dlg [data-diff-reason]').map((b) => b.textContent)).toEqual(['Wrong change given', 'Petty cash not written', 'Card entered as cash', 'Don’t know', 'I may have miscounted']);
    const yes = m.button('Yes, close shift');
    expect(yes.getAttribute('aria-disabled')).toBe('true');
    m.click(yes);
    await flush(4);
    expect(data.calls).toEqual([]);
    m.click(m.button('Wrong change given'));
    const note = $('.tk-dlg .dk-u3-note')! as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(note, 'Gave 1000 instead of 500 at T6');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'CountShift', payload: { shift_id: 'SH-SANA', counted_minor: 5_450_000, notes: FRAME_NOTES, reason_code: 'change', note: 'Gave 1000 instead of 500 at T6' } }]);
    expect($('.dk-h h1')!.textContent).toBe('Cash difference');
    expect($('.dk-h p')!.textContent).toBe('A manager signs off this difference on their phone.');
    expect($$('.dk-diff > div').map((d) => d.textContent)).toEqual(['CountedRs 54,500', 'Should beRs 55,050', 'Cash difference · Short−Rs 550']);
    expect($('.dk-diff .is-short')).not.toBeNull();
    expect($('.dk-reasons')).toBeNull();
    expect($$('.dk-side .dk-kv')[1]!.textContent).toBe('CashRs 55,050');
    m.click(m.button('Close shift · send to manager'));
    expect(done).toHaveBeenCalled();
    expect(data.calls.map((c) => c.kind)).toEqual(['CountShift']);
  });

  it('[05 v1.0.59 QA7-3] any difference asks a reason (Extra Rs 450 too, below the sign-off threshold); Close', async () => {
    await screen();
    await countFrame();
    m.click($$('.dk-cnt')[1]!.querySelectorAll('button')[1]!); // one more Rs 1,000: Rs 55,500 → Extra Rs 450
    await press('Enter');
    await flush(6);
    expect($('.tk-dlg .dk-fld label')!.textContent).toBe('Rs 450 extra — why? (needed to close)');
    m.click(m.button('I may have miscounted'));
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect(data.calls.at(-1)!.payload).toMatchObject({ reason_code: 'count_again' });
    expect($$('.dk-diff > div')[2]!.textContent).toBe('Cash difference · ExtraRs 450');
    expect($('.dk-diff .is-short')).toBeNull();
    expect($('.dk-reasons')).toBeNull();
    m.click(m.button('Close'));
    expect(done).toHaveBeenCalled();
  });
});

// ⚠️ 05 v1.0.71 QA13-11 (BLOCKER): the screen and the slip read ONE rule (@pos/domain shiftCashLines) — after the count
// the screen reads the shift again (unblinded): Cash taken (tendered − change, once), Cash back (returns), Net cash
describe('[05 v1.0.71 QA13-11] the shift report on screen = the slip: Cash taken · Cash back (returns) · Net cash', () => {
  it('after the count: Opening 5,000 · Cash taken 51,450 · Cash back −1,000 · Net cash 50,450 · Expected 55,050 (5,000 + 50,450 − 400 petty)', async () => {
    await screen();
    await countFrame();
    await press('Enter');
    await flush(6);
    m.click(m.button('Wrong change given'));
    m.click(m.button('Yes, close shift'));
    await flush(10);
    const rows = $$('[data-shift-report] .dk-kv').map((d) => d.textContent);
    expect(rows).toContain('Opening cashRs 5,000');
    expect(rows).toContain('Cash takenRs 51,450');
    expect(rows).toContain('Cash back (returns)−Rs 1,000');
    expect(rows).toContain('Net cashRs 50,450');
    expect(rows).toContain('Expected cashRs 55,050');
  });

  // ⚠️ 05 v1.0.76 QA17-4 (lead ruling): every line the paper prints — Opening + Net cash + Petty in − Petty out − Cash to
  // safe = Expected (Ali's petty in Rs 1,000 and Sana's Rs 15,000 to the safe were missing on screen)
  it('[05 v1.0.76 QA17-4] petty cash in and out and the cash to the safe are lines: 5,000 + 50,450 + 1,000 − 400 − 15,000 = 41,050', async () => {
    await screen({}, { pettyIn: 100_000, toSafe: 1_500_000, expected: 4_105_000 });
    await countFrame();
    await press('Enter');
    await flush(6);
    m.click(m.button('Wrong change given'));
    m.click(m.button('Yes, close shift'));
    await flush(10);
    const rows = $$('[data-shift-report] .dk-kv').map((d) => d.textContent);
    expect(rows.slice(1, 9)).toEqual([
      'Opening cashRs 5,000',
      'Cash takenRs 51,450',
      'Cash back (returns)−Rs 1,000',
      'Net cashRs 50,450',
      'Petty cash inRs 1,000',
      'Petty cash out−Rs 400',
      'Cash to safe (1)−Rs 15,000',
      'Expected cashRs 41,050',
    ]);
  });
});

describe('[12 v1.6 (QA) R3-13 (1); 05 v1.0.102 DZ-5] rider money on the close screen', () => {
  // the QA day: 5,500 change money out to the rider, 5,380 back (5,000 + 500 − a 120 short), so the expected cash is 120
  // under "opening + net cash"; that is rider money, never "Advances returned −120"
  it('Rider change money out −5,500 · Rider cash back 5,380 as their own lines; no "Advances returned"', async () => {
    await screen({}, { rider: { floats_out_minor: 550_000, cash_back_minor: 538_000, short_repaid_minor: 0 }, expected: 5_493_000 });
    await countFrame();
    await press('Enter');
    await flush(6);
    m.click(m.button('Wrong change given'));
    m.click(m.button('Yes, close shift'));
    await flush(10);
    const rows = $$('[data-shift-report] .dk-kv').map((d) => d.textContent);
    expect(rows).toContain('Change money out−Rs 5,500'); // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): was "Rider change money out"
    expect(rows).toContain('Rider cash backRs 5,380');
    expect(rows.some((r) => (r ?? '').startsWith('Rider short repaid'))).toBe(false);
    expect(rows.some((r) => (r ?? '').startsWith('Advances returned'))).toBe(false);
  });
});

describe('[05 v1.0.103 DZ-8; owner D-13 + D-16 2026-12-21; QA R3-19 (1)(2)] the riders\' money gross on the close screen', () => {
  // the QA shift: riders handed in 1,750 = 870 for bills (in Cash taken) + 1,000 change money back − 120 short (approved as
  // a loss); 1,000 change money out. Expected cash is the same number as DZ-5's (− 1,000 + 880).
  const rider = { floats_out_minor: 100_000, cash_back_minor: 88_000, short_repaid_minor: 0, handed_in_minor: 175_000, floats_back_minor: 100_000, short_minor: 12_000, extra_minor: 0, written_off_minor: 12_000 };
  async function closed(fx: Parameters<typeof createShiftFixture>[0]) {
    await screen({}, fx);
    await countFrame();
    await press('Enter');
    await flush(6);
    m.click(m.button('Wrong change given'));
    m.click(m.button('Yes, close shift'));
    await flush(10);
    return $$('[data-shift-report] .dk-kv').map((d) => d.textContent ?? '');
  }

  it('sum lines Change money out / back, Rider short before Expected; memo lines Riders handed in, For bills, written off after Difference', async () => {
    const rows = await closed({ rider, expected: 5_493_000 });
    const at = (r: string) => rows.indexOf(r);
    expect(at('Change money out−Rs 1,000')).toBeGreaterThan(0);
    expect(at('Change money backRs 1,000')).toBe(at('Change money out−Rs 1,000') + 1);
    expect(at('Rider short−Rs 120')).toBe(at('Change money backRs 1,000') + 1);
    expect(at('Expected cashRs 54,930')).toBe(at('Rider short−Rs 120') + 1); // no Advances returned between: unchanged sum
    expect(rows.some((r) => r.startsWith('Rider cash back') || r.startsWith('Rider extra') || r.startsWith('Advances returned'))).toBe(false);
    const diff = rows.findIndex((r) => r.startsWith('Difference'));
    expect(rows.slice(diff + 1, diff + 4)).toEqual(['Riders handed inRs 1,750', 'For bills, in Cash takenRs 870', 'Rider short written offRs 120']);
    expect($$('[data-shift-report] [data-memo]').length).toBe(3);
  });

  it('owner D-16: the shift\'s delivery charges as a memo line; none → no line', async () => {
    const rows = await closed({ rider, expected: 5_493_000, deliveryCharge: 30_000 });
    expect($$('[data-shift-report] [data-memo]').map((d) => d.textContent)).toEqual(['Riders handed inRs 1,750', 'For bills, in Cash takenRs 870', 'Rider short written offRs 120', 'Delivery chargesRs 300']);
    expect(rows.indexOf('Delivery chargesRs 300')).toBeGreaterThan(rows.findIndex((r) => r.startsWith('Difference')));
  });

  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the shift's returns on their own line, with who approved them
  it('owner D-19: "Returns · 1" with the amount refunded and "approved by Imran, Ali" as memo lines after Difference; none → no line', async () => {
    const rows = await closed({ returns: { count: 1, amount_minor: 65_000, approvers: [{ staff_id: 'S-IMR', name: 'Imran' }, { staff_id: 'S-ALI', name: 'Ali' }] } });
    expect($$('[data-shift-report] [data-memo]').map((d) => d.textContent)).toEqual(['Returns · 1Rs 650', 'approved by Imran, Ali']);
    expect(rows.indexOf('Returns · 1Rs 650')).toBeGreaterThan(rows.findIndex((r) => r.startsWith('Difference')));
  });

  it('no rider money, no delivery charges → no memo lines', async () => {
    await closed({});
    expect($$('[data-shift-report] [data-memo]').length).toBe(0);
  });
});

describe('[05 v1.0.40 DG-7; D-13] Hand over the drawer (frame ShiftHandover)', () => {
  it('next cashier from the roster (never me or the shift’s person); the same count; confirm with the name; HandoverCount', async () => {
    await screen();
    m.click(m.button('Hand over to next cashier'));
    await flush(4);
    expect($('.dk-h h1')!.textContent).toBe('Hand over the drawer');
    expect($$('.dk-fld .dk-reasons button').map((b) => b.textContent)).toEqual(['Ali', 'Nadia', 'Kamran']);
    expect(m.button('Pick who takes over').getAttribute('aria-disabled')).toBe('true');
    m.click(m.button('Ali'));
    await countFrame();
    m.click(m.button('Hand over to Ali'));
    expect($('.tk-dlg h2')!.textContent).toBe('Hand over to Ali with Rs 54,500 counted?');
    m.click(m.button('Yes, hand over'));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'HandoverCount', payload: { shift_id: 'SH-SANA', counted_minor: 5_450_000, notes: FRAME_NOTES, to_staff_id: 'S-ALI' } }]);
    expect($('.dk-h h1')!.textContent).toBe('Cash difference');
  });
});

// ⚠️ 05 v1.0.52 QA4-23 (R4-23; docs/reviews/05-desk-qa4.md): order takers (Bilal, Owais) were offered as the next
// cashier, and the page said "shift stays open" while the confirm said you can't take money until a new shift opens
describe('[05 v1.0.52 QA4-23 R4-23] hand-over: only people who can run the drawer; the copy agrees', () => {
  it('the hub\'s handover_to (Ali, Nadia) — never the roster\'s order takers; "Your shift closes here"', async () => {
    data = createShiftFixture();
    const shift0 = data.shift.bind(data);
    data.shift = async (...a: Parameters<typeof shift0>) => {
      const r = await shift0(...a);
      return r.ok ? { ...r, data: { ...r.data, handover_to: [{ staff_id: 'S-ALI', display_name: 'Ali' }, { staff_id: 'S-NADIA', display_name: 'Nadia' }] } } : r;
    };
    data.roster = async () => ({ ok: true, data: [{ staff_id: 'S-ALI', display_name: 'Ali' }, { staff_id: 'S-BILAL', display_name: 'Bilal' }, { staff_id: 'S-OWAIS', display_name: 'Owais' }, { staff_id: 'S-NADIA', display_name: 'Nadia' }] });
    m.render(<ShiftClose data={data} online utcOffsetMs={PKT} thresholdMinor={FIXTURE_THRESHOLD_MINOR} canSkip={false} meName="Sana" onDone={done} />);
    await flush(8);
    m.click(m.button('Hand over to next cashier'));
    await flush(4);
    expect($$('.dk-fld .dk-reasons button').map((b) => b.textContent)).toEqual(['Ali', 'Nadia']);
    expect($('.dk-h p')!.textContent).toBe('Count with the next cashier. Your shift closes here and the drawer goes to their shift.');
    expect($('.dk-h p')!.textContent).not.toContain('stays open');
  });
});

describe('[05 §6.18] close without counting (skip-blind-count only)', () => {
  it('without the grant: no button; with it: the confirm → CloseShift skip_count', async () => {
    await screen();
    expect(m.buttons().some((b) => b.textContent === 'Close without counting')).toBe(false);
    m.unmount();
    m = mount();
    await screen({ canSkip: true });
    m.click(m.button('Close without counting'));
    expect($('.tk-dlg h2')!.textContent).toBe('Close without counting');
    m.click($$('.tk-dlg__acts button')[1]!);
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'CloseShift', payload: { shift_id: 'SH-SANA', skip_count: true } }]);
    expect(done).toHaveBeenCalled();
  });
});

describe('[05 v1.0.43 DU-29] Urdu RTL (frame ShiftCloseUrdu)', () => {
  it('the drawn texts from the Urdu table; money stays LTR', async () => {
    setLanguage('ur');
    await screen();
    expect($('.dk-h h1')!.textContent).toBe('دراز گنیں');
    expect($$('.dk-cnt .note')[7]!.textContent).toBe('سکے');
    expect($('.dk-sum span')!.textContent).toBe('گنا گیا');
    expect($('.dk-sum .money')!.getAttribute('dir')).toBe('ltr');
  });
});

// ⚠️ 05 v1.0.52 QA4-9 (R4-9; docs/reviews/05-desk-qa4.md): "Cash difference · Extra" asked "Why is cash short?"
describe('[05 v1.0.52 QA4-9 R4-9] an extra asks why there is extra cash', () => {
  it('counted Rs 1,100 over → "Cash difference · Extra", "Why is there extra cash? (needed above Rs 500)"', async () => {
    await screen();
    const rows = $$('.dk-cnt');
    const counts = [FRAME_NOTES.n5000, FRAME_NOTES.n1000, FRAME_NOTES.n500, FRAME_NOTES.n100, FRAME_NOTES.n50, FRAME_NOTES.n20, FRAME_NOTES.n10];
    for (const [i, n] of counts.entries()) {
      m.click(rows[i]);
      await type(String(n));
    }
    m.click(rows[7]);
    await type('1170');
    await press('Enter');
    await flush(6);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): asked in the confirm, before the close — an extra asks about extra cash
    expect($('.tk-dlg .dk-fld label')!.textContent).toMatch(/^Rs [\d,]+ extra — why\? \(needed to close\)$/);
    m.click(m.button('Don’t know'));
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect($$('.dk-diff > div')[2]!.textContent).toContain('Extra');
  });
});

// ⚠️ 05 v1.0.55 QA5-44 (R5-44; docs/reviews/05-desk-qa5.md): "Count done — show the difference" closed the shift first
describe('[05 v1.0.55 QA5-44 R5-44] blind close = count → show the difference → confirm close', () => {
  it('QA: Count done shows counted · should be · difference and closes NOTHING; only "Yes, close shift" sends CountShift', async () => {
    await screen();
    await countFrame();
    m.click(m.button('Count done — show the difference'));
    await flush(6);
    expect($$('.tk-dlg [data-diff-before-close] > div').map((d) => d.textContent)).toEqual(['CountedRs 54,500', 'Should beRs 55,050', 'Cash difference · Short−Rs 550']);
    expect(data.calls).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    m.click(m.button('Wrong change given')); // ⚠️ 05 v1.0.59 QA7-3: a difference's reason first
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect(data.calls.map((c) => c.kind)).toEqual(['CountShift']);
  });
});

describe('[05 v1.0.54 R5-39 BLOCKER] expected cash = cash only; the wallet not received is its own line', () => {
  it('QA replay: Sana\'s drawer expects Rs 12,738, counted Rs 12,800 → "Extra Rs 62"; "Wallet not received Rs 3,031" separate; no sign-off', async () => {
    await screen({}, { expected: 1_273_800, notReceived: 303_100 });
    m.click($$('.dk-cnt')[7]!);
    await type('12800');
    await press('Enter');
    await flush(6);
    m.click(m.button('I may have miscounted')); // ⚠️ 05 v1.0.59 QA7-3: a difference's reason first
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect($$('.dk-diff > div').map((d) => d.textContent)).toEqual(['CountedRs 12,800', 'Should beRs 12,738', 'Cash difference · ExtraRs 62']);
    expect($('.dk-diff .is-short')).toBeNull();
    expect($('[data-wallet-not-received]')!.textContent).toBe('Wallet not received−Rs 3,031');
    expect(m.container.textContent).not.toContain('15,769');
    expect(m.container.textContent).not.toContain('2,969');
    expect($('.dk-reasons')).toBeNull();
    const side = $$('.dk-side .dk-kv').map((d) => d.textContent);
    expect(side).toContain('CashRs 12,738');
    expect(side).toContain('Wallet not received−Rs 3,031');
  });

  it('[05 v1.0.55 QA5-44] the difference BEFORE the close follows R5-39 too: Should be Rs 12,738, Extra Rs 62, the wallet its own line; nothing sent yet', async () => {
    await screen({}, { expected: 1_273_800, notReceived: 303_100 });
    m.click($$('.dk-cnt')[7]!);
    await type('12800');
    await press('Enter');
    await flush(6);
    expect($$('.tk-dlg [data-diff-before-close] > div').map((d) => d.textContent)).toEqual(['CountedRs 12,800', 'Should beRs 12,738', 'Cash difference · ExtraRs 62']);
    expect($('.tk-dlg [data-preview-not-received]')!.textContent).toBe('Wallet not received−Rs 3,031');
    expect(data.calls).toEqual([]);
  });
});

// ⚠️ 05 v1.0.61 QA8-3 (R8-3): "Don't know" alone unlocked the close with an empty note
describe('[05 v1.0.61 QA8-3 R8-3] "Don\'t know" is a reason only with a typed note', () => {
  it('Yes stays off on "Don\'t know" until a note is typed; CountShift carries the reason and the note', async () => {
    await screen();
    await countFrame();
    await press('Enter');
    await flush(6);
    expect($('.tk-dlg [data-diff-note-label]')!.textContent).toBe('Note (optional)');
    m.click(m.button('Don’t know'));
    // ⚠️ 05 v1.0.62 QA9-13 (R9-13): the note is required now — its label says so
    expect($('.tk-dlg [data-diff-note-label]')!.textContent).toBe('Note (required)');
    const yes = m.button('Yes, close shift');
    expect(yes.getAttribute('aria-disabled')).toBe('true');
    m.click(yes);
    await flush(4);
    expect(data.calls).toEqual([]);
    const note = $('.tk-dlg .dk-u3-note')! as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(note, 'Recounted twice');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(m.button('Yes, close shift').getAttribute('aria-disabled')).not.toBe('true');
    m.click(m.button('Yes, close shift'));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'CountShift', payload: { shift_id: 'SH-SANA', counted_minor: 5_450_000, notes: FRAME_NOTES, reason_code: 'unknown', note: 'Recounted twice' } }]);
  });

  it('reasonReady: a reason; "Don\'t know" only with a note (spaces are no note)', () => {
    expect(reasonReady(null, 'x')).toBe(false);
    expect(reasonReady('change', '')).toBe(true);
    expect(reasonReady('unknown', '  ')).toBe(false);
    expect(reasonReady('unknown', 'Recounted')).toBe(true);
  });
});
