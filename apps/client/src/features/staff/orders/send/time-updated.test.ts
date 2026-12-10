// ⚠️ 02b v1.0.x / 03a v1.2.21 TU-1 (QA19-14): one ready time per item. The cart's Ready by and the sent toast show the
// customer time (land + the takeaway padding, eta-preview `ready_ms`, the stored ready_at_ms); "Time updated" named the
// line's bare land (eta_ms), 3 min earlier ("ready 5:36" next to "Time updated: Chicken Karahi 5:33"). It now names the
// same customer time, so when the engine re-planned between the cart and the send only the latest time is shown.
import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { describe, expect, it } from 'vitest';
import type { EtaPreviewBody, SubmitResult } from '../contracts';
import type { Cart } from '../order-screen/cart';
import { sentToastText, timeUpdated } from './send';

const M = 60_000;
const T = Date.UTC(2026, 11, 10, 11, 16); // 4:16 PM at +5 h
const config: BranchConfig = { ...aBranchConfig(), items: [{ ...aBranchConfig().items[0]!, item_id: 'K', name: 'Chicken Karahi' }] };
const cart = { lines: [{ key: 'L1', line_kind: 'item', item_id: 'K', quantity: 1 }] } as unknown as Cart;
const PAD = 3 * M;
// the cart: Chicken Karahi lands 4:13 + 3 min padding → Ready by 4:16 (shown "5:16" in QA's clock)
const preview: EtaPreviewBody = { as_of_seq: 1, groups: [{ promise_ms: T, keys: ['L1'] }], lines: [{ key: 'L1', eta_ms: T - PAD, ready_ms: T, from_stock: false, zone_served: false }] };

describe('[03a TU-1, QA19-14] the cart, the sent toast and "Time updated" show one time', () => {
  it('a re-plan between the cart and the send: "Time updated" names the toast\'s time (land + padding), never the bare land', () => {
    const ready = T + 20 * M; // the engine placed it 20 min later at accept
    const result: SubmitResult = { order_id: 'O', token: 2, groups: [{ group_id: 'g', promise_ms: ready, order_item_ids: ['L1'] }], lines: [{ order_item_id: 'L1', eta_ms: ready - PAD, from_stock: false, zone_served: false }], ready_at_ms: ready };
    const moved = timeUpdated(config, cart, preview, result);
    expect(moved).toEqual({ name: 'Chicken Karahi', eta_ms: ready });
    expect(sentToastText(result, undefined, 5 * 3_600_000)).toContain('4:36');
  });

  it('no re-plan: the same time → no "Time updated"', () => {
    const result: SubmitResult = { order_id: 'O', token: 2, groups: [{ group_id: 'g', promise_ms: T, order_item_ids: ['L1'] }], lines: [{ order_item_id: 'L1', eta_ms: T - PAD, from_stock: false, zone_served: false }], ready_at_ms: T };
    expect(timeUpdated(config, cart, preview, result)).toBeNull();
  });

  it('a line sent as parts (02b §3.2 step 4a): its latest part', () => {
    const two = { lines: [{ key: 'L1', line_kind: 'item', item_id: 'K', quantity: 2 }] } as unknown as Cart;
    const pv: EtaPreviewBody = { ...preview, lines: [{ key: 'L1', part: 1, eta_ms: T - PAD, ready_ms: T, from_stock: false, zone_served: false }, { key: 'L1', part: 2, eta_ms: T - PAD, ready_ms: T, from_stock: false, zone_served: false }] };
    const result: SubmitResult = {
      order_id: 'O', token: 2, groups: [{ group_id: 'g', promise_ms: T + 20 * M, order_item_ids: ['L1', 'L1-p2'] }],
      lines: [{ order_item_id: 'L1', eta_ms: T - PAD, from_stock: false, zone_served: false }, { order_item_id: 'L1-p2', eta_ms: T + 17 * M, from_stock: false, zone_served: false }],
      ready_at_ms: T + 20 * M,
    };
    expect(timeUpdated(config, two, pv, result)).toEqual({ name: 'Chicken Karahi', eta_ms: T + 20 * M });
  });
});

// ⚠️ 05 v1.0.81 QA21-11: a takeaway Chai (counter station, "ready at once") — the toast said 12:31 while its ticket said
// READY NOW; counter items only → "Ready now", never the stored padded time
describe('[05 v1.0.81 QA21-11] the Send toast of counter items only', () => {
  it('[05 v1.0.81 QA21-11] "4 · Usman · Ready now", no clock time; with a kitchen line the stored time as before', () => {
    const result: SubmitResult = { order_id: 'O', token: 4, groups: [{ group_id: 'g', promise_ms: T + 15 * M, order_item_ids: ['L1'] }], lines: [{ order_item_id: 'L1', eta_ms: T, from_stock: false, zone_served: false }], ready_at_ms: T + 15 * M };
    const now = sentToastText(result, 'Usman', 5 * 3_600_000, true);
    expect(now).toBe('4 · Usman · Ready now');
    expect(now).not.toMatch(/\d:\d\d/);
    expect(sentToastText(result, 'Usman', 5 * 3_600_000)).toContain('4:31');
  });
});
