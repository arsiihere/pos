import { describe, expect, it } from 'vitest';
import { sentTimes } from './sent-times';

// ⚠️ 02b v1.0.67 DN-B93 (QA27 #46): the header is computed from the very times the lines show
const L = (order_item_id: string, eta_ms: number | null, zone_served = false) => ({ order_item_id, eta_ms, zone_served });
const none = () => false;

describe('[02b v1.0.67 DN-B93] sentTimes', () => {
  it('one served-together group: every line its promise, "Food together at" that time', () => {
    const s = sentTimes([{ order_item_ids: ['A', 'B'], promise_ms: 900 }], [L('A', 700), L('B', 900)], none);
    expect([s.at(L('A', 700)), s.at(L('B', 900))]).toEqual([900, 900]);
    expect(s.header).toEqual({ key: 'send.food_together_at', time: 900 });
  });
  it('two food groups at different times: "Last food at" the latest; a line in no group keeps its own time', () => {
    const s = sentTimes([{ order_item_ids: ['A'], promise_ms: 800 }, { order_item_ids: ['B'], promise_ms: 900 }], [L('A', 800), L('B', 900), L('C', 950)], none);
    expect(s.at(L('C', 950))).toBe(950);
    expect(s.header).toEqual({ key: 'send.last_food_at', time: 950 });
  });
  it('a zone-served line reads Now and is not in the header; counter-only groups sit apart and never set the food header', () => {
    const counter = (id: string) => id === 'R';
    const s = sentTimes([{ order_item_ids: ['A'], promise_ms: 900 }, { order_item_ids: ['R'], promise_ms: 600 }], [L('A', 900), L('R', 600), L('Z', 500, true)], counter);
    expect(s.at(L('Z', 500, true))).toBeNull();
    expect(s.atCounter('R')).toBe(true);
    expect(s.header).toEqual({ key: 'send.food_together_at', time: 900 });
    expect(s.readyBy).toBe(900);
  });
  it('a counter-only send: the counter lines set the header; nothing timed → no header', () => {
    const counter = () => true;
    expect(sentTimes([{ order_item_ids: ['R'], promise_ms: 600 }], [L('R', 600)], counter).header).toEqual({ key: 'send.food_together_at', time: 600 });
    expect(sentTimes([], [L('Z', null)], none).header).toBeNull();
  });
  // QA P4-18: "Food together at 11:42", the deal "Now", its food due 11:57
  it('[02b v1.0.74 LF-10] a deal shows its latest part, the header with it; "Now" when no part has a time', () => {
    const deal = L('D', null);
    const parts = (id: string) => (id === 'D' ? [L('D1', 690), L('D2', 420)] : []);
    const s = sentTimes([{ order_item_ids: ['D1'], promise_ms: 700 }, { order_item_ids: ['D2', 'S'], promise_ms: 430 }], [deal, L('S', 430)], none, parts);
    expect(s.at(deal)).toBe(700);
    expect(s.header).toEqual({ key: 'send.last_food_at', time: 700 });
    const served = sentTimes([], [deal], none, () => [L('D1', 690, true)]);
    expect([served.at(deal), served.header]).toEqual([null, null]);
  });
});
