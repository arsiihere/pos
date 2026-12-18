import type { KdsStationBody } from '@pos/events';
import type { LineDetail } from '@pos/domain';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { registerPrintSlots } from '../../print/register';
import { catchUp, fakeTransport, line } from '../../print/test-fakes';
import { publishFrame } from '../slots';
import type { KdsRow, KdsView } from '../store';
import { StationView } from './StationView';

// ⚠️ 03b v1.0.34 KQ19-23 (QA19-23): the kitchen screen's "Reprinting 1 ticket" note stayed on Token 5 from 4:54 until the
// line was done at 5:14. The note is the reprint's progress: it clears when that line's ticket prints (the hub's
// `printed_lines` ack of the reprint job, 03c §3.8), never on another line's print.

let m: Mounted;
let stop: () => void = () => undefined;
afterEach(() => {
  m?.unmount();
  stop();
});

const S = 'S-T';
const detail = (id: string): LineDetail => ({ ...line(id, `O-${id}`, S) });
const row = (id: string): KdsRow => ({ order_item_id: id, order_id: `O-${id}`, stage: 'cooking', fired_at: 0, started_at: 0, mark: null, done_undone: false, done_at: null, detail: detail(id) });
function view(rows: KdsRow[]): KdsView {
  const station: KdsStationBody = { station_id: S, day_open: true, sound_volume: 70, has_printer: true, lanes: { lanes_on: 1, lane_count: 1 }, now: [], details: [] };
  return { station, details: new Map(rows.map((r) => [r.order_item_id, r.detail!])), arrived_at: new Map(), rows, plan: null, archived: null };
}
const note = (id: string) => m.container.querySelector(`[data-id="${id}"] .kl__msg`)?.textContent ?? null;

describe('[03b v1.0.34 KQ19-23] the Reprinting note clears when the ticket prints', () => {
  it.each([
    ['printed before (a reprint of a paper ticket)', ['L1', 'L2']],
    ['not printed yet (the printer was off)', ['L2']],
  ])('%s', async (_case, printed) => {
    stop = registerPrintSlots(fakeTransport());
    publishFrame(catchUp({ kds_printed: { order_item_ids: printed } }));
    m = mount();
    m.render(<StationView view={view([row('L1'), row('L2')])} nowMs={10_000} utcOffsetMs={0} up />);
    m.click(m.button('Reprint', m.container.querySelector('[data-id="L1"]')!));
    await flush();
    expect(note('L1')).toBe('Reprinting 1 ticket');
    // another line's ticket prints: the note stays
    act(() => publishFrame({ type: 'printed_lines', station_id: S, order_item_ids: ['L2'] }));
    expect(note('L1')).toBe('Reprinting 1 ticket');
    // its own ticket prints: the note is gone
    act(() => publishFrame({ type: 'printed_lines', station_id: S, order_item_ids: ['L1'] }));
    expect(note('L1')).toBeNull();
  });
});
