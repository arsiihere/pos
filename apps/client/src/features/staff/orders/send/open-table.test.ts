import { describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../../../api/hub-admin';
import type { SubmitOrderPayload, SubmitResult } from '../contracts';
import { sendOpenTable, type OpenTableInflight } from './open-table';

// ⚠️ 02b v1.0.42 §3.12, §8 DN-2 (02a v1.1.14 DN-G2; hostile [H-1]): the first Send of a FREE table carries `open_table`,
// is never queued, and stays in flight with fixed ids until the hub answers (no second round on a lost answer).

const payload = (order_id = 'O1'): SubmitOrderPayload => ({ order_id, order_type: 'dine_in', open_table: { table_id: 'G3', party_size: 6 }, lines: [{ order_item_id: 'L1', item_id: 'I_NAAN', quantity: 6 }] });
const result = (seating_id: string): SubmitResult => ({ order_id: 'O1', token: null, groups: [], lines: [], seating_id });

function deps(o: { online?: boolean; answers?: Array<HubResult<SubmitResult>>; seatingOf?: (table_id: string) => Promise<{ seating_id: string | null; holder: string | null }>; ordersOf?: (seating_id: string) => Promise<string[]> } = {}) {
  const answers = [...(o.answers ?? [])];
  const sent: Array<{ payload: SubmitOrderPayload; commandId: string | undefined }> = [];
  const stored: Array<OpenTableInflight | null> = [];
  let n = 0;
  return {
    sent,
    stored,
    d: {
      online: () => o.online ?? true,
      newCommandId: () => `cmd-${(n += 1)}`,
      persist: async (x: OpenTableInflight | null) => void stored.push(x),
      submit: async (p: SubmitOrderPayload, opts: { commandId?: string }) => {
        sent.push({ payload: p, commandId: opts.commandId });
        return answers.shift() ?? { ok: false as const, error: { kind: 'network' as const } };
      },
      seatingOf: o.seatingOf ?? (async () => ({ seating_id: null, holder: null })),
      ordersOf: o.ordersOf ?? (async () => []),
    },
  };
}

describe('[02b DN-2] sendOpenTable', () => {
  it('online: stores the in-flight ids BEFORE the send, sends open_table live (no queue), answers the new seating, clears the ids', async () => {
    const x = deps({ answers: [{ ok: true, data: result('SEAT9') }] });
    const out = await sendOpenTable(x.d, null, () => payload());
    expect(x.stored[0]).toEqual({ command_id: 'cmd-1', payload: payload() });
    expect(x.sent).toEqual([{ payload: payload(), commandId: 'cmd-1' }]);
    expect(out).toEqual({ kind: 'sent', result: result('SEAT9'), seating_id: 'SEAT9' });
    expect(x.stored.at(-1)).toBeNull();
  });

  it('[20 P-12] what the cart said at the first send is kept with the ids and comes back with the answer, also after a resend', async () => {
    const sum = { food_minor: 120_000, place: 'G3' };
    const x = deps({ answers: [{ ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'network' } }, { ok: true, data: result('SEAT9') }] });
    const first = await sendOpenTable(x.d, null, () => payload(), sum);
    const kept = (first as { inflight: OpenTableInflight }).inflight;
    expect(kept.cart_sum).toEqual(sum);
    expect(await sendOpenTable(x.d, kept, () => payload('O2'))).toMatchObject({ kind: 'sent', cart_sum: sum });
  });

  it('offline: nothing sent, the ids are kept ("Needs the hub to seat G3")', async () => {
    const x = deps({ online: false });
    const out = await sendOpenTable(x.d, null, () => payload());
    expect(out).toEqual({ kind: 'needs_hub', inflight: { command_id: 'cmd-1', payload: payload() } });
    expect(x.sent).toEqual([]);
    expect(x.stored).toEqual([{ command_id: 'cmd-1', payload: payload() }]);
  });

  it('a lost answer (network) keeps the ids; the retry resends the SAME command_id and payload, never a new order', async () => {
    const x = deps({ answers: [{ ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'network' } }, { ok: true, data: result('SEAT9') }] });
    const first = await sendOpenTable(x.d, null, () => payload());
    expect(first).toMatchObject({ kind: 'needs_hub', tried: true });
    const kept = (first as { inflight: OpenTableInflight }).inflight;
    const build = vi.fn(() => payload('O2'));
    const again = await sendOpenTable(x.d, kept, build);
    expect(build).not.toHaveBeenCalled();
    expect(x.sent.map((s) => [s.commandId, s.payload.order_id])).toEqual([
      ['cmd-1', 'O1'],
      ['cmd-1', 'O1'],
      ['cmd-1', 'O1'],
    ]);
    expect(again).toMatchObject({ kind: 'sent', seating_id: 'SEAT9' });
  });

  it('TABLE_NOT_FREE but our own order is on the seating (the first answer was lost) → sent with that seating', async () => {
    const x = deps({
      answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_NOT_FREE', details: { table_id: 'G3' } } }],
      seatingOf: async () => ({ seating_id: 'SEAT9', holder: 'Bilal' }),
      ordersOf: async () => ['O1'],
    });
    expect(await sendOpenTable(x.d, null, () => payload())).toEqual({ kind: 'sent', result: undefined, seating_id: 'SEAT9' });
    expect(x.stored.at(-1)).toBeNull();
  });

  it('TABLE_NOT_FREE, someone else sat first → taken, named; a definite 4xx clears the ids (the cart is kept by the screen)', async () => {
    const x = deps({
      answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_NOT_FREE', details: { table_id: 'G3' } } }],
      seatingOf: async () => ({ seating_id: 'SEAT7', holder: 'Owais' }),
      ordersOf: async () => ['OX'],
    });
    expect(await sendOpenTable(x.d, null, () => payload())).toEqual({ kind: 'taken', holder: 'Owais' });
    expect(x.stored.at(-1)).toBeNull();
  });

  it('[02q H-5] a guest\'s order opened it → taken, with the guest and whose table it is', async () => {
    const guest = { holder_id: 'ST1', name: 'Hamza', items: 7 };
    const x = deps({
      answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_NOT_FREE', details: { table_id: 'G3' } } }],
      seatingOf: async () => ({ seating_id: 'SEAT7', holder: 'Bilal', guest }),
      ordersOf: async () => ['OX'],
    });
    expect(await sendOpenTable(x.d, null, () => payload())).toEqual({ kind: 'taken', holder: 'Bilal', guest: { ...guest, seating_id: 'SEAT7' } });
  });

  it('ORDER_ITEM_ID_IN_USE { order_id } of this order → counts as sent', async () => {
    const x = deps({
      answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'ORDER_ITEM_ID_IN_USE', details: { order_id: 'O1' } } }],
      seatingOf: async () => ({ seating_id: 'SEAT9', holder: 'Bilal' }),
    });
    expect(await sendOpenTable(x.d, null, () => payload())).toEqual({ kind: 'sent', result: undefined, seating_id: 'SEAT9' });
  });

  it('other refusals: TABLE_NEEDS_CLEANING / ITEM_SOLD_OUT → refused; BUSINESS_DAY_NOT_OPEN → day_not_open; ids cleared', async () => {
    const err = (code: string) => ({ ok: false as const, error: { kind: 'api' as const, status: 409, code, details: {} } });
    for (const [code, kind] of [
      ['TABLE_NEEDS_CLEANING', 'refused'],
      ['ITEM_SOLD_OUT', 'refused'],
      ['BUSINESS_DAY_NOT_OPEN', 'day_not_open'],
    ] as const) {
      const x = deps({ answers: [err(code)] });
      expect((await sendOpenTable(x.d, null, () => payload())).kind).toBe(kind);
      expect(x.stored.at(-1)).toBeNull();
    }
  });

  // ⚠️ 02b v1.0.47 DN-B51 (QA13-2 MAJOR): no answer → "Not sure it was sent · Checking…" → a re-check by the same id
  it('[02b v1.0.47 DN-B51] no answer: onUnsure, then the hub is asked again by the SAME command_id and payload; its answer ends it (Sent)', async () => {
    const x = deps({ answers: [{ ok: false, error: { kind: 'network' } }, { ok: true, data: result('SEAT9') }] });
    const unsure = vi.fn();
    const out = await sendOpenTable({ ...x.d, onUnsure: unsure }, null, () => payload());
    expect(unsure).toHaveBeenCalledTimes(1);
    expect(x.sent.map((s) => s.commandId)).toEqual(['cmd-1', 'cmd-1']);
    expect(x.sent[1]!.payload).toBe(x.sent[0]!.payload);
    expect(out).toMatchObject({ kind: 'sent', seating_id: 'SEAT9' });
  });

  it('[02b v1.0.47 DN-B51] still no answer after the re-check → needs_hub tried (Not sent · Send again), ids kept; a definite answer is never re-checked', async () => {
    const x = deps({ answers: [] });
    const out = await sendOpenTable({ ...x.d, onUnsure: vi.fn() }, null, () => payload());
    expect(out).toEqual({ kind: 'needs_hub', inflight: { command_id: 'cmd-1', payload: payload() }, tried: true });
    expect(x.stored.at(-1)).toEqual({ command_id: 'cmd-1', payload: payload() });
    const y = deps({ answers: [{ ok: false, error: { kind: 'api', status: 409, code: 'ITEM_SOLD_OUT', details: {} } }] });
    const unsure = vi.fn();
    await sendOpenTable({ ...y.d, onUnsure: unsure }, null, () => payload());
    expect(unsure).not.toHaveBeenCalled();
    expect(y.sent).toHaveLength(1);
  });
});
