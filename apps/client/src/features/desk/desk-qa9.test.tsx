import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { groupRows, toPayCount } from './model';
import { paidParts, PayDone, PaySettled, receiptStateOf, receiptText } from './PayCol';

// ⚠️ 05 v1.0.62 (QA9, docs/reviews/05-desk-qa9.md): the desk's QA9 rules that live in one helper each.

describe('[05 v1.0.62 QA9-1 (R9-1); 03c v1.0.21 PQ9-1] the receipt line reads the hub\'s print state — never a fixed "Receipt printing"', () => {
  const job = (state: string, printer: string | null = 'Counter printer') => ({ job_id: 'J', doc_kind: 'receipt', state, printer_name: printer, last_error: null });
  it('failed (the printer unreachable, or the job behind a failing head) → "Not printed · Counter printer"', () => {
    const st = receiptStateOf([job('failed')]);
    expect(st).toEqual({ state: 'failed', error: null, printer: 'Counter printer' });
    expect(receiptText(st!)).toBe('Not printed · Counter printer');
  });
  it('printed only from the hub\'s ack → "Printed on Counter printer"', () => {
    expect(receiptText(receiptStateOf([job('printed')])!)).toBe('Printed on Counter printer');
  });
  it('waiting / printing → "Receipt printing on …"; the LAST receipt job counts; no receipt job → null', () => {
    expect(receiptText(receiptStateOf([job('printed'), job('waiting')])!)).toBe('Receipt printing on Counter printer');
    expect(receiptStateOf([{ ...job('failed'), doc_kind: 'check' }])).toBeNull();
  });
});

describe('[05 v1.0.62 QA9-10 (R9-10)] a mixed bill names every method it was paid by (paidParts, the one place)', () => {
  const modes = [
    { mode_id: 'cash', name: 'Cash', kind: 'cash' },
    { mode_id: 'card_hbl', name: 'HBL', kind: 'card' },
  ];
  it('the in-payments of every part, per method, in the order taken; out-payments are not money paid', () => {
    const splits = [
      { payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 147_400 }] },
      { payments: [{ mode_id: 'card_hbl', direction: 'in', amount_minor: 133_400 }, { mode_id: 'cash', direction: 'out', amount_minor: 4_400 }] },
    ];
    expect(paidParts(splits, modes)).toEqual([
      { name: 'Cash', amount: 147_400 },
      { name: 'Card · HBL', amount: 133_400 },
    ]);
  });
});

describe('[05 v1.0.62 QA9-6 (R9-6)] a reopened bill already paid: the done screen says "Already paid" — no method, no "Customer gave"', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
  });
  it('PayDone with no method', () => {
    const noop = () => undefined;
    m = mount();
    m.render(
      <PayDone method={null} paid={130_100} gave={null} change={0} invoiceRef="QAS1" fiscalNumber={null} code={null} printed={{ state: 'none' }} next={null} waitChange nextIn={null} onPrintTo={noop} onReprint={noop} onNext={noop} />,
    );
    const hero = document.querySelector('.dk-done__hero')!.textContent ?? '';
    expect(hero).toContain('Already paid');
    expect(document.querySelector('[data-paid-by]')!.textContent).toBe('Already paid');
    expect(document.body.textContent).not.toMatch(/Customer gave|Cash/);
  });
  it('PaySettled is one button', () => {
    m = mount();
    m.render(<PaySettled disabled={false} onClose={() => undefined} />);
    expect([...document.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Close bill · already paid Enter']);
  });
});

describe('[05 v1.0.62 QA9-11 (R9-11)] Start day reads the bill list again — never "Bills didn\'t load" left from the closed day', () => {
  let mm: Mounted | null = null;
  afterEach(() => {
    mm?.unmount();
    mm = null;
  });
  it('the list failed while no day was open; the day opens → the rows are there', async () => {
    const NOW = Date.UTC(2026, 10, 28, 9, 4);
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    let closed = true;
    data.openBills = async () => (closed ? { ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } } : real());
    mm = mount();
    const view = (dayOpen: boolean) => <DeskScreen data={data} online dayOpen={dayOpen} now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />;
    mm.render(view(false));
    await flush(8);
    expect(document.body.textContent).toContain('Bills didn’t load');
    closed = false;
    mm.render(view(true));
    await flush(8);
    expect(document.body.textContent).not.toContain('Bills didn’t load');
  });
});

describe('[05 v1.0.62 QA9-15 (R9-15)] before the first read the rail says "Loading…" — never "No bills to pay · Rs 0"', () => {
  let mm: Mounted | null = null;
  afterEach(() => {
    mm?.unmount();
    mm = null;
  });
  it('the open-bills read still on its way → Loading…; back → the rows', async () => {
    const NOW = Date.UTC(2026, 10, 28, 9, 4);
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    data.openBills = async () => {
      await gate;
      return real();
    };
    mm = mount();
    mm.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    expect(document.querySelector('[data-rail-loading]')?.textContent).toBe('Loading…');
    expect(document.body.textContent).not.toContain('No bills to pay');
    release();
    await flush(8);
    expect(document.querySelector('[data-rail-loading]')).toBeNull();
  });
});

describe('[05 v1.0.62 QA9-15 (R9-15); 02b SH-1] the rail\'s To pay chip and the Cash desk badge are one count (toPayCount)', () => {
  let mm: Mounted | null = null;
  afterEach(() => {
    mm?.unmount();
    mm = null;
  });
  it('a bill waiting for a manager counts on the chip as on the badge (Waiting to pay + Waiting for a manager)', async () => {
    const NOW = Date.UTC(2026, 10, 28, 9, 4);
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const r = await data.openBills();
    if (!r.ok) throw new Error('fixture');
    const g = groupRows(r.data.bills);
    expect(g.manager.length, 'the fixture has a bill waiting for a manager').toBeGreaterThan(0);
    mm = mount();
    mm.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    const chip = document.querySelector('.dk-seg button .tk-chip')!.textContent;
    expect(chip).toBe(String(toPayCount(g)));
    expect(toPayCount(g)).toBe(g.asked.length + g.manager.length);
  });
});
