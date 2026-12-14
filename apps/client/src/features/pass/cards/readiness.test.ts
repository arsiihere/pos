import { describe, expect, it } from 'vitest';
import type { PointLine, PointOrder } from '../contracts';
import { createPassStore } from '../store';
import { doneCount, openReady, readiness } from './readiness';

// 03b v1.0.8 §3.4 (Q-46, #74; P2): the Pass computes Ready / HOLD AT PASS itself from the live stages it holds, the
// lines' serve group and serve mode (HK2). Ready = no sync line here is added / cooking; HOLD = a done sync line waits
// for a sibling of its group (a hint, never a block); an immediate line never waits and is never held.

function line(id: string, stage: PointLine['stage'], over: Partial<PointLine> = {}): PointLine {
  return {
    order_item_id: id,
    order_id: 'O1',
    station_id: 'ST-T',
    point_id: 'PT',
    identifier: { kind: 'table', label: 'T4' },
    order_type: 'dine_in',
    item_name: id,
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 60_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    stage,
    handed_over: false,
    ...over,
  };
}
const sync = (g: string) => ({ group_id: g, serve_mode: 'sync' as const });
const order = (lines: PointLine[], over: Partial<PointOrder> = {}): PointOrder => ({
  order_id: 'O1',
  identifier: { kind: 'table', label: 'T4' },
  placed_at: 0,
  lines,
  ready: null,
  ...over,
});

describe('[03b §3.4] Pass readiness', () => {
  it('[03b #74 Q-46] Ready (green) when no sync line here is added / cooking; HOLD AT PASS hint when a done line waits for a sync sibling of its group_id; an immediate line green alone', () => {
    // every sync line done → Ready
    expect(readiness(order([line('A', 'done', sync('G1')), line('B', 'done', sync('G1'))])).state).toBe('ready');
    // a done line of G1 waits for its cooking sibling → HOLD, and only that done line is held
    const hold = readiness(order([line('A', 'done', sync('G1')), line('B', 'cooking', sync('G1')), line('C', 'done', sync('G2'))]));
    expect(hold.state).toBe('hold');
    expect([...hold.held]).toEqual(['A']);
    // a sync line waiting with no done sibling → still cooking (no hint)
    expect(readiness(order([line('A', 'added', sync('G1')), line('B', 'done', sync('G2'))])).state).toBe('cooking');
    // an immediate done line beside a cooking sync group: never held, the card is not Ready
    const imm = readiness(order([line('A', 'done', { group_id: 'G9', serve_mode: 'immediate' }), line('B', 'cooking', sync('G1'))]));
    expect(imm.state).toBe('cooking');
    expect(imm.held.has('A')).toBe(false);
    // ⚠️ 03b v1.0.31 KQ16-1 (QA16-2, owner ruling 9 Dec): Ready only when EVERY open line is done (was v1.0.26 KQ2-2:
    // a cooking immediate line did not block) — the done line is handed over on its own, the card is "1 of 2 ready"
    expect(readiness(order([line('A', 'cooking', { group_id: 'G9', serve_mode: 'immediate' }), line('B', 'done', sync('G1'))])).state).toBe('cooking');
    // nothing done yet (all immediate, cooking) → cooking
    expect(readiness(order([line('A', 'cooking', { group_id: 'G9', serve_mode: 'immediate' })])).state).toBe('cooking');
    // a Ready already sent → sent; every line handed over → none
    expect(readiness(order([line('A', 'done', sync('G1'))], { ready: { at: 1, by: null } })).state).toBe('sent');
    expect(readiness(order([line('A', 'done', { ...sync('G1'), handed_over: true })])).state).toBe('none');
  });

  it('[03b Q-46] ItemsReleased sets its released / expedite lines immediate', () => {
    const store = createPassStore({ now: () => 1 });
    store.apply({
      type: 'catch_up',
      as_of_seq: 1,
      state: { point_view: { point_id: 'PT', stations: [], takeovers: [], orders: [order([line('A', 'done', sync('G1')), line('B', 'cooking', sync('G1'))])] } },
    });
    expect(readiness(store.snapshot().view!.orders[0]!).state).toBe('hold');
    store.apply({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'ItemsReleased', schema_version: 1, payload: { order_id: 'O1', alert_id: null, released: ['A'], expedite: [] } } });
    const r = readiness(store.snapshot().view!.orders[0]!);
    expect(r.held.size).toBe(0);
    expect(r.state).toBe('cooking');
  });

  it('[03b Q-46] without group_id / serve_mode (before HK2) → no HOLD hint, each done line green alone', () => {
    const r = readiness(order([line('A', 'done'), line('C', 'added')]));
    // ⚠️ 03b v1.0.31 KQ16-1 (QA16-2): a done line beside a waiting one is never Ready (v1.0.26 KQ2-2 had it Ready)
    expect(r.state).toBe('cooking');
    expect(readiness(order([line('A', 'done'), line('B', 'cooking')])).state).toBe('cooking');
    expect(readiness(order([line('A', 'done'), line('B', 'done')])).state).toBe('ready');
    expect(r.held.size).toBe(0);
    expect(readiness(order([line('B', 'cooking')])).state).toBe('cooking');
  });

  it('[03b v1.0.30 KQ15-2] QA15-3: a Ready holding only the counter Chai while 4 Naan wait is a PART ready — never "sent" (no Ready pill); a Ready holding every open line is', () => {
    const chai = line('CHAI', 'done', { group_id: 'G2', serve_mode: 'immediate' });
    const naan = line('NAAN', 'added', sync('G1'));
    const token = (ready: PointOrder['ready'], lines = [chai, naan]) => order(lines, { identifier: { kind: 'token', token: 1, date: null }, ready });
    expect(readiness(token({ at: 1, by: 'S_K', lines: ['CHAI'] })).state).toBe('cooking');
    expect(openReady(token({ at: 1, by: 'S_K', lines: ['CHAI'] }))).toEqual({ n: 1, all: 2 });
    // a pickup token too
    expect(readiness({ ...token({ at: 1, by: 'S_K', lines: ['CHAI'] }), pickup_at_ms: 5, pickup_readiness: { all_engine_lines_done: false, station_less_hold_until: null } }).state).toBe('cooking');
    // the Naan done later and in the Ready → sent
    const done = { ...naan, stage: 'done' as const };
    expect(readiness(token({ at: 1, by: 'S_K', lines: ['CHAI', 'NAAN'] }, [chai, done])).state).toBe('sent');
    expect(openReady(token({ at: 1, by: 'S_K', lines: ['CHAI', 'NAAN'] }, [chai, done]))).toBe('whole');
    // the Chai handed over: what is left is all in the Ready → sent; an older hub (no lines) → the whole order
    expect(readiness(token({ at: 1, by: 'S_K', lines: ['NAAN'] }, [{ ...chai, handed_over: true }, done])).state).toBe('sent');
    expect(readiness(token({ at: 1, by: null }, [chai, naan])).state).toBe('sent');
  });

  // ⚠️ 03b v1.0.42 KQ24-15 (QA24-15): T3's round 1 band read "0 of 2 ready · 11:56 PM · Kashif" — the Ready's 7 dishes
  // were handed over, the 2 Naans (not in it) were not done. A Ready shows only for dishes it holds still at the Pass.
  it('[03b v1.0.42 KQ24-15] QA24-15: every dish of the Ready handed over, 2 Naans not done → no open Ready, the card cooks; a Naan done since → still none', () => {
    const served = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7'].map((id) => line(id, 'done', { handed_over: true }));
    const naans = [line('N1', 'cooking'), line('N2', 'added')];
    const t3 = (lines: PointLine[]) => order(lines, { ready: { at: 1, by: 'S_K', lines: served.map((l) => l.order_item_id) } });
    expect(openReady(t3([...served, ...naans]))).toBeNull();
    expect(readiness(t3([...served, ...naans])).state).toBe('cooking');
    const oneDone = [{ ...naans[0]!, stage: 'done' as const }, naans[1]!];
    expect(openReady(t3([...served, ...oneDone]))).toBeNull();
    expect(readiness(t3([...served, ...oneDone])).state).toBe('cooking');
    // no Ready at all → none; a part with a dish of it still here → n ≥ 1
    expect(openReady(order(naans))).toBeNull();
    const part = openReady(order([line('K1', 'done'), ...naans], { ready: { at: 1, by: 'S_K', lines: ['K1'] } }));
    expect(part).toEqual({ n: 1, all: 3 });
  });

  it('[03b v1.0.31 KQ16-1] QA16-2: T1 Karahi done + Naan waiting (one serve group) → HOLD, "1 of 2 ready", never Ready; both done → Ready', () => {
    const karahi = line('KARAHI', 'done', sync('G1'));
    const naan = line('NAAN', 'added', sync('G1'));
    const r = readiness(order([karahi, naan]));
    expect(r.state).not.toBe('ready');
    expect(doneCount(order([karahi, naan]))).toEqual({ n: 1, all: 2 });
    expect(readiness(order([karahi, { ...naan, stage: 'done' }])).state).toBe('ready');
    expect(doneCount(order([karahi, { ...naan, stage: 'done' }]))).toEqual({ n: 2, all: 2 });
    // a handed-over line leaves the count
    expect(doneCount(order([{ ...karahi, handed_over: true }, naan]))).toEqual({ n: 0, all: 1 });
  });
});
