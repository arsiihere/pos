import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { PayDone } from './PayCol';
import type { FixtureScenario } from './testing/desk-fake';
import { createFixtureDesk } from './testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk, type FlowsScenario } from './testing/flows-fake';

// ⚠️ 05 v1.0.61 QA8-4 (R8-4) and QA8-5 (R8-5): the desk's ONE request wait — a no stays on the sheet that asked
// ("Rejected by Imran"), and a bill request's wait belongs to its bill (another bill's sheet is fresh). The flows
// fixture of desk-flows.test (2:04 PM, Sana on the drawer).

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
let live: (() => void) | null = null;
beforeEach(() => {
  m = mount();
  clock = NOW;
  live = null;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(o: { scenario?: FixtureScenario; flows?: FlowsScenario } = {}, over: Partial<DeskScreenProps> = {}): Promise<FlowsFixtureDesk> {
  const data = createFlowsFixture({ scenario: o.scenario ?? 'normal', now: clock, flows: o.flows ?? 'none' });
  m.render(
    <DeskScreen
      data={data}
      flows={data}
      online
      dayOpen
      now={() => clock}
      utcOffsetMs={PKT}
      drawerName="Counter 1"
      subscribeLive={(cb) => {
        live = cb;
        return () => undefined;
      }}
      {...over}
    />,
  );
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const all = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const btn = (label: string, within = '') => {
  const b = all(`${within} button`).find((x) => (x.textContent ?? '').includes(label));
  if (b === undefined) throw new Error(`no button "${label}"`);
  return b;
};
const tap = async (label: string, within = '') => {
  m.click(btn(label, within));
  await flush(8);
};
const footButtons = () => all('.tk-sheet__f button').map((b) => b.textContent);
const paidRows = () => all('.dk-list .dk-row');
const pick = async (i: number) => {
  m.click(paidRows()[i]);
  await flush(10);
};
const askReopen = async (fx: FlowsFixtureDesk) => {
  await tap('Reopen', '.dk-pay__f');
  await tap('Wrong item billed', '.tk-sheet .dk-reasons');
  await tap('Ask a manager to reopen', '.tk-sheet__f');
  expect(fx.openRequests().map((r) => r.kind)).toEqual(['reopen']);
};

describe('[05 v1.0.61 QA8-4 R8-4] a refused request tells the asker', () => {
  it('Imran says no to a reopen → the sheet stays and says "Rejected by Imran"; only Close; a new sheet is the ask again', async () => {
    const fx = await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    await pick(0);
    await askReopen(fx);
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to a manager · 0 min');
    fx.reject();
    act(() => live?.());
    await flush(10);
    expect($('.tk-sheet')).not.toBeNull();
    expect(txt('.tk-sheet .dk-wait b')).toBe('Rejected by Imran');
    expect($('.tk-sheet [data-wait-end="rejected"]')).not.toBeNull();
    expect(footButtons()).toEqual(['Close']);
    await tap('Close', '.tk-sheet__f');
    await tap('Reopen', '.dk-pay__f');
    expect($('.tk-sheet .dk-wait--end')).toBeNull();
    expect(footButtons()).toContain('Ask a manager to reopen');
  });
});

describe("[05 v1.0.61 QA8-5 R8-5] a request's waiting state belongs to its bill", () => {
  it("a reopen waiting on one paid bill: another paid bill's Reopen sheet is fresh; its own still waits", async () => {
    const fx = await desk({ flows: 'paid_today' });
    await tap('Paid · my shift', '.dk-seg');
    expect(paidRows().length).toBeGreaterThan(1);
    await pick(0);
    await askReopen(fx);
    await tap('Close', '.tk-sheet__f');
    await pick(1);
    await tap('Reopen', '.dk-pay__f');
    expect(txt('.tk-sheet .dk-wait b')).not.toMatch(/Sent to/);
    expect(footButtons()).toContain('Ask a manager to reopen');
    m.click(all('.tk-sheet__f button')[0]); // Cancel / Close
    await flush(8);
    await pick(0);
    await tap('Reopen', '.dk-pay__f');
    expect(txt('.tk-sheet .dk-wait b')).toBe('Sent to a manager · 0 min');
  });
});

describe('[05 v1.0.61 QA8-9 R8-9] the done screen says a kitchen ticket did not print', () => {
  const done = (kitchenNotPrinted?: string[]) =>
    m.render(
      <PayDone
        method="card"
        wallet="Card · Meezan"
        paid={130_100}
        gave={null}
        change={0}
        invoiceRef="QA-1"
        fiscalNumber={null}
        code="QA1234"
        printed={{ state: 'ok', printer: 'Counter 2' }}
        kitchenNotPrinted={kitchenNotPrinted}
        next={null}
        waitChange
        nextIn={null}
        onPrintTo={() => undefined}
        onReprint={() => undefined}
        onNext={() => undefined}
      />,
    );
  it('"Not printed · Kitchen printer — prints when it is back"; nothing when every ticket printed', async () => {
    done(['Kitchen printer']);
    await flush(2);
    expect(txt('[data-not-printed]')).toBe('Not printed · Kitchen printer — prints when it is back');
    done([]);
    await flush(2);
    expect($('[data-not-printed]')).toBeNull();
  });
});

// ⚠️ 05 v1.0.61 QA8-15 (R8-15): the customer display shows a method only once one is picked — with several card
// methods, "Card" alone picks none (never the first bank's "Card · HBL")
const MEEZAN = { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card' as const, payment_class: 'digital' as const, wallet: null, reference_required: true, reference_pattern: '^[0-9]{8}$', tax_rate_bp: 500, tax_set: true, qr: null };
describe('[05 v1.0.61 QA8-15 R8-15] the display waits for the card method to be picked', () => {
  it('several card methods: "*" → display idle; Card · Meezan picked → its name and due', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: clock, cardMethods: [MEEZAN] });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(all('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!);
    await flush(6);
    clock += 700;
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '*', bubbles: true })));
    await flush(6);
    expect(all('[data-card-methods] button').length).toBe(2);
    expect(data.lastShown()).toBeNull();
    m.click(all('[data-card-methods] button')[1]!);
    await flush(6);
    expect(data.lastShown()).toMatchObject({ kind: 'pay', mode_id: 'card_meezan' });
  });
});

// ⚠️ 05 v1.0.61 QA8-19 (R8-19): nothing swaps under a tap — a pointer press while the next-bill jump is pending stops it
describe('[05 v1.0.61 QA8-19 R8-19] a tap on the done screen stops the jump to the next bill', () => {
  it('Paid T7 (exact cash); a press at 2.5 s → the done screen stays past 3 s ("Staying on this bill")', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
    try {
      const data = createFixtureDesk({ scenario: 'normal', now: clock });
      m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
      await flush(8);
      m.click(all('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!);
      await flush(6);
      clock += 700;
      act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })));
      await flush(6);
      m.click(all('.tk-notes button')[0]!);
      await flush(4);
      m.click($('.dk-paid')!);
      await flush(12);
      expect($('.dk-done')).not.toBeNull();
      const tick = async (ms: number) => {
        for (let i = 0; i < ms / 500; i += 1) {
          clock += 500;
          await act(async () => void vi.advanceTimersByTime(500));
        }
        await flush(4);
      };
      await tick(2_500);
      act(() => void $('.dk-done')!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
      await flush(4);
      await tick(5_000);
      expect($('.dk-done')).not.toBeNull();
      expect(txt('.dk-done')).toContain('Staying on this bill');
    } finally {
      vi.useRealTimers();
    }
  });

  // ⚠️ 05 v1.0.72 QA14 NIT (R11-3): a tap stopped the jump, Shift did not — any key does (Shift, Control, Alt too)
  for (const key of ['Shift', 'Control', 'Alt']) {
    it(`Paid T7; ${key} pressed at 2.5 s → the done screen stays past 3 s`, async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });
      try {
        const data = createFixtureDesk({ scenario: 'normal', now: clock });
        m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
        await flush(8);
        m.click(all('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!);
        await flush(6);
        clock += 700;
        act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })));
        await flush(6);
        m.click(all('.tk-notes button')[0]!);
        await flush(4);
        m.click($('.dk-paid')!);
        await flush(12);
        expect($('.dk-done')).not.toBeNull();
        const tick = async (ms: number) => {
          for (let i = 0; i < ms / 500; i += 1) {
            clock += 500;
            await act(async () => void vi.advanceTimersByTime(500));
          }
          await flush(4);
        };
        await tick(2_500);
        act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
        await flush(4);
        await tick(5_000);
        expect($('.dk-done')).not.toBeNull();
        expect(txt('.dk-done')).toContain('Staying on this bill');
      } finally {
        vi.useRealTimers();
      }
    });
  }
});

// ⚠️ 05 v1.0.61 QA8-16 (R8-16): the return sheet names the money it reverses as paid ("Card · HBL"), never just "Card"
describe('[05 v1.0.61 QA8-16 R8-16] the return sheet names the method as paid', () => {
  it('paidByText: the desk\'s modeName for each payment in, once each, in order; nothing paid → null', async () => {
    const { paidByText } = await import('./flows/Paid');
    const pay = (mode_id: string, direction: 'in' | 'out' = 'in') => ({ mode_id, mode_name: mode_id, direction });
    const bill = (payments: unknown[]) => ({ splits: [{ payments }] }) as unknown as Parameters<typeof paidByText>[0];
    const modeName = (id: string) => (id === 'card_hbl' ? 'Card · HBL' : id === 'cash' ? 'Cash' : id);
    expect(paidByText(bill([pay('card_hbl'), pay('cash', 'out')]), modeName)).toBe('Card · HBL');
    expect(paidByText(bill([pay('cash'), pay('card_hbl'), pay('cash')]), modeName)).toBe('Cash + Card · HBL');
    expect(paidByText(bill([]), modeName)).toBeNull();
  });
});

// ⚠️ 05 v1.0.61 QA8-NIT: every credit note's "Why?" names its own lines — the second return's too (it named none)
describe('[05 v1.0.61 QA8-NIT] the second credit note\'s "Why?" names the item', () => {
  it('two returns of 1 Naan: the second give-back reads "Why? Cold / not fresh · 1 × Naan"', async () => {
    const { ReturnGivePanel } = await import('./flows/Paid');
    const ret = (id: string) => ({ return_id: id, credit_invoice_ref: `QAC${id}`, credit_minor: 4_400, refunds: [], refunded: false, at: NOW, reason_code: 'cold', lines: [{ order_item_id: 'L_NAAN', units: 1 }] });
    const bill = { splits: [{ payments: [] }], lines: [{ order_item_id: 'L_NAAN', name: 'Naan', units: 10, returned_units: 2 }], returns: [ret('1'), ret('2')] } as unknown as Parameters<typeof ReturnGivePanel>[0]['bill'];
    m.render(<ReturnGivePanel bill={bill} ret={ret('2')} clock={() => '1:00 PM'} busy={false} err={null} onGive={() => undefined} />);
    await flush(2);
    expect(m.container.textContent).toContain('1 × Naan');
  });
});

// ⚠️ 05 v1.0.61 QA8-NIT: the Paid list is newest paid first by the time each row shows
describe('[05 v1.0.61 QA8-NIT] the Paid list orders rows by their paid time', () => {
  it('T11 part 1 paid 1:09 (its bill closed 1:25) sits below the 1:20 and 1:21 rows; search keeps the hub order', async () => {
    const { paidListRows } = await import('./flows/Paid');
    const at = (h: number, mi: number) => Date.UTC(2026, 10, 28, h - 5, mi);
    const inv = (id: string, paid_at: number) => ({ invoice_id: id, invoice_ref: id, fiscal_number: null, split_no: 1, total_minor: 100, paid_at });
    const row = (bill_id: string, closed_at: number, invoices: unknown[]) => ({ bill_id, closed_at, opened_at: closed_at - 60_000, invoices }) as never;
    // "Paid · my shift": only my part of T11 (paid 1:09) is on its row; the bill closed at 1:25 by another cashier
    const rows = [row('T11', at(13, 25), [inv('T11-1', at(13, 9))]), row('T7', at(13, 21), [inv('T7-1', at(13, 21))]), row('T9', at(13, 20), [inv('T9-1', at(13, 20)), inv('T9-2', at(13, 20))])];
    expect(paidListRows(rows, true).map((x) => x.iv!.invoice_id)).toEqual(['T7-1', 'T9-1', 'T9-2', 'T11-1']);
    expect(paidListRows(rows, false).map((x) => x.iv!.invoice_id)).toEqual(['T11-1', 'T7-1', 'T9-1', 'T9-2']);
  });
});
