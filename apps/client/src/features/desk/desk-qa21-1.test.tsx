import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, returnErrText } from './DeskScreen';
import { createFlowsFixture } from './testing/flows-fake';
import { ReturnSheet } from './flows/Paid';
import { receiptLeft, receiptSplit, receiptsWithLeft, sharesElsewhere } from './model';
import type { DeskBill, DeskTodayRow } from './data/types';

// ⚠️ 05 v1.0.81 QA21-1 (BLOCKER, docs/reviews/00-qa21.md): a split bill is many receipts. On T9 (by items: Nihari on
// QAS000020, Halwa Puri on QAS000021) tapping QAS000021 opened QAS000020; its return was refused with "Not paid —
// nothing was taken · Only {units} of this item can be returned" and Print again printed QAS000020. On T7 (equal split)
// a return from QAS000018 gave back its half and struck the line, so QAS000019's half could never be given back; "Whole
// bill" offered only what was left of part 1. Every per-receipt action now takes the receipt tapped.

const NOW = Date.UTC(2026, 11, 11, 7, 30);
const PKT = 5 * 3_600_000;
let m: Mounted;
beforeEach(() => {
  m = mount();
  try {
    localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const ok = <T,>(data: T) => ({ ok: true as const, data });

type Inv = NonNullable<DeskBill['splits'][number]['invoice']>;
const cash = (id: string, amount_minor: number) => ({ payment_id: id, mode_id: 'cash', mode_name: 'Cash', payment_class: 'cash', direction: 'in', amount_minor, tendered_minor: null, change_minor: 0, reference: null, taken_by_name: 'Sana', has_reference: false });
const totals = (total_minor: number) => ({ subtotal_minor: total_minor, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor });

/** T9 by items (Nihari Rs 914 on QAS000020, Halwa Puri Rs 548 on QAS000021), or T7 equal (Paye + Halwa Puri on both) */
function splitBill(base: DeskBill, mode: 'items' | 'equal', returned: { inv: 'I1' | 'I2'; line: string } | null = null): DeskBill {
  const lines = [
    { ...base.lines[0]!, order_item_id: 'L-NIHARI', name: mode === 'items' ? 'Beef Nihari' : 'Paye', units: 1, base_minor: 75_000, returned_units: 0, tags: [] as DeskBill['lines'][number]['tags'], part_of: null },
    { ...base.lines[0]!, order_item_id: 'L-HALWA', name: 'Halwa Puri', units: 1, base_minor: 45_000, returned_units: 0, tags: [] as DeskBill['lines'][number]['tags'], part_of: null },
  ];
  const back = (inv: string, id: string) => (returned !== null && returned.inv === inv && returned.line === id ? 1 : 0);
  const inv = (id: 'I1' | 'I2', ref: string, ids: string[]): Inv => ({ invoice_id: id, invoice_ref: ref, fiscal_number: null, fiscal_state: 'not_required', lines: ids.map((x) => ({ order_item_id: x, units: 1, returned_units: back(id, x) })) });
  const [a, b] = mode === 'items' ? [91_400, 54_800] : [67_000, 60_600];
  const s = base.splits[0]!;
  return {
    ...base,
    identifier: mode === 'items' ? 'T9' : 'T7',
    state: 'closed',
    lines,
    returns: returned === null ? [] : [{ return_id: 'R1', credit_invoice_ref: 'QAC000003', credit_invoice_id: 'C3', credit_minor: 27_500, refunds: [], refunded: true, at: NOW, invoice_id: returned.inv, lines: [{ order_item_id: returned.line, units: 1 }] }],
    splits: [
      { ...s, split_no: 1, state: 'closed', payments: [cash('P1', a)] as never, totals: { cash: totals(a), digital: totals(a), as_paid: totals(a) }, invoice: inv('I1', mode === 'items' ? 'QAS000020' : 'QAS000018', mode === 'items' ? ['L-NIHARI'] : ['L-NIHARI', 'L-HALWA']) },
      { ...s, split_no: 2, state: 'closed', payments: [cash('P2', b)] as never, totals: { cash: totals(b), digital: totals(b), as_paid: totals(b) }, invoice: inv('I2', mode === 'items' ? 'QAS000021' : 'QAS000019', mode === 'items' ? ['L-HALWA'] : ['L-NIHARI', 'L-HALWA']) },
    ],
  };
}

const row = (bill: DeskBill, mode: 'items' | 'equal'): DeskTodayRow =>
  ({
    bill_id: bill.bill_id,
    identifier: bill.identifier,
    order_type: 'dine_in',
    opened_at: NOW - 3_600_000,
    closed_at: NOW - 60_000,
    taken_by_name: 'Sana',
    methods: [{ mode_id: 'cash', name: 'Cash' }],
    invoices: bill.splits.map((s) => ({ invoice_id: s.invoice!.invoice_id, invoice_ref: s.invoice!.invoice_ref, fiscal_number: null, split_no: s.split_no, total_minor: s.totals.as_paid.total_minor, paid_at: NOW - 60_000, methods: [{ mode_id: 'cash', name: 'Cash' }], payers: [] })),
    total_minor: mode === 'items' ? 146_200 : 127_600,
    paid_minor: mode === 'items' ? 146_200 : 127_600,
    returned_minor: 0,
    net_minor: mode === 'items' ? 146_200 : 127_600,
    reopen_count: 0,
    reprint_count: 0,
  }) as unknown as DeskTodayRow;

/** the desk on the flows fixture, its Paid list holding the split bill; the hub calls of the receipts recorded */
async function deskWith(mode: 'items' | 'equal') {
  const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'paid_today' });
  const seed = (await data.billsToday({ state: 'paid' })) as { ok: true; data: { data: DeskTodayRow[] } };
  const any = (await data.bill({ bill_id: seed.data.data[0]!.bill_id })) as { ok: true; data: DeskBill };
  let bill = splitBill(any.data, mode);
  const r = row(bill, mode);
  const calls = { print: [] as string[], ret: [] as Array<{ invoice_id: string; lines: unknown }>, preview: [] as string[] };
  data.billsToday = (async () => ok({ data: [r], next_cursor: null })) as typeof data.billsToday;
  const realBill = data.bill.bind(data);
  data.bill = (async (ref: { bill_id?: string }, o?: unknown) => (ref.bill_id === bill.bill_id ? ok(bill) : realBill(ref as never, o as never))) as typeof data.bill;
  data.printBillDocument = (async (p: { ref_id: string }) => (calls.print.push(p.ref_id), ok({ job_id: 'J', printer_name: 'Counter printer' }))) as unknown as typeof data.printBillDocument;
  data.returnFromInvoice = (async (p: { invoice_id: string; lines: unknown }) => (calls.ret.push({ invoice_id: p.invoice_id, lines: p.lines }), ok({ pending: { alert_id: `A-${calls.ret.length}` } }))) as typeof data.returnFromInvoice;
  data.returnPreview = (async (invoice_id: string) => (calls.preview.push(invoice_id), ok({ credit_minor: invoice_id === 'I1' ? 27_500 : 24_800 }))) as typeof data.returnPreview;
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 1" />);
  await flush(10);
  m.click($$('.dk-seg button')[1]);
  await flush(10);
  return { calls, setBill: (b: DeskBill) => (bill = b), base: any.data };
}

const tap = async (ref: string) => {
  m.click($(`[data-paid-inv="${ref}"]`));
  await flush(10);
};
const btn = (re: RegExp) => $$('button').find((b) => re.test(b.textContent ?? ''));

describe('[05 v1.0.81 QA21-1] a split bill: every per-receipt action takes the receipt tapped', () => {
  it('by items: tapping QAS000021 opens QAS000021 (Rs 548), Print again prints it, and Return lists only its Halwa Puri and asks of it', async () => {
    const { calls } = await deskWith('items');
    await tap('QAS000021');
    expect($('[data-paid-inv="QAS000021"]')!.className).toContain('is-sel');
    expect($('[data-paid-inv="QAS000020"]')!.className).not.toContain('is-sel');
    const pay = $('.dk-pay')!.textContent ?? '';
    expect(pay).toContain('QAS000021');
    expect(pay).not.toContain('QAS000020');
    expect(pay).toContain('548');
    m.click(btn(/Print again/));
    await flush(6);
    expect(calls.print).toEqual(['I2']);
    m.click(btn(/Return an item/));
    await flush(6);
    const sheet = $('.dk-sheet, [role="dialog"]')!;
    expect(sheet.textContent).toContain('QAS000021');
    expect(sheet.textContent).toContain('Halwa Puri');
    expect(sheet.textContent).not.toContain('Beef Nihari');
    m.click([...sheet.querySelectorAll<HTMLElement>('button[aria-label="+"]')][0]);
    m.click([...sheet.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cold / not fresh' || /Cold/.test(b.textContent ?? '')));
    await flush(6);
    expect(calls.preview.every((x) => x === 'I2')).toBe(true);
    m.click(sheet.querySelector('[data-ret-ask]'));
    await flush(6);
    // its one dish, all of it: 'all' of THAT receipt (never of QAS000020)
    expect(calls.ret).toEqual([{ invoice_id: 'I2', lines: 'all' }]);
  });

  it('equal split: after QAS000018 gave back its Halwa Puri half, QAS000018 offers "the share on QAS000019"; the line is still returnable there and is preset', async () => {
    const { calls, setBill, base } = await deskWith('equal');
    setBill(splitBill(splitBill(base, 'equal'), 'equal', { inv: 'I1', line: 'L-HALWA' }));
    await tap('QAS000018');
    const offer = $('[data-share-left="QAS000019"]')!;
    expect(offer.textContent).toContain('1 × Halwa Puri · the share on QAS000019 is still paid');
    m.click([...offer.querySelectorAll<HTMLElement>('button')][0]);
    await flush(8);
    const sheet = $('.dk-sheet, [role="dialog"]')!;
    expect(sheet.textContent).toContain('QAS000019');
    expect(sheet.querySelector('.dk-u2-on')?.textContent).toContain('Halwa Puri');
    m.click([...sheet.querySelectorAll<HTMLElement>('button')].find((b) => /Cold/.test(b.textContent ?? '')));
    await flush(6);
    m.click(sheet.querySelector('[data-ret-ask]'));
    await flush(6);
    expect(calls.ret).toEqual([{ invoice_id: 'I2', lines: [{ order_item_id: 'L-HALWA', units: 1 }] }]);
  });

  it('equal split: "Whole bill" covers every receipt — the money of both, one ask of each receipt', async () => {
    const { calls } = await deskWith('equal');
    await tap('QAS000018');
    m.click(btn(/Return an item/));
    await flush(6);
    const sheet = $('.dk-sheet, [role="dialog"]')!;
    m.click(sheet.querySelector('[data-ret-whole]'));
    await flush(8);
    expect(sheet.querySelector('[data-ret-all]')!.textContent).toBe('Whole bill · every receipt: QAS000018 + QAS000019');
    expect(sheet.textContent).toContain('523'); // Rs 275 + Rs 248
    m.click([...sheet.querySelectorAll<HTMLElement>('button')].find((b) => /Cold/.test(b.textContent ?? '')));
    await flush(6);
    m.click(sheet.querySelector('[data-ret-ask]'));
    await flush(8);
    expect(calls.ret).toEqual([
      { invoice_id: 'I1', lines: 'all' },
      { invoice_id: 'I2', lines: 'all' },
    ]);
  });
});

describe('[05 v1.0.81 QA21-1] the receipt model and the refusal text', () => {
  const fx = async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'paid_today' });
    const seed = (await data.billsToday({ state: 'paid' })) as { ok: true; data: { data: DeskTodayRow[] } };
    return ((await data.bill({ bill_id: seed.data.data[0]!.bill_id })) as { ok: true; data: DeskBill }).data;
  };

  it('receiptSplit picks the receipt named (else the first); an equal split keeps the other half returnable', async () => {
    const b = splitBill(await fx(), 'equal', { inv: 'I1', line: 'L-HALWA' });
    expect(receiptSplit(b, 'I2')!.invoice!.invoice_ref).toBe('QAS000019');
    expect(receiptSplit(b, null)!.invoice!.invoice_ref).toBe('QAS000018');
    expect(receiptLeft(receiptSplit(b, 'I1'), 'L-HALWA')).toBe(0);
    expect(receiptLeft(receiptSplit(b, 'I2'), 'L-HALWA')).toBe(1);
    expect(sharesElsewhere(b, 'I1', 'L-HALWA')).toEqual([{ invoice_id: 'I2', invoice_ref: 'QAS000019', left: 1 }]);
    expect(receiptsWithLeft(b).map((s) => s.split_no)).toEqual([1, 2]);
  });

  it('a by-items receipt lists only its own dishes; picking a share of an equal split says where the rest is', async () => {
    const items = splitBill(await fx(), 'items');
    m.render(<ReturnSheet bill={items} receipt={receiptSplit(items, 'I2')} invoiceRef="QAS000021" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={() => undefined} onWithdraw={() => undefined} />);
    expect($$('.dk-u2-ret').map((x) => x.querySelector('.n')!.textContent)).toEqual(['Halwa Puri']);
    m.unmount();
    m = mount();
    const eq = splitBill(await fx(), 'equal');
    m.render(<ReturnSheet bill={eq} receipt={receiptSplit(eq, 'I1')} invoiceRef="QAS000018" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={() => undefined} onWithdraw={() => undefined} initial={{ 'L-HALWA': 1 }} />);
    expect($('[data-ret-share]')!.textContent).toBe('Part of this was paid on QAS000019 · return it there too to give it all back');
  });

  it('RETURN_UNITS_EXCEEDED reads "Return not asked · Only 0 of this item can be returned" — never "{units}", never "Not paid"', () => {
    const text = String(returnErrText({ kind: 'api', status: 422, code: 'RETURN_UNITS_EXCEEDED', details: { order_item_id: 'L', returnable_units: 0 } } as never));
    expect(text).toBe('Return not asked · Only 0 of this item can be returned');
    expect(text).not.toContain('{');
    expect(text).not.toContain('Not paid');
  });
});

describe('[05 v1.0.81 QA21-1] the bill column of an equal split', () => {
  it('one share back: the line is not struck ("1 returned" but still standing); both shares back: struck', async () => {
    const { setBill, base } = await deskWith('equal');
    const half = splitBill(base, 'equal', { inv: 'I1', line: 'L-HALWA' });
    half.lines = half.lines.map((l) => (l.order_item_id === 'L-HALWA' ? { ...l, returned_units: 1 } : l));
    setBill(half);
    await tap('QAS000018');
    const line = () => $$('.dk-ln').find((x) => (x.textContent ?? '').includes('Halwa Puri'))!;
    expect(line().className).not.toContain('dk-ln--off');
    const both = { ...half, splits: half.splits.map((s) => ({ ...s, invoice: { ...s.invoice!, lines: s.invoice!.lines!.map((x) => (x.order_item_id === 'L-HALWA' ? { ...x, returned_units: 1 } : x)) } })) };
    setBill(both);
    await tap('QAS000019');
    expect(line().className).toContain('dk-ln--off');
  });
});
