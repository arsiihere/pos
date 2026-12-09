import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { heldRefusal } from './manager/DayClose';
import type { HubError } from '../../api/hub-admin';

// ⚠️ 05 v1.0.72 QA14-12 (owner ruling A, 8 Dec): T8's 4 Naan were held ("not sent to the kitchen") yet charged by card
// with no prompt. Paying a bill that has held lines asks first: "N items held, not sent yet. Send now / Remove from bill".
// Send now fires them (02b SendHeldOrder; a toast says so, never silent); Remove takes them off the bill (02b RemoveItems
// through the route; the bill is read again: the total without them). Either answer leaves no held line, so a split /
// partial pay is asked on its first payment only.

const NOW = Date.UTC(2026, 11, 8, 9, 4);
const PKT = 5 * 3_600_000;
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const q = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const qq = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
type Lines = { lines: Array<Array<unknown>> };

async function openT7(onRemoveHeld?: (ids: string[], bill_id: string) => Promise<HubError | null>) {
  const data = createFixtureDesk({ now: NOW });
  const b = data.internals().find({ seating_id: 'seat-T7' })!;
  b.lines.push([4, 'Held Naan', 40, 'held']);
  m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 2" {...(onRemoveHeld === undefined ? {} : { onRemoveHeld })} />);
  await flush(8);
  m.click(qq('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
  await flush(8);
  return { data, b: b as unknown as Lines };
}
const heldShown = () => qq('.dk-ln').some((l) => l.textContent?.includes('Held Naan'));

describe('[05 v1.0.72 QA14-12] paying a bill with held lines asks first', () => {
  it('Cash on a bill with 4 held Naan: "4 items held, not sent yet." — Send now / Remove from bill; no hold, no payment yet', async () => {
    const { data } = await openT7(async () => null);
    m.click(q('[data-method="cash"]'));
    await flush(4);
    const dlg = q('[data-held-dlg]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('h2')!.textContent).toBe('4 items held, not sent yet.');
    expect(dlg.querySelector('[data-held-send]')!.textContent).toContain('Send now');
    expect(dlg.querySelector('[data-held-remove]')!.textContent).toContain('Remove from bill');
    expect(data.sent().filter((x) => x.type === 'StartPaying' || x.type === 'AddPayment')).toEqual([]);
  });

  it('Send now: SendHeldOrder for the held round, a toast says it went (never silent); the next Cash opens the pay panel', async () => {
    const { data } = await openT7();
    m.click(q('[data-method="cash"]'));
    await flush(4);
    m.click(q('[data-held-send]'));
    await flush(10);
    expect(data.sent().filter((x) => x.type === 'SendHeldOrder').map((x) => x.payload)).toEqual([{ order_id: 'bill-seat-T7-held', at_pay: true }]); // ⚠️ 02b v1.0.52 DN-B61: the pay prompt's Send now fires at once
    expect(q('[data-held-dlg]')).toBeNull();
    expect(m.container.textContent).toContain('Held items sent to the kitchen (4)');
    m.click(q('[data-method="cash"]'));
    await flush(6);
    expect(q('[data-held-dlg]')).toBeNull();
    expect(data.sent().some((x) => x.type === 'StartPaying')).toBe(true);
  });

  it('Remove from bill: this counter takes the pay hold, the route removes the held round at_pay of that bill (lead Option 1), the hold is released; the bill is read again without it; never asked again', async () => {
    let removed: string[] = [];
    let at: string | null = null;
    const ctx: { b: Lines | null } = { b: null };
    const { b, data } = await openT7(async (ids, bill_id) => {
      removed = ids;
      at = bill_id;
      ctx.b!.lines = ctx.b!.lines.filter((l) => l[3] !== 'held');
      return null;
    });
    ctx.b = b;
    expect(heldShown()).toBe(true);
    m.click(q('[data-method="card"]'));
    await flush(4);
    m.click(q('[data-held-remove]'));
    await flush(10);
    expect(removed).toEqual(['bill-seat-T7-held']);
    const started = data.sent().filter((x) => x.type === 'StartPaying');
    expect(started).toHaveLength(1);
    expect(at).not.toBeNull();
    expect(data.sent().filter((x) => x.type === 'StopPaying').map((x) => x.payload)).toEqual([{ bill_id: at }]);
    expect(q('[data-held-dlg]')).toBeNull();
    expect(m.container.textContent).toContain('Held items removed from the bill (4)');
    expect(heldShown()).toBe(false);
    m.click(q('[data-method="card"]'));
    await flush(4);
    expect(q('[data-held-dlg]')).toBeNull();
  });

  it('the race: the waiter sent it meanwhile (409 ITEM_WRONG_STAGE sent) → "Already sent to the kitchen", asked again with Send now only', async () => {
    const { data } = await openT7(async () => ({ kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { stage: 'sent' } }) as HubError);
    m.click(q('[data-method="cash"]'));
    await flush(4);
    m.click(q('[data-held-remove]'));
    await flush(10);
    expect(m.container.textContent).toContain('Already sent to the kitchen');
    expect(q('[data-held-dlg]')).not.toBeNull();
    expect(q('[data-held-remove]')).toBeNull();
    expect(q('[data-held-send]')).not.toBeNull();
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toEqual([]);
  });
});

describe('[05 v1.0.72 QA14-12] the day close names the held rounds it will not carry', () => {
  it('held_items → "Not sent yet: T8 · 4 × Naan. Send now or Remove from bill on the Cash desk first."; another reason → null', () => {
    expect(heldRefusal({ reason: 'held_items', orders: [{ order_id: 'O', identifier: 'T8', lines: [{ name: 'Naan', units: 4 }] }], count: 1 })).toBe('Not sent yet: T8 · 4 × Naan. Send now or Remove from bill on the Cash desk first.');
    expect(heldRefusal({ reason: 'unbilled_orders', orders: [] })).toBeNull();
  });
});

// ⚠️ 05 v1.0.72 QA14-27 (MINOR): on Counter 2 opening a bill scrolled the whole page and cut the top bar. Opening a bill
// puts the page and every parent of the desk back at the top (QA-29 F51's open-shift rule, now on every bill opened).
describe('[05 v1.0.72 QA14-27] opening a bill never leaves the page scrolled', () => {
  it('a parent of the desk scrolled by 120 px → opening T7 puts it back at 0', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={PKT} drawerName="Counter 2" />);
    await flush(8);
    const parent = m.container;
    parent.scrollTop = 120;
    expect(parent.scrollTop).toBe(120);
    m.click(qq('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(8);
    expect(parent.scrollTop).toBe(0);
  });
});
