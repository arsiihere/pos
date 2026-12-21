import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { createFlowsFixture } from './testing/flows-fake';
import { ReturnSheet } from './flows/Paid';
import type { DeskBill, DeskTodayRow } from './data/types';

// ⚠️ 12 v1.6 (QA R3-24, owner D-22 2026-12-21): the last food line of a paid delivery returned also returns its delivery
// charge in the same give-back — the return sheet says so before the ask ("incl. Delivery charge Rs 250", from the
// hub's preview `delivery_charge_minor`); a partial food return names no charge.

const NOW = Date.UTC(2026, 11, 21, 7, 30);
let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);

async function deliveryBill(): Promise<DeskBill> {
  const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'paid_today' });
  const seed = (await data.billsToday({ state: 'paid' })) as { ok: true; data: { data: DeskTodayRow[] } };
  const base = ((await data.bill({ bill_id: seed.data.data[0]!.bill_id })) as { ok: true; data: DeskBill }).data;
  const line = (order_item_id: string, name: string, base_minor: number) => ({ ...base.lines[0]!, order_item_id, name, units: 1, base_minor, returned_units: 0, tags: [] as DeskBill['lines'][number]['tags'], part_of: null });
  return { ...base, identifier: 'D4', state: 'closed', lines: [line('L-TIKKA', 'Chicken tikka', 65_000), line('L-CHARGE', 'Delivery charge', 25_000)], returns: [] };
}

describe('[12 v1.6 R3-24, owner D-22] the return sheet names the delivery charge that comes back with the last food line', () => {
  for (const [label, preview, shown] of [
    ['the last food line: "incl. Delivery charge Rs 250" under Money back', { credit_minor: 90_000, delivery_charge_minor: 25_000 }, 'incl. Delivery charge Rs 250'],
    ['a partial food return: no charge line', { credit_minor: 65_000 }, null],
  ] as const) {
    it(label, async () => {
      const bill = await deliveryBill();
      m.render(<ReturnSheet bill={bill} invoiceRef="QAS000015" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={() => undefined} onWithdraw={() => undefined} preview={async () => preview} initial={{ 'L-TIKKA': 1 }} />);
      await flush();
      expect($('.dk-kv--b')!.textContent).toContain(preview.credit_minor === 90_000 ? 'Rs 900' : 'Rs 650');
      if (shown === null) expect($('[data-ret-charge]')).toBeNull();
      else expect($('[data-ret-charge]')!.textContent).toBe(shown);
    });
  }
});
