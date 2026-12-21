import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { createFlowsFixture } from './testing/flows-fake';
import { ReturnSheet } from './flows/Paid';
import type { DeskBill, DeskTodayRow } from './data/types';

// ⚠️ 12 v1.6 (QA R3-24, owner D-26 2026-12-21 "D-26: B."): the last food line returned on one receipt while the delivery
// charge sits on another — the sheet says where to return it (the hub's preview `delivery_charge_elsewhere`); money unchanged.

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

async function bill(): Promise<DeskBill> {
  const data = createFlowsFixture({ scenario: 'normal', now: NOW, flows: 'paid_today' });
  const seed = (await data.billsToday({ state: 'paid' })) as { ok: true; data: { data: DeskTodayRow[] } };
  const base = ((await data.bill({ bill_id: seed.data.data[0]!.bill_id })) as { ok: true; data: DeskBill }).data;
  const line = { ...base.lines[0]!, order_item_id: 'L-F', name: 'Naan', units: 1, base_minor: 3_000, returned_units: 0, tags: [] as DeskBill['lines'][number]['tags'], part_of: null };
  return { ...base, identifier: 'D6', state: 'closed', lines: [line], returns: [] };
}

describe('[12 v1.6 R3-24, owner D-26] the return sheet names the receipt that carries the delivery charge', () => {
  for (const [label, preview, shown] of [
    ['the charge on another receipt: "Delivery charge is on receipt S000016 — return it there"', { credit_minor: 3_000, delivery_charge_elsewhere: { invoice_ref: 'S000016' } }, 'Delivery charge is on receipt S000016 — return it there'],
    ['no field: no line', { credit_minor: 3_000 }, null],
  ] as const) {
    it(label, async () => {
      m.render(<ReturnSheet bill={await bill()} invoiceRef="S000017" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={() => undefined} onWithdraw={() => undefined} preview={async () => preview} initial={{ 'L-F': 1 }} />);
      await flush();
      if (shown === null) expect($('[data-ret-charge-elsewhere]')).toBeNull();
      else expect($('[data-ret-charge-elsewhere]')!.textContent).toBe(shown);
    });
  }
});
