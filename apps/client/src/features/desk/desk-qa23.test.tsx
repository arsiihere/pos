import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW as ANOW, requestRow, row } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { createAnswerSender } from '../alerts/answer';
import { AnswerSheet } from '../alerts/AnswerSheet';
import { inboxSections, inboxUnseen } from '../alerts/Inbox';
import { entry } from '../audit/test-fixtures';
import type { RequestNote } from '../billing/contracts';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { trailRow } from './data/manager-live';
import type { DeskBill } from './data/types';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { equalFigures, SplitSheet } from './flows/Split';
import { trailReason } from './manager/MoneyTrail';
import { itemCount, unitsLeft, type DeskSplit } from './model';
import { createFixtureDesk } from './testing/desk-fake';
import { typedBoxSelectAll, typedBoxSelected } from './typed-box';

// ⚠️ 05 v1.0.86 QA23 desk rows (docs/reviews/00-qa23.md "Lead rulings" 12 Dec): QA23-2, -6, -8, -13 and QA21-33.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
const PKT = 5 * 3_600_000;

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  document.getSelection()?.removeAllRanges();
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

// ------------------------------------------------------------------------------------------------ QA23-2

/** QA23's T7 bill: Rs 1,340 cash, Rs 1,213 card (the fixture's T7 with QA's totals) */
async function t7Bill(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('no T7');
  const b = r.data;
  return { ...b, splits: b.splits.map((s) => ({ ...s, totals: { ...s.totals, cash: { ...s.totals.cash, total_minor: 134_000 }, digital: { ...s.totals.digital, total_minor: 121_300 } } })) };
}
const persons = () => $$('.tk-sheet .dk-person').map((p) => p.textContent);

describe('[05 v1.0.86 QA23-2] the split sheet\'s people show the hub\'s quote — what the method will charge', () => {
  it('T7, 2 people: "Cash Rs 670 · Card Rs 607" for person 1 (the hub\'s absorber), never the desk\'s 606', async () => {
    const asked: number[] = [];
    const preview = async (n: number) => {
      asked.push(n);
      return n === 2 ? [{ cash_minor: 67_000, digital_minor: 60_700 }, { cash_minor: 67_000, digital_minor: 60_600 }] : null;
    };
    m.render(<SplitSheet bill={await t7Bill()} busy={false} onCancel={() => undefined} onSplit={() => undefined} preview={preview} />);
    await flush(6);
    expect(asked).toEqual([2]);
    expect(persons()).toEqual(['1Person 1Cash Rs 670 · Card Rs 607Rs 670', '2Person 2Cash Rs 670 · Card Rs 606Rs 670']);
  });

  it('while the quote is read (and for a count not read yet) no figure is shown — never a guess', async () => {
    let answer: ((v: Array<{ cash_minor: number; digital_minor: number }> | null) => void) | null = null;
    const preview = () => new Promise<Array<{ cash_minor: number; digital_minor: number }> | null>((res) => (answer = res));
    m.render(<SplitSheet bill={await t7Bill()} busy={false} onCancel={() => undefined} onSplit={() => undefined} preview={preview} />);
    await flush(4);
    expect(persons()).toEqual(['1Person 1', '2Person 2']);
    expect($$('[data-split-quoting]')).toHaveLength(2);
    act(() => answer!([{ cash_minor: 67_000, digital_minor: 60_700 }, { cash_minor: 67_000, digital_minor: 60_600 }]));
    await flush(4);
    expect(persons()[0]).toBe('1Person 1Cash Rs 670 · Card Rs 607Rs 670');
    // 3 people: the 2-people quote is never shown for 3
    m.click($$('.dk-chips button').find((b) => b.textContent === '3'));
    await flush(4);
    expect(persons()).toEqual(['1Person 1', '2Person 2', '3Person 3']);
  });

  it('the one function: with a read the figures are the hub\'s or none; only a shell with no read divides (v1.0.36)', async () => {
    const b = await t7Bill();
    const t = { cash: b.splits[0]!.totals.cash, digital: b.splits[0]!.totals.digital };
    expect(equalFigures(t, 2, null, true)).toBeNull();
    expect(equalFigures(t, 2, { n: 2, shares: [{ cash_minor: 67_000, digital_minor: 60_700 }, { cash_minor: 67_000, digital_minor: 60_600 }] }, true)).toEqual({ cash: [67_000, 67_000], card: [60_700, 60_600] });
    expect(equalFigures(t, 3, { n: 2, shares: [{ cash_minor: 1, digital_minor: 1 }, { cash_minor: 1, digital_minor: 1 }] }, true), 'another count\'s quote').toBeNull();
    expect(equalFigures(t, 2, null, false), 'no read: the old division').toEqual({ cash: [67_000, 67_000], card: [60_600, 60_700] });
  });
});

// ------------------------------------------------------------------------------------------------ QA23-6

const receipt = (invoice_id: string, lines: Array<{ order_item_id: string; units: number; returned_units: number }>) => ({ split_no: 1, invoice: { invoice_id, invoice_ref: invoice_id, lines } }) as unknown as DeskSplit;
const bill = (lines: Array<{ order_item_id: string; units: number; returned_units?: number }>, splits: DeskSplit[]) => ({ lines, splits }) as unknown as DeskBill;

describe('[05 v1.0.86 QA23-6] a line whose units all came back counts 0 in "n items", never below', () => {
  it('QA23 T7: one Paye on both equal receipts, both halves back; Halwa Puri kept → 1 item (was 0)', () => {
    const r1 = receipt('S4', [{ order_item_id: 'P', units: 1, returned_units: 1 }, { order_item_id: 'H', units: 1, returned_units: 0 }]);
    const r2 = receipt('S5', [{ order_item_id: 'P', units: 1, returned_units: 1 }, { order_item_id: 'H', units: 1, returned_units: 0 }]);
    const b = bill([{ order_item_id: 'P', units: 1, returned_units: 2 }, { order_item_id: 'H', units: 1, returned_units: 0 }], [r1, r2]);
    expect(itemCount(b)).toBe(1);
    expect(unitsLeft([r1, r2], b.lines[0]!), 'the Paye: off the bill (its strike-through reads the same)').toBe(0);
  });

  it('one half back on an equal split: the line stays (the other receipt still has its share)', () => {
    const r1 = receipt('S4', [{ order_item_id: 'P', units: 1, returned_units: 1 }]);
    const r2 = receipt('S5', [{ order_item_id: 'P', units: 1, returned_units: 0 }]);
    expect(itemCount(bill([{ order_item_id: 'P', units: 1, returned_units: 1 }], [r1, r2]))).toBe(1);
  });

  it('an unsplit bill: units less returned, never below 0; the column\'s receipts are the ones passed', () => {
    const r = receipt('S1', [{ order_item_id: 'N', units: 3, returned_units: 2 }]);
    expect(itemCount(bill([{ order_item_id: 'N', units: 3, returned_units: 2 }], [r]))).toBe(1);
    expect(itemCount(bill([{ order_item_id: 'N', units: 1, returned_units: 3 }], []))).toBe(0);
    const folded = bill([{ order_item_id: 'P', units: 1, returned_units: 2 }], []);
    expect(itemCount(folded, [receipt('A', [{ order_item_id: 'P', units: 1, returned_units: 1 }]), receipt('B', [{ order_item_id: 'P', units: 1, returned_units: 1 }])])).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ QA23-8

describe('[05 v1.0.86 QA23-8] a request\'s typed note shows after its reason', () => {
  it('Money trail: T9 Nihari returned, Other + "Guest left" → "Other · Guest left" (was "Other")', () => {
    const r = trailRow(entry({ action: 'bill_items_returned', subject_type: 'bill', subject_id: 'B9', table_code: 'T9', table_name: 'T9', bill_identifier: 'T9', reason: 'other', note_text: 'Guest left', amount_minor: 91_300, detail_json: JSON.stringify({ return_id: 'R1', lines: [] }) }))!;
    expect(r.kind).toBe('return');
    expect(trailReason(r)).toBe('Other · Guest left');
  });

  it('every kind with a note (a discount): the note follows; a row with no note reads its reason alone', () => {
    const d = trailRow(entry({ action: 'discount_applied', subject_type: 'bill', subject_id: 'B2', table_code: 'T2', table_name: 'T2', reason: 'other', note_text: 'Regular, birthday', amount_minor: 10_000, detail_json: JSON.stringify({}) }))!;
    expect(trailReason(d)).toMatch(/ · Regular, birthday$/);
    const plain = trailRow(entry({ action: 'bill_items_returned', subject_type: 'bill', subject_id: 'B9', table_code: 'T9', table_name: 'T9', reason: 'cold', note_text: null, amount_minor: 49_700, detail_json: JSON.stringify({ return_id: 'R2', lines: [] }) }))!;
    expect(trailReason(plain)).not.toContain(' · ');
  });

  it('the approval dialog of that return reads "Guest left" (the request-note read) — the dialog part was not reproduced', async () => {
    const n: RequestNote = { alert_id: 'R9', kind: 'return_items', reason_code: 'other', note: 'Guest left' };
    const shell = { api: { query: async () => ({ ok: true as const, data: n }) } } as unknown as Shell;
    const link = { isUp: () => true, subscribe: () => () => undefined };
    const sender = createAnswerSender({ link, context: () => null, fetch: vi.fn(), newCommandId: () => 'C' } as never);
    const r = requestRow({
      alert_id: 'R9',
      kind: 'return_items',
      family: 'action',
      lock: { kind_label_key: 'alert.return_items.lock', table_code: '9', point_code: null, requester_name: 'Sana' },
      card: { kind_label_key: 'alert.return_items.card', table_code: '9', point_code: null, requester_name: 'Sana', device_name: 'Counter 1', details: { amount: 91_300, reason: 'other', item: '1 × Beef Nihari' } },
    });
    m.render(
      <ShellContext.Provider value={shell}>
        <AnswerSheet row={r} canAnswer me={{ staffId: 'S-IMRAN', name: 'Imran' }} sender={sender} link={link} nowMs={ANOW} utcOffsetMs={0} sheet={false} onClose={() => undefined} onToast={() => undefined} />
      </ShellContext.Provider>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(m.text()).toContain('Guest left');
  });
});

// ------------------------------------------------------------------------------------------------ QA23-13

const ME = 'D-COUNTER1';
const comp = (over: Partial<Parameters<typeof row>[0]> = {}) =>
  row({ alert_id: 'C1', kind: 'line_comp', family: 'action', set: 'informed', raised_device_id: 'D-TAB1', lock: { kind_label_key: 'alert.line_comp.lock', table_code: '1', point_code: null, requester_name: 'Bilal' }, raised_at: ANOW - 3 * MIN, ...over });

describe('[05 v1.0.86 QA23-13] a cash desk\'s inbox lists no request it can neither answer nor withdraw', () => {
  it('QA23: "T1 · Comp from Bilal" reached Counter 1 as a holder (informed) → not listed, Open or Today, and not in the badge', () => {
    const open = comp();
    const closed = comp({ alert_id: 'C2', state: 'closed', decision: 'approve' });
    const s = inboxSections([open, closed], new Set(), ME);
    expect([...s.open, ...s.today, ...s.groups.flatMap((g) => g.rows)].map((r) => r.alert_id)).toEqual([]);
    expect(inboxUnseen([open], new Set(), ME)).toBe(0);
  });

  it('kept: a request this person answers (the manager\'s phone), and the cashier\'s own request (raised here)', () => {
    const answerer = comp({ alert_id: 'C3', set: 'answerer' });
    const mine = comp({ alert_id: 'D1', kind: 'discount', raised_device_id: ME });
    const s = inboxSections([answerer, mine], new Set(), ME);
    expect(s.open.map((r) => r.alert_id).sort()).toEqual(['C3', 'D1']);
  });

  it('a waiter\'s tablet (no desk rule) is unchanged: 01d tells a table\'s holder', () => {
    expect(inboxSections([comp()], undefined, 'D-TAB2').open.map((r) => r.alert_id)).toEqual(['C1']);
  });
});

// ------------------------------------------------------------------------------------------------ QA21-33

const ctrlA = (target: EventTarget = window) => {
  const e = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(e));
  return e;
};
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};

describe('[05 v1.0.86 QA21-33] Ctrl+A in a typed box selects that box only; the next key replaces it', () => {
  it('the rule: the topmost typed box\'s text is selected and the page\'s select-all prevented; a real input keeps its own', () => {
    m.render(
      <div>
        <p>Bill T7 · Rs 1,213</p>
        <b data-typed-box="code">QA1234</b>
        <input aria-label="search" defaultValue="naan" />
      </div>,
    );
    const e = { key: 'a', ctrlKey: true, metaKey: false, altKey: false, target: document.body, preventDefault: vi.fn() };
    expect(typedBoxSelectAll(e)).toBe('code');
    expect(e.preventDefault).toHaveBeenCalled();
    expect(document.getSelection()!.toString()).toBe('QA1234');
    expect(typedBoxSelected('code')).toBe(true);
    const inInput = { ...e, target: $('input')!, preventDefault: vi.fn() };
    expect(typedBoxSelectAll(inInput)).toBeNull();
    expect(inInput.preventDefault).not.toHaveBeenCalled();
    expect(typedBoxSelectAll({ ...e, key: 'c', preventDefault: vi.fn() }), 'Ctrl+C is not select-all').toBeNull();
  });

  it('the desk: T7 by card, "QA1234" typed, Ctrl+A → only the code is selected (never the page); "X" starts it afresh', async () => {
    let clock = NOW;
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen {...({ data, online: true, dayOpen: true, now: () => clock, utcOffsetMs: PKT, drawerName: 'Counter 1' } as DeskScreenProps)} />);
    await flush(8);
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(6);
    clock += 700;
    await press('*');
    for (const k of 'QA1234') await press(k);
    expect($('[data-code]')!.textContent).toBe('QA1234');
    const e = ctrlA();
    expect(e.defaultPrevented, 'the page is never selected').toBe(true);
    expect(document.getSelection()!.toString()).toBe('QA1234');
    await press('x');
    expect($('[data-code]')!.textContent).toBe('X');
    // not selected any more: typing appends again
    await press('7');
    expect($('[data-code]')!.textContent).toBe('X7');
    // Ctrl+A then Backspace empties it
    ctrlA();
    await press('Backspace');
    expect($('[data-code]')!.textContent).toBe('');
  });
});
