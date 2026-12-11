import { afterEach, describe, expect, it } from 'vitest';
import { lineTags, onSlotsChanged, publishFrame } from '../kds/slots';
import { notOnPaper, registerPrintSlots } from './register';
import { catchUp, fakeTransport, line } from './test-fakes';
import { createPrintedSet } from './printed';

let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
});

function changes(): { count: () => number; off: () => void } {
  let n = 0;
  const off = onSlotsChanged(() => {
    n += 1;
  });
  return { count: () => n, off };
}

describe('printed tag (03c-C01)', () => {
  // ⚠️ 03c v1.0.28 PQ16-1 (QA16-26, lead ruling): a printing station's line whose ticket is not out yet: "Prints when started"
  it('[03c v1.0.28 PQ16-1] QA16-26: catch-up printing → a line there with no print state reads "Prints when started" (neutral); Printed / Not printed win; a station that does not print shows nothing', () => {
    stop = registerPrintSlots();
    const seen = changes();
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L1'], not_printed: [{ printer_name: 'Kitchen printer', order_item_ids: ['L2'] }], printing: ['S-T'] } }));
    expect(seen.count()).toBe(1);
    expect(lineTags(line('L1'))).toEqual([{ key: 'printed', label: 'Printed', ack: 0 }]);
    expect(lineTags(line('L2'))).toEqual([{ key: 'not_printed', label: 'Not printed · Kitchen printer' }]);
    expect(lineTags(line('L3'))).toEqual([{ key: 'prints_later', label: 'Prints when started' }]);
    expect(lineTags({ ...line('L4'), station_id: 'S-OTHER' })).toEqual([]);
    // its ticket printed: Printed, live
    publishFrame({ type: 'printed_lines', station_id: 'S-T', order_item_ids: ['L3'] });
    expect(lineTags(line('L3'))).toEqual([{ key: 'printed', label: 'Printed', ack: 1 }]);
    // a catch-up without the list (an older hub): no station prints
    publishFrame(catchUp({ kds_printed: { order_item_ids: [] } }));
    expect(lineTags(line('L5'))).toEqual([]);
    seen.off();
  });

  // ⚠️ 03b v1.0.32 KQ17-1 (QA17-3, lead ruling 9 Dec): a done / handed-over line of a printing station whose ticket is not on
  // paper reads "Not printed" (warning), never "Prints when started"; notOnPaper is the Pass guard's rule
  it('[03b v1.0.32 KQ17-1] QA17-3: a done line at a printing station with no paper reads "Not printed", never "Prints when started"; notOnPaper', () => {
    stop = registerPrintSlots();
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L1'], printing: ['S-T'], printer_only: ['S-T'] } }));
    expect(lineTags({ ...line('L2'), stage: 'done', handed_over: false } as never)).toEqual([{ key: 'not_printed', label: 'Not printed' }]);
    expect(lineTags({ ...line('L3'), stage: 'cooking', handed_over: true } as never)).toEqual([{ key: 'not_printed', label: 'Not printed' }]);
    expect(lineTags({ ...line('L4'), stage: 'cooking', handed_over: false } as never)).toEqual([{ key: 'prints_later', label: 'Prints when started' }]);
    expect(lineTags({ ...line('L1'), stage: 'done', handed_over: false } as never)).toEqual([{ key: 'printed', label: 'Printed', ack: 0 }]);
    expect(notOnPaper(line('L2'))).toBe(true);
    expect(notOnPaper(line('L1'))).toBe(false);
    expect(notOnPaper({ ...line('L2'), station_id: 'S-OTHER' })).toBe(false);
    // a both-mode station (printing, with a screen) keeps today's taps: the chip still warns, the guard never asks
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L1'], printing: ['S-T'] } }));
    expect(lineTags({ ...line('L2'), stage: 'done', handed_over: false } as never)).toEqual([{ key: 'not_printed', label: 'Not printed' }]);
    expect(notOnPaper(line('L2'))).toBe(false);
  });

  it('[03c §3.8] printed tag from catch-up kds_printed + printed_lines frames (subscribeFrames); notifySlots after each change', () => {
    stop = registerPrintSlots();
    const seen = changes();
    expect(lineTags(line('L1'))).toEqual([]);
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L1', 'L2'] } }));
    expect(seen.count()).toBe(1);
    expect(lineTags(line('L1'))).toEqual([{ key: 'printed', label: 'Printed', ack: 0 }]);
    expect(lineTags(line('L2'))).toEqual([{ key: 'printed', label: 'Printed', ack: 0 }]);
    expect(lineTags(line('L3'))).toEqual([]);
    publishFrame({ type: 'printed_lines', station_id: 'S-T', order_item_ids: ['L3'] });
    expect(seen.count()).toBe(2);
    expect(lineTags(line('L3'))).toEqual([{ key: 'printed', label: 'Printed', ack: 1 }]);
    // ⚠️ 03b v1.0.34 KQ19-23 (was: the same ids again change nothing): the same ids again are a reprint's paper — the
    // tag's ack counts it and the rows re-render (the row's "Reprinting" note clears)
    publishFrame({ type: 'printed_lines', station_id: 'S-T', order_item_ids: ['L3'] });
    expect(seen.count()).toBe(3);
    expect(lineTags(line('L3'))).toEqual([{ key: 'printed', label: 'Printed', ack: 2 }]);
    // a catch-up replaces the set (reconnect)
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L2'] } }));
    expect(seen.count()).toBe(4);
    expect(lineTags(line('L1'))).toEqual([]);
    expect(lineTags(line('L2'))).toHaveLength(1);
    // a catch-up without the part (not a printing socket) empties it; other frames are ignored
    publishFrame(catchUp({}));
    expect(lineTags(line('L2'))).toEqual([]);
    publishFrame({ type: 'kds_lines', station_id: 'S-T', lines: [line('L9')] });
    expect(seen.count()).toBe(5);
    seen.off();
  });

  it('[03c §3.8 IR-15] registering again (StrictMode, then with a transport) replaces the slots, never duplicates; unregister removes them', () => {
    registerPrintSlots();
    stop = registerPrintSlots(fakeTransport());
    publishFrame(catchUp({ kds_printed: { order_item_ids: ['L1'] } }));
    expect(lineTags(line('L1'))).toHaveLength(1);
    stop();
    stop = null;
    expect(lineTags(line('L1'))).toEqual([]);
  });
});

// ⚠️ 03c v1.0.22 PQ10-2 (05 v1.0.65 QA10-2, QA10-10): the KDS card / Pass line says "Not printed · <printer>" while its
// ticket waits, and turns to Printed LIVE on the ack's printed_lines (never a stale tag)
describe('[03c v1.0.22 PQ10-2] not printed, live', () => {
  it('catch-up not_printed → not_printed_lines → printed_lines clears it', () => {
    const p = createPrintedSet();
    expect(p.apply({ type: 'catch_up', as_of_seq: 1, state: { kds_printed: { order_item_ids: ['A'], not_printed: [{ printer_name: 'Kitchen printer', order_item_ids: ['B'] }] } } })).toBe(true);
    expect(p.has('A')).toBe(true);
    expect(p.notPrintedOn('B')).toBe('Kitchen printer');
    expect(p.apply({ type: 'not_printed_lines', station_id: 'S1', order_item_ids: ['C'], printer_name: 'Kitchen printer' })).toBe(true);
    expect(p.notPrintedOn('C')).toBe('Kitchen printer');
    expect(p.apply({ type: 'printed_lines', station_id: 'S1', order_item_ids: ['B', 'C'] })).toBe(true);
    expect(p.notPrintedOn('B')).toBeNull();
    expect(p.has('C')).toBe(true);
  });
});

// ⚠️ 03c v1.0.30 PQ18-15 (QA18-15): Token 2's karahi fired with the kitchen printer off ("Not printed · Kitchen printer"),
// the Karahi cook marked it Done on the KDS and its job was cancelled — the Pass kept "Not printed · Kitchen printer".
describe('[03c v1.0.30 PQ18-15] QA18-15: no ticket, done on screen', () => {
  it('not_printed_lines → no_ticket_lines reads "No ticket · done on screen", never "Not printed"; the catch-up no_ticket the same', () => {
    stop = registerPrintSlots();
    publishFrame(catchUp({ kds_printed: { order_item_ids: [], not_printed: [], printing: ['S-T'] } }));
    publishFrame({ type: 'not_printed_lines', station_id: 'S-T', order_item_ids: ['K2'], printer_name: 'Kitchen printer' });
    expect(lineTags(line('K2'))).toEqual([{ key: 'not_printed', label: 'Not printed · Kitchen printer' }]);
    const seen = changes();
    publishFrame({ type: 'no_ticket_lines', station_id: 'S-T', order_item_ids: ['K2'] });
    expect(seen.count()).toBe(1);
    expect(lineTags(line('K2'))).toEqual([{ key: 'no_ticket', label: 'No ticket · done on screen' }]);
    seen.off();
    publishFrame(catchUp({ kds_printed: { order_item_ids: [], not_printed: [{ printer_name: 'Kitchen printer', order_item_ids: ['K3'] }], printing: ['S-T'], no_ticket: ['K3'] } }));
    expect(lineTags(line('K3'))).toEqual([{ key: 'no_ticket', label: 'No ticket · done on screen' }]);
  });
});
