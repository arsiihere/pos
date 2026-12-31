import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { createPermissions } from '../staff/shell/permissions';
import { createToastBus } from '../staff/shell/toast';
import { closedElsewhere, DeskScreen } from './DeskScreen';
import type { DeskBill } from './data/types';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';

// ⚠️ 05 v1.0.114 BD-1 (08e QA P9-43, MAJOR, money): a bill above the buyer details' amount took the money, then the hub
// refused the close and the Cash desk had no form for the details. They are asked before the money, can be skipped, and
// what was typed goes with one close of that bill only.

const NOW = Date.UTC(2026, 11, 29, 7, 30);
const T7 = 'bill-seat-T7';
const LIMIT = 5_000_000;
const ID = '3520212345671';
const TYPES = [
  { type: 'CNIC', label: 'CNIC', pattern: '^[0-9]{13}$', strip: '-' },
  { type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' },
];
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
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(8);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(8);
  clock += 700; // past the 600 ms key lock
};
const sheet = () => $('.dlg__t h2')?.textContent ?? null;
const row = () => $('[data-buyer]')?.dataset['buyer'] ?? null;
const sent = (d: FlowsFixtureDesk, type: string) => d.sent().filter((x) => x.type === type).map((x) => x.payload as Record<string, unknown>);

async function desk(o: { grant?: 'allowed' | 'requires_approval'; waive?: (d: FlowsFixtureDesk) => unknown } = {}) {
  const d = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'none' });
  d.setBuyer(T7, { threshold_minor: LIMIT });
  const command = vi.fn<(type: string, payload: unknown) => Promise<unknown>>(async () => ({ ok: true as const, data: o.waive?.(d) ?? (d.setBuyer(T7, { threshold_minor: LIMIT, waived: true }), { bill_id: T7, changed: true }) }));
  const shell = {
    api: { query: vi.fn(), command },
    live: createLiveBus(),
    toasts: createToastBus(),
    permissions: createPermissions({ 'close-without-buyer-id': { grant: o.grant ?? 'allowed', scope: 'branch' } } as never),
    config: { config: () => null, snapshot: () => ({ billing: { jurisdiction: { rules: [{ effective_from: '2026-01-01', buyer_id: { threshold_minor: LIMIT, accepted_types: TYPES } }] } } }), subscribe: () => () => undefined },
    clock: { nowMs: () => clock, utcOffsetMs: 0 },
    online: true,
  } as unknown as Shell;
  m.render(
    <ShellContext.Provider value={shell}>
      <DeskScreen data={d} flows={d} online dayOpen now={() => clock} utcOffsetMs={0} drawerName="Counter 1" subscribeLive={() => () => undefined} />
    </ShellContext.Provider>,
  );
  await flush(8);
  return { d, command };
}
const type = (el: Element | null | undefined, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const fillForm = async () => {
  type($$('.b5-fld input')[0], 'Ali Raza');
  m.click($$('.b5-chip').find((c) => c.textContent?.includes('CNIC')));
  type($$('.b5-fld input')[1], ID);
  await flush(2);
  m.click($('.acts .btn--primary'));
  await flush(6);
};
const cashExact = async () => {
  await press('/');
  m.click($$('.tk-notes button')[0]);
  await flush(4);
};
const paid = async () => {
  m.click($('.dk-paid'));
  await flush(16);
};

describe('[05 v1.0.114 BD-1] the buyer\'s details before the money', () => {
  it('Final bill opens the form and sends nothing; the entry goes with the close, once, and is gone from the page', async () => {
    const { d } = await desk();
    await open('T7');
    expect(row()).toBe('needed');
    expect($('[data-buyer]')?.textContent).toContain('Bill above Rs 50,000');
    await cashExact();
    await paid();
    expect(sheet()).toBe('Buyer details');
    expect(d.sent().filter((x) => /AddPayment|CloseSplit/.test(x.type))).toEqual([]);
    await fillForm();
    expect(sheet()).toBeNull();
    expect(row()).toBe('added');
    expect(m.container.innerHTML).not.toContain(ID);
    await paid();
    expect(sent(d, 'AddPayment')).toHaveLength(1);
    expect(sent(d, 'AddPayment')[0]).not.toHaveProperty('buyer');
    expect(sent(d, 'CloseSplit').map((x) => x['buyer'])).toEqual([{ name: 'Ali Raza', tax_id: { type: 'CNIC', value: ID } }]);
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
    expect(m.container.innerHTML).not.toContain(ID);
  });

  it('Enter opens the form too, and keys pressed over it never reach the pay panel', async () => {
    const { d } = await desk();
    await open('T7');
    await cashExact();
    const gave = $('.tk-tendered')?.textContent;
    await press('Enter');
    expect(sheet()).toBe('Buyer details');
    await press('9');
    await press('Enter');
    expect($('.tk-tendered')?.textContent).toBe(gave);
    expect(sent(d, 'AddPayment')).toHaveLength(0);
    await press('Escape');
    expect(sheet()).toBeNull();
    expect(row()).toBe('needed');
  });

  it('Skip (allowed): one tap, no approval; the bill closes with no buyer', async () => {
    const { d, command } = await desk();
    await open('T7');
    await cashExact();
    await paid();
    const skip = $$('.acts button')[0]!;
    expect(skip.textContent).toBe('Skip');
    m.click(skip);
    await flush(12);
    expect(command.mock.calls.map(([t, p]) => [t, p])).toEqual([['WaiveBuyerId', { bill_id: T7 }]]);
    expect(sheet()).toBeNull();
    expect(row()).toBe('waived');
    await paid();
    expect(sent(d, 'CloseSplit')).toHaveLength(1);
    expect(sent(d, 'CloseSplit')[0]).not.toHaveProperty('buyer');
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
  });

  it('a role set back to "needs approval" asks: the form waits, nothing is paid', async () => {
    const { d, command } = await desk({ grant: 'requires_approval', waive: () => ({ bill_id: T7, pending: { alert_id: 'A1' } }) });
    const mine = d.myRequests!.bind(d);
    // the hub's row has no table code
    d.myRequests = async () => {
      const r = await mine();
      return r.ok && command.mock.calls.length > 0 ? { ...r, data: [{ alert_id: 'A1', kind: 'close_without_buyer_id', raised_at: clock, text: '— · Close without buyer ID · Usman' }] } : r;
    };
    await open('T7');
    await cashExact();
    await paid();
    expect($$('.acts button')[0]!.textContent).toContain('Needs approval');
    m.click($$('.acts button')[0]);
    await flush(10);
    expect(sheet()).toBe('Buyer details');
    expect(sent(d, 'AddPayment')).toHaveLength(0);
    // 08e QA P9-68: the waiting row names the bill
    expect($('[data-mine]')?.textContent).toMatch(/T7 · Close without buyer ID/);
  });

  it('typed on T7, another bill opened: T7\'s entry is dropped and never goes with the other', async () => {
    const { d } = await desk();
    await open('T7');
    m.click($('[data-buyer] button'));
    await flush(4);
    await fillForm();
    expect(row()).toBe('added');
    const other = $$('.dk-row').map((r) => r.querySelector('.dk-id')?.textContent).find((x) => x !== 'T7' && x !== undefined)!;
    await open(other);
    await open('T7');
    expect(row()).toBe('needed');
    expect(sent(d, 'CloseSplit')).toHaveLength(0);
  });

  it('no answer to the close: Try again sends the same buyer again, with no second AddPayment', async () => {
    const { d } = await desk();
    const real = d.closeSplit.bind(d);
    const got: unknown[] = [];
    let lost = true;
    d.closeSplit = async (p) => {
      got.push((p as { buyer?: unknown }).buyer);
      if (lost) return (lost = false), { ok: false, error: { kind: 'network' } } as never;
      return real(p);
    };
    await open('T7');
    m.click($('[data-buyer] button'));
    await flush(4);
    await fillForm();
    await cashExact();
    await paid();
    await paid();
    expect(got).toHaveLength(2);
    expect(got[1]).toEqual(got[0]);
    expect(got[0]).toMatchObject({ name: 'Ali Raza' });
    expect(sent(d, 'AddPayment')).toHaveLength(1);
  });

  it('the bill goes above the amount between the payment and the close: the form opens, the close needs no second payment', async () => {
    const { d } = await desk();
    d.setBuyer(T7, null);
    const real = d.addPayment.bind(d);
    d.addPayment = async (p) => {
      const r = await real(p);
      d.setBuyer(T7, { threshold_minor: LIMIT });
      return r;
    };
    await open('T7');
    expect(row()).toBeNull();
    await cashExact();
    await paid();
    expect(sheet()).toBe('Buyer details');
    expect($('.dk-pay')?.textContent).toContain('This bill is above Rs 50,000');
    expect($('.dk-pay')?.textContent).not.toMatch(/[{}]/);
    await fillForm();
    await paid();
    expect(sent(d, 'AddPayment')).toHaveLength(1);
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
  });

  it('the bill went above the amount since the desk read it: Paid asks for the details, no money sent', async () => {
    const { d } = await desk();
    d.setBuyer(T7, null);
    await open('T7');
    await cashExact();
    d.setBuyer(T7, { threshold_minor: LIMIT });
    await paid();
    expect(sheet()).toBe('Buyer details');
    expect(sent(d, 'AddPayment')).toHaveLength(0);
  });

  it('a bill under the amount: no row, no item in More, and it pays as before', async () => {
    const { d } = await desk();
    d.setBuyer(T7, null);
    await open('T7');
    expect(row()).toBeNull();
    const more = async () => {
      m.click($$('.dk-acts button').find((b) => b.textContent?.includes('More')));
      await flush(4);
      const said = $('.tk-dlg')?.textContent ?? '';
      await press('Escape');
      return said;
    };
    expect(await more()).not.toContain('CNIC');
    await cashExact();
    await paid();
    expect(sheet()).toBeNull();
    expect(d.internals().bills.get('seat-T7')!.closed).toBe(true);
  });
});

describe('[05 v1.0.114 BD-5; QA P9-75] a bill this same person closed by settling a rider', () => {
  const closed = { closed_by: { by_staff_name: 'Usman', at: NOW }, splits: [{ payments: [{ taken_by_staff_id: 'S_USMAN', direction: 'in', amount_minor: 104_000 }] }] } as unknown as DeskBill;
  it('is no news of somebody else; another person\'s close still says whose money is on it (PC-7)', () => {
    expect(closedElsewhere(closed, { staff_id: 'S_USMAN', name: 'Usman' }, 0)).toBeNull();
    const other = { ...closed, closed_by: { by_staff_name: 'Imran', at: NOW } } as unknown as DeskBill;
    expect(closedElsewhere(other, { staff_id: 'S_USMAN', name: 'Usman' }, 0)).toContain('Imran');
    expect(closedElsewhere(other, { staff_id: 'S_USMAN', name: 'Usman' }, 0)).toContain('1,040');
  });
});
