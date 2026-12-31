import { aBranchConfig } from '@pos/events/testing';
import { act } from 'react';
import { expect, it } from 'vitest';
import { mount } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import { EMPTY_CART } from '../order-screen/cart';
import { SendDialog } from './SendDialog';

// ⚠️ 02b v1.0.74 LF-10 (QA P4-18): two family deals, the second one the hub's part "-p2"; the food 11:57, the drink 11:42.
it('[02b v1.0.74 LF-10] "Sent": the deal and the header say when its food comes, never "Now"', () => {
  setLanguage('en');
  const at = (h: number, min: number) => Date.UTC(2026, 11, 31, h, min);
  const line = (order_item_id: string, eta_ms: number | null) => ({ order_item_id, eta_ms, from_stock: false, zone_served: false });
  const choice = (deal_part_id: string, order_item_id: string) => ({ deal_part_id, item_id: `I_${order_item_id}`, order_item_id });
  const cart = { ...EMPTY_CART, lines: [{ key: 'D', deal_id: 'DEAL', quantity: 2, options: [], deal_choices: [choice('P1', 'FOOD'), choice('P2', 'DRINK')] }] };
  const result = {
    order_id: 'O1',
    token: null,
    groups: [{ group_id: 'g1', promise_ms: at(11, 42), order_item_ids: ['DRINK', 'DRINK-p2'] }, { group_id: 'g2', promise_ms: at(11, 57), order_item_ids: ['FOOD', 'FOOD-p2'] }],
    lines: [line('D', null), line('FOOD', at(11, 55)), line('DRINK', at(11, 40)), line('D-p2', null), line('FOOD-p2', at(11, 57)), line('DRINK-p2', at(11, 40))],
    ready_at_ms: null,
  };
  const m = mount();
  act(() => m.render(<SendDialog view={{ kind: 'sent', result, cart, updated: null, zone_empty: [] } as never} config={aBranchConfig()} order_type="dine_in" utcOffsetMs={0} title="T1" sheet={false} onDone={() => {}} onNew={() => {}} />));
  const row = document.body.querySelector('.slines .sl')?.textContent ?? '';
  expect(row).toContain('11:57');
  expect(row).not.toContain('Now');
  expect(document.body.querySelector('.ac__who')?.textContent).toMatch(/Food together at.*11:57/);
  m.unmount();
});
