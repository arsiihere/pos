import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen } from './DeskScreen';
import type { FlowPayment } from './data/flows-types';
import type { DeskBill } from './data/types';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';

// 12r QA R-30 (lead 2026-12-30, 12r §3.7a row 9): a REOPENED bill with Rs 0 left shows its payments with Remove, by the
// rules of the list the desk has (a manager is asked), and Close stays. For every bill: delivery, table, token.

const NOW = Date.UTC(2026, 10, 28, 9, 4);
let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

type Pay = [mode_id: string, name: string, amount_minor: number];
type Sent = Record<string, unknown>;

/** the fake's reopened T7 with nothing left to pay; `as` = whose bill it is */
async function reopenedPaid(pays: Pay[], as: Partial<DeskBill> = {}): Promise<{ removed: Sent[]; closed: Sent[]; refuse: { code: string | null } }> {
  const fx: FlowsFixtureDesk = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'reopened' });
  const removed: Sent[] = [];
  const closed: Sent[] = [];
  const refuse: { code: string | null } = { code: null };
  const bill = fx.bill.bind(fx);
  fx.bill = async (ref) => {
    const r = await bill(ref);
    if (!r.ok || r.data.reopen_count === 0) return r;
    const paid = r.data.splits.flatMap((s) => s.payments as FlowPayment[])[0]!;
    const splits = r.data.splits.map((s) => ({
      ...s,
      balance_minor: 0,
      dues: undefined,
      dues_by_mode: [],
      payments: pays.map(([mode_id, mode_name, amount_minor], i) => ({ ...paid, payment_id: `PAY${i + 1}`, mode_id, mode_name, amount_minor })),
    }));
    return { ...r, data: { ...r.data, ...as, splits, totals_by_mode: r.data.totals_by_mode.map((x) => ({ ...x, total_minor: 0 })) } as unknown as DeskBill } as typeof r;
  };
  fx.removePayment = async (p) => {
    if (refuse.code !== null) return { ok: false, error: { kind: 'api', status: 409, code: refuse.code, details: { alert_id: 'AL1' } } } as unknown as Awaited<ReturnType<FlowsFixtureDesk['removePayment']>>;
    removed.push(p as unknown as Sent);
    return { ok: true, data: { payment_id: p.payment_id, pending: { alert_id: 'AL1' } } } as Awaited<ReturnType<FlowsFixtureDesk['removePayment']>>;
  };
  const close = fx.closeSplit.bind(fx);
  fx.closeSplit = async (p) => {
    closed.push(p as unknown as Sent);
    return close(p);
  };
  m.render(<DeskScreen data={fx} flows={fx} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
  await flush(8);
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
  await flush(6);
  clock += 700; // past the 600 ms key lock
  return { removed, closed, refuse };
}

const CASES: Array<[string, Partial<DeskBill>, Pay[]]> = [
  ['a table, cash', {}, [['cash', 'Cash', 494_200]]],
  ['a delivery, a wallet', { order_type: 'delivery' } as Partial<DeskBill>, [['jazzcash', 'JazzCash', 157_500]]],
  ['a token, two payments', { order_type: 'takeaway' } as Partial<DeskBill>, [['cash', 'Cash', 100_000], ['jazzcash', 'JazzCash', 57_500]]],
];

describe('[12r R-30] a reopened bill that is fully paid', () => {
  it.each(CASES)('%s: each payment with Remove; a manager is asked, with the reason; Close stays', async (_name, as, pays) => {
    const { removed } = await reopenedPaid(pays, as);
    expect($('[data-settled]')).not.toBeNull();
    expect($$('.dk-pay [data-payment]').map((x) => x.getAttribute('data-payment'))).toEqual(pays.map((_p, i) => `PAY${i + 1}`));
    expect($('[data-remove-own]')).toBeNull(); // closed once: never without a manager
    expect($('.dk-pay')!.textContent).not.toContain('is removed at once'); // QA R-30: so the hint is not said either
    expect($$('.dk-pay__f button').map((b) => b.textContent?.trim())).toEqual(['Close bill · already paid Enter']);
    m.click($$('[data-payment] button').at(-1)!);
    await flush(4);
    m.click(document.querySelector<HTMLElement>('[data-rm-reason="wrong_mode"]')!);
    await flush(6);
    expect(removed).toEqual([{ payment_id: `PAY${pays.length}`, reason_code: 'wrong_mode' }]);
  });

  it('a refused Remove says why, in this column', async () => {
    const { refuse } = await reopenedPaid([['cash', 'Cash', 494_200]]);
    refuse.code = 'REMOVE_PAYMENT_PENDING';
    m.click($('[data-payment] button')!);
    await flush(4);
    m.click(document.querySelector<HTMLElement>('[data-rm-reason="wrong_mode"]')!);
    await flush(6);
    expect($('.dk-pay')!.textContent).toContain('A manager is already asked to remove this payment');
  });

  it('Close is as before: one tap closes it and removes nothing', async () => {
    const { closed, removed } = await reopenedPaid([['cash', 'Cash', 494_200]]);
    m.click($('.dk-pay__f button')!);
    await flush(8);
    expect(closed).toHaveLength(1);
    expect(removed).toEqual([]);
  });
});
