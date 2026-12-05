import { describe, expect, it } from 'vitest';
import type { QueueEntry } from '../contracts';
import { createMemoryDraftStore, type MemoryDraftBacking } from '../drafts/memory-drafts';
import { linesOfRefused, onOpenSeating, putBackDependsRefused } from './depends-refused';

// ⚠️ 02b v1.0.44 DN-B34 (§3.12; review H-1): a dependent held round that left the queue unsent (its karahi round gone
// with no accept) comes back into the seating's device draft, in the After-karahi group, "not sent · the karahi round
// was not sent" (client reason `depends_refused`) — never the queue log; the next Send re-chains it (DN-B8).

const naanRound = {
  order_id: 'O2',
  order_type: 'dine_in',
  table_id: 'T5',
  seating_id: 'S1',
  bill_order_id: 'O1',
  hold: true,
  lines: [{ order_item_id: 'L-naan', item_id: 'naan', quantity: 4, kitchen_note: 'crisp' }],
};
const entry: QueueEntry = { entry_id: 'E2', command_type: 'SubmitOrder', payload: naanRound, queued_at: 1, staff_id: 'ali', device_id: 'dev-1', table_id: 'T5', seating_id: 'S1', label: 'Held · T5', state: 'queued', depends_on: 'E1' };
const NOT_SENT = { code: 'depends_refused', bill_order_id: 'O1' };

describe('[02b v1.0.44 DN-B34] depends_refused → the seating’s device draft', () => {
  it('the round’s lines, After karahi, marked not sent · depends_refused (the bill it was for kept)', () => {
    expect(linesOfRefused(naanRound as never)).toEqual([{ key: 'L-naan', item_id: 'naan', quantity: 4, options: [], kitchen_note: 'crisp', after_karahi: true, not_sent: NOT_SENT }]);
  });

  it('appended to the seating’s open draft (its lines kept); a second call adds nothing', async () => {
    const backing: MemoryDraftBacking = new Map();
    const drafts = createMemoryDraftStore(backing);
    await drafts.put({ draft_id: 'D1', device_id: 'dev-1', staff_id: 'ali', order_type: 'dine_in', table_id: 'T5', seating_id: 'S1', cart: { lines: [{ key: 'K1', item_id: 'raita', quantity: 1, options: [] }] }, updated_at: 5, held: false });
    await drafts.put({ draft_id: 'D9', device_id: 'dev-1', staff_id: 'ali', order_type: 'dine_in', seating_id: 'S1', cart: { lines: [] }, updated_at: 6, held: true });
    await putBackDependsRefused({ drafts, entry, nowMs: 100 });
    await putBackDependsRefused({ drafts, entry, nowMs: 101 });
    const d1 = backing.get('D1')!;
    expect((d1.cart as { lines: Array<{ key: string }> }).lines.map((l) => l.key)).toEqual(['K1', 'L-naan']);
    expect((d1.cart as { lines: Array<{ not_sent?: unknown }> }).lines[1]!.not_sent).toEqual(NOT_SENT);
    expect(d1.held).toBe(false);
    expect(backing.get('D9')!.cart).toEqual({ lines: [] });
  });

  it('no open draft → a new one for the seating (device draft, not held), keyed to the entry’s person', async () => {
    const backing: MemoryDraftBacking = new Map();
    await putBackDependsRefused({ drafts: createMemoryDraftStore(backing), entry, nowMs: 100, newId: () => 'NEW' });
    expect(backing.get('NEW')).toMatchObject({ device_id: 'dev-1', staff_id: 'ali', order_type: 'dine_in', table_id: 'T5', seating_id: 'S1', held: false, updated_at: 100, cart: { lines: [{ key: 'L-naan', after_karahi: true, not_sent: NOT_SENT }] } });
  });

  it('the seating’s order screen is open → its cart takes the lines (the screen saves them), the store is not written', async () => {
    const backing: MemoryDraftBacking = new Map();
    const took: string[][] = [];
    const off = onOpenSeating('S1', (lines) => took.push(lines.map((l) => l.key)));
    await putBackDependsRefused({ drafts: createMemoryDraftStore(backing), entry, nowMs: 100 });
    off();
    expect(took).toEqual([['L-naan']]);
    expect(backing.size).toBe(0);
    await putBackDependsRefused({ drafts: createMemoryDraftStore(backing), entry, nowMs: 100 });
    expect(backing.size).toBe(1);
  });
});
