import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../../customers/fixtures';
import { FX } from '../fixtures';
import { engineOf, finish, fresh, linesOf, ok, row, seating, serve, start, startChange, stopChange, TYPES, type ChangeHub, type Type } from './rig';

// 21 R-3: any type to any type, with nothing started, something started, everything served. The preview and the bill after
// the command say the same; a dish keeps its id, its stage and its place.
let h: ChangeHub;
beforeEach(async () => {
  h = await startChange();
});
afterEach(() => stopChange(h));

const KARAHI = 120_000;
const NAAN = 3_000;
const price = (type: Type, minor: number) => (type === 'delivery' ? Math.round(minor * 1.1) : minor);
const billed = (type: Type, food: number) => food + (type === 'dine_in' ? Math.round((food * 0.05) / 100) * 100 /* the charge is in whole rupees (05) */ : type === 'delivery' ? 15_000 : 0);
const pairs = TYPES.flatMap((from) => TYPES.map((to) => [from, to] as const));

describe.each(pairs)('%s → %s', (from, to) => {
  it.each(['nothing started', 'the karahi cooks', 'all served'] as const)('%s', async (state) => {
    const K = ulid();
    const N = ulid();
    const o = await h.order(from, [
      { order_item_id: K, item_id: FX.piece, quantity: 1 },
      { order_item_id: N, item_id: FX.naan, quantity: 1 },
    ]);
    if (state !== 'nothing started') start(h, o.order_id, state === 'all served' ? [K, N] : [K]);
    if (state === 'all served') {
      finish(h, o.order_id, [K, N]);
      await serve(h, o.order_id, [K, N]);
    }
    const before = h.total(o.order_id);
    expect(before).toBe(billed(from, price(from, KARAHI + NAAN)));
    const body = { from: o.group, lines: 'all', to: fresh(to) };

    const refused = state === 'all served' && (to === 'delivery' || (from === 'dine_in' && to !== 'dine_in'));
    if (refused) {
      const p = await h.preview(body);
      expect(p.error).toMatchObject({ code: 'ORDER_CHANGE_INVALID', details: { reason: 'served_at_table' } });
      expect((await h.call(h.desk, 'ChangeOrder', { ...body, seen: 'x' })).error?.code).toBe('ORDER_CHANGE_INVALID');
      expect(h.total(o.order_id)).toBe(before);
      return;
    }

    const r = ok(await h.change(body));
    const to_id = r.result!['order_id'] as string;
    const at = (minor: number, started: boolean) => price(started || from === to ? from : to, minor);
    const karahi = at(KARAHI, state !== 'nothing started');
    const naan = at(NAAN, state === 'all served');
    const total = billed(to, karahi + naan);
    const { shown } = r;
    expect(shown).toMatchObject({
      needs_ok: null,
      blockers: [],
      source: { old_total: before, new_total: 0 },
      target: { old_total: null, new_total: total },
      lines: [
        { order_item_id: K, started: state !== 'nothing started', old_minor: price(from, KARAHI), new_minor: karahi },
        { order_item_id: N, started: state === 'all served', old_minor: price(from, NAAN), new_minor: naan },
      ],
    });
    expect(h.total(to_id)).toBe(total); // what was shown is what the bill says
    expect(linesOf(h, to_id).slice(0, 2).map((l) => l.order_item_id)).toEqual([K, N]);
    const stage = { 'nothing started': ['added', 'added'], 'the karahi cooks': ['cooking', 'added'], 'all served': ['served', 'served'] }[state];
    expect([K, N].map((id) => engineOf(h).lines[id]!.stage)).toEqual(stage);
    expect([K, N].map((id) => engineOf(h).lines[id]!.order_id)).toEqual([to_id, to_id]);

    expect(h.hub.logs()).not.toContain('engine diagnostic');

    expect(row(h, o.order_id)).toMatchObject({ moved_to_order_id: to_id });
    expect(row(h, o.order_id)['cancelled_at']).not.toBeNull();
    expect(row(h, to_id)).toMatchObject({ order_type: to, moved_from_order_id: o.order_id, held: 0, placed_by: 'S_CH_DESK' });
    if (from === 'dine_in') expect(seating(h, o.seating_id!)['state']).toBe(state === 'all served' ? 'NEEDS_CLEANING' : 'SEATED'); // the guests wait there, without an order;
  });
});
