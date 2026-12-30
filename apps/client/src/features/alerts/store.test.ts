import { AlertInboxRow, WsServerMessage } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { createAlertStore, REMINDER_MS, URGENT_REPEAT_MS } from './store';
import { BASE_GAIN, STEP_UP_GAIN } from './sounds';
import { fakeTimers, recordingSink, view } from './test-fakes';
import { isRequest } from './ui';

function setup(o: { alwaysOn?: boolean } = {}) {
  const timers = fakeTimers();
  const sink = recordingSink(timers);
  const store = createAlertStore({ sink, timers, alwaysOn: o.alwaysOn ?? false });
  return { timers, sink, store };
}

const requestResult = (outcome: 'approved' | 'rejected' | 'withdrawn' | 'obsolete' | 'overridden') =>
  view({
    alert_id: `R-${outcome}`,
    kind: 'request_result',
    family: 'info',
    set: 'recipient',
    outcome,
    lock: { kind_label_key: 'alert.request_result.lock', table_code: '12', point_code: null, requester_name: 'Hamza' },
  });

describe('[01d §8.3] sounds per family', () => {
  it('[01d §8.3] urgent: two-tone at once, then every 10 s until alert_seen, then one reminder per 2 min', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    expect(sink.played).toEqual([{ sound: 'urgent', gain: BASE_GAIN, at: 0 }]);
    timers.advance(URGENT_REPEAT_MS * 3);
    expect(sink.played.map((p) => p.at)).toEqual([0, 10_000, 20_000, 30_000]);

    timers.advance(5_000); // 35 s
    store.onSeen('A1');
    timers.advance(URGENT_REPEAT_MS * 3);
    expect(sink.played).toHaveLength(4); // no more 10 s repeats
    timers.advance(REMINDER_MS - URGENT_REPEAT_MS * 3);
    expect(sink.played.map((p) => p.at)).toEqual([0, 10_000, 20_000, 30_000, 155_000]);
    timers.advance(REMINDER_MS);
    expect(sink.played.at(-1)).toEqual({ sound: 'urgent', gain: BASE_GAIN, at: 275_000 });
  });

  it('[01d §8.3] urgent: alert_closed stops every repeat and drops the banner', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onClosed({ type: 'alert_closed', alert_id: 'A1', reason: 'answered', decision: 'approve', by_name: 'Sana' });
    timers.advance(REMINDER_MS * 3);
    expect(sink.played).toHaveLength(1);
    expect(timers.pending()).toBe(0);
    const s = store.snapshot();
    expect(s.banners).toEqual([]);
    expect(s.rows[0]).toMatchObject({ state: 'closed', close_reason: 'answered', decision: 'approve', by_name: 'Sana' });
  });

  it('[05 v1.0.62 QA9-8 (R9-8); 01d v1.3.24] a reload / hub restart: the inbox row keeps the answer and who closed it ("Rejected by Imran", never "Closed")', () => {
    const { store } = setup();
    store.onInbox([{ ...view({ alert_id: 'B01', kind: 'petty_cash' }), seen_by_me: true, moved_to_name: null, for_staff_name: null, state: 'closed', close_reason: 'answered', decision: 'reject', closed_by_name: 'Imran' }]);
    expect(store.snapshot().rows[0]).toMatchObject({ state: 'closed', close_reason: 'answered', decision: 'reject', by_name: 'Imran' });
  });

  it('[01d v1.3.48 IB-1] an inbox page read before the close and arriving after it never opens a closed request again', () => {
    const { store } = setup();
    store.onAlert(view({ alert_id: 'A1', kind: 'petty_cash' }));
    store.onClosed({ type: 'alert_closed', alert_id: 'A1', reason: 'answered', decision: 'reject', by_name: 'Sana' });
    store.onInbox([{ ...view({ alert_id: 'A1', kind: 'petty_cash' }), seen_by_me: true, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null }]);
    expect(store.snapshot().rows[0]).toMatchObject({ state: 'closed', close_reason: 'answered', decision: 'reject', by_name: 'Sana', seen_by_me: true });
    expect(store.snapshot().unseen).toBe(0);
  });

  it('[01d §8.3] not seen by the escalation step → the 2-min reminder with one volume step-up', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    timers.advance(45_000);
    store.onAlert(view({ alert_id: 'A1', step: 1 })); // reminder step: one more sound, the 10 s repeat goes on
    timers.advance(75_000); // 120 s
    const before = sink.played.length;
    store.onAlert(view({ alert_id: 'A1', step: 2, escalation: true }));
    expect(sink.played.at(-1)).toEqual({ sound: 'urgent', gain: STEP_UP_GAIN, at: 120_000 });
    timers.advance(URGENT_REPEAT_MS * 6);
    expect(sink.played).toHaveLength(before + 1); // no 10 s repeat after the escalation step
    timers.advance(REMINDER_MS - URGENT_REPEAT_MS * 6);
    expect(sink.played.at(-1)).toEqual({ sound: 'urgent', gain: STEP_UP_GAIN, at: 240_000 });
    expect([BASE_GAIN, STEP_UP_GAIN]).toEqual([0.6, 0.8]); // CHANGES §4: 0.6 → 0.8
  });

  it('[01d §8.3] action: one double ding, no repeat; info: one chime, no repeat', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'B1', kind: 'ready_to_serve', family: 'action', set: 'recipient' }));
    store.onAlert(view({ alert_id: 'C1', kind: 'test_alert', family: 'info', set: 'recipient' }));
    timers.advance(REMINDER_MS * 5);
    expect(sink.played.map((p) => p.sound)).toEqual(['action', 'info']);
    // a later step of the action alert is one more ding (re-sent only by the next step)
    store.onAlert(view({ alert_id: 'B1', kind: 'ready_to_serve', family: 'action', set: 'recipient', step: 1 }));
    expect(sink.played.map((p) => p.sound)).toEqual(['action', 'info', 'action']);
  });

  it('[01d §8.3] a request_result plays rising when approved, falling when rejected (AD-82)', () => {
    const { sink, store } = setup();
    for (const o of ['approved', 'rejected', 'withdrawn', 'obsolete', 'overridden'] as const) store.onAlert(requestResult(o));
    expect(sink.played.map((p) => p.sound)).toEqual(['rising', 'falling', 'info', 'info']); // withdrawn: none
  });

  it('[01d §8.3] the same (alert_id, step) twice sounds once', () => {
    const { sink, store } = setup();
    store.onAlert(view({ alert_id: 'C1', kind: 'test_alert', family: 'info' }));
    store.onAlert(view({ alert_id: 'C1', kind: 'test_alert', family: 'info' }));
    expect(sink.played).toHaveLength(1);
  });

  it('[01d §8.3] always-on screens: one sound per step, then the badge only', () => {
    const { timers, sink, store } = setup({ alwaysOn: true });
    store.onAlert(view({ alert_id: 'A1' }));
    timers.advance(REMINDER_MS * 3);
    expect(sink.played).toHaveLength(1);
    store.onAlert(view({ alert_id: 'A1', step: 1 }));
    store.onAlert(view({ alert_id: 'A1', step: 2, escalation: true }));
    timers.advance(REMINDER_MS * 3);
    expect(sink.played.map((p) => p.at)).toEqual([0, 360_000, 360_000]);
    expect(timers.pending()).toBe(0); // the banners hid themselves; no repeat is waiting
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().unseen).toBe(1);
  });

  it('[01d §8.3] urgent seen on another device (alert_seen) hides the banner at once', () => {
    const { store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);
    store.onSeen('A1');
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().unseen).toBe(0);
  });

  it('[01d §8.3] action and info banners hide by themselves; urgent stays until opened', () => {
    const { timers, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onAlert(view({ alert_id: 'B1', kind: 'ready_to_serve', family: 'action', set: 'recipient' }));
    store.onAlert(view({ alert_id: 'C1', kind: 'test_alert', family: 'info', set: 'recipient' }));
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['C1', 'B1', 'A1']); // newest on top
    timers.advance(4_000);
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['B1', 'A1']);
    timers.advance(2_000);
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);
    timers.advance(REMINDER_MS);
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);
    store.open('A1');
    expect(store.snapshot().banners).toEqual([]);
  });
});

describe('[01d §8.1] silent kind', () => {
  it('[01d §8.1] approval_receipt (silent) → no sound, no banner, badge only, never re-notified', () => {
    const { timers, sink, store } = setup();
    const receipt = view({ alert_id: 'S1', kind: 'approval_receipt', family: 'info', set: 'recipient', silent: true });
    store.onAlert(receipt);
    expect(sink.played).toEqual([]);
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().unseen).toBe(1);
    expect(store.snapshot().rows.map((r) => r.alert_id)).toEqual(['S1']);

    // reconnect: a fresh store (nothing shown) still never re-notifies a silent row
    const again = setup();
    again.store.onCatchUp([{ ...receipt, seen_by_me: false, from_business_day: null }]);
    timers.advance(REMINDER_MS);
    again.timers.advance(REMINDER_MS);
    expect(again.sink.played).toEqual([]);
    expect(again.store.snapshot().banners).toEqual([]);
    expect(again.store.snapshot().unseen).toBe(1);
  });
});

describe('[01d #59 client] re-notify after a reconnect (m6)', () => {
  it('[01d #59 client] a lost alert frame, then a reconnect row not in the shown set and not seen_by_me → re-notified once', () => {
    const { timers, sink, store } = setup();
    // the frame for A1 step 0 was lost (hub crash between commit and send)
    store.onCatchUp([{ ...view({ alert_id: 'A1' }), seen_by_me: false, from_business_day: null }]);
    expect(sink.played).toEqual([{ sound: 'urgent', gain: BASE_GAIN, at: 0 }]);
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);
    // a second reconnect with the same (alert_id, step) does not notify again
    store.onCatchUp([{ ...view({ alert_id: 'A1' }), seen_by_me: false, from_business_day: null }]);
    // and the live frame arriving late is the same step: no second sound
    store.onAlert(view({ alert_id: 'A1' }));
    expect(sink.played).toHaveLength(1);
    // the urgent 10 s repeat then resumes
    timers.advance(URGENT_REPEAT_MS);
    expect(sink.played).toHaveLength(2);
  });

  it('[01d #59 client] alerts_open rows (no escalation / set / seen_by_me) re-notify the same way; action once', () => {
    const { timers, sink, store } = setup();
    store.onCatchUp([
      { alert_id: 'B1', kind: 'ready_to_serve', family: 'action', step: 0, lock: { kind_label_key: 'alert.ready_to_serve.lock' }, raised_at: 0 },
    ]);
    timers.advance(REMINDER_MS);
    expect(sink.played.map((p) => p.sound)).toEqual(['action']);
  });

  it('[01d #59 client] a row already shown, or seen_by_me, or info is listed without a sound', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onCatchUp([
      { ...view({ alert_id: 'A1' }), seen_by_me: false, from_business_day: null },
      { ...view({ alert_id: 'A2' }), seen_by_me: true, from_business_day: null },
      { ...view({ alert_id: 'C1', kind: 'test_alert', family: 'info', set: 'recipient' }), seen_by_me: false, from_business_day: null },
    ]);
    expect(sink.played).toHaveLength(1);
    expect(store.snapshot().rows.map((r) => r.alert_id).sort()).toEqual(['A1', 'A2', 'C1']);
    // A2 was seen elsewhere: the same state as alert_seen, so its 2-min reminder runs (§8.3)
    timers.advance(REMINDER_MS);
    // at 2 min: A1's 10 s repeat (never seen) and A2's first reminder
    expect(sink.played.filter((p) => p.at === REMINDER_MS).map((p) => p.sound)).toEqual(['urgent', 'urgent']);
  });

  it('[01d #59 client] a new step of a shown alert in the catch-up is re-notified once', () => {
    const { sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onCatchUp([{ ...view({ alert_id: 'A1', step: 1 }), seen_by_me: false, from_business_day: null }]);
    expect(sink.played).toHaveLength(2);
  });

  it('[01d #59 client] an open alert missing from the catch-up was closed while away: no more sound', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onCatchUp([]);
    timers.advance(REMINDER_MS * 2);
    expect(sink.played).toHaveLength(1);
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().rows[0]).toMatchObject({ state: 'closed' });
  });

  it('[01d #59 client] a catch-up row with no card replaces the card the client held: the latest server view wins (AD-163)', () => {
    const { store } = setup();
    const card = { kind_label_key: 'alert.void_approval.card', table_code: '12', requester_name: 'Hamza', details: { amount: 220_000 } };
    store.onAlert(view({ alert_id: 'A1', card, answers: ['approve', 'reject'], needs_pin: 'always' }));
    store.onCatchUp([{ alert_id: 'A1', kind: 'void_approval', family: 'urgent', step: 0, lock: { kind_label_key: 'alert.void_approval.lock' }, raised_at: 0 }]);
    const row = store.snapshot().rows[0]!;
    expect(row.card).toBeUndefined();
    expect(row.answers).toBeUndefined();
    expect(row.needs_pin).toBeUndefined();
    // a card is shown again only when the server sends one again
    store.onCatchUp([{ ...view({ alert_id: 'A1', card }), seen_by_me: false, from_business_day: null }]);
    expect(store.snapshot().rows[0]?.card).toEqual(card);
  });
});

describe('[01d #61 client] earlier business day (BF-4)', () => {
  it('[01d #61 client] a row with from_business_day → listed, no sound, no banner, no repeat', () => {
    const { timers, sink, store } = setup();
    store.onCatchUp([{ ...view({ alert_id: 'Y1' }), seen_by_me: false, from_business_day: '2026-11-01' }]);
    timers.advance(REMINDER_MS * 3);
    expect(sink.played).toEqual([]);
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().rows[0]).toMatchObject({ alert_id: 'Y1', from_business_day: '2026-11-01', state: 'open' });
    expect(store.snapshot().unseen).toBe(1);
  });
});

describe('[01d §8.1] inbox rows', () => {
  it('[01d §8.1] the inbox query adds rows without any sound and keeps closed rows closed', () => {
    const { timers, sink, store } = setup();
    store.onInbox([
      { ...view({ alert_id: 'A1' }), seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null },
      { ...view({ alert_id: 'A2' }), seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'closed', close_reason: 'answered' },
    ]);
    timers.advance(REMINDER_MS);
    expect(sink.played).toEqual([]);
    expect(store.snapshot().unseen).toBe(1); // closed rows do not count
  });

  it('[01d §8.1] open() marks a row seen locally and moves an urgent alert to the 2-min reminder', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.open('A1');
    timers.advance(URGENT_REPEAT_MS * 5);
    expect(sink.played).toHaveLength(1);
    expect(store.snapshot().unseen).toBe(0);
  });

  it('[01d §8.1] subscribers hear every change; dispose clears every timer', () => {
    const { timers, store } = setup();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.onAlert(view({ alert_id: 'A1' }));
    expect(calls).toBe(1);
    const first = store.snapshot();
    expect(store.snapshot()).toBe(first); // stable between changes (useSyncExternalStore)
    off();
    store.onSeen('A1');
    expect(calls).toBe(1);
    store.dispose();
    expect(timers.pending()).toBe(0);
  });
});

describe('[01d review fix round 1] store', () => {
  const inboxRow = (over: Parameters<typeof view>[0]) => ({
    ...view(over),
    seen_by_me: false,
    moved_to_name: null,
    for_staff_name: null,
    state: 'open' as const,
    close_reason: null,
  });

  it('[01d §8.1] a lock-only approval_receipt frame (no silent field, alert mode) is still silent', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'S1', kind: 'approval_receipt', family: 'info', set: 'recipient' }));
    const lock = view({ alert_id: 'x' }).lock;
    // alerts_open rows (fewer fields): the complete open set, so S1 is listed again
    store.onCatchUp([
      { alert_id: 'S1', kind: 'approval_receipt', family: 'info', step: 0, lock, raised_at: 0 },
      { alert_id: 'S2', kind: 'approval_receipt', family: 'info', step: 0, lock, raised_at: 1 },
    ]);
    timers.advance(REMINDER_MS);
    expect(sink.played).toEqual([]);
    expect(store.snapshot().banners).toEqual([]);
    expect(store.snapshot().unseen).toBe(2);
  });

  it('[01d §3.12; AD-163] an inbox lock row replaces a held card (latest server view wins)', () => {
    const { store } = setup();
    const card = { kind_label_key: 'alert.void_approval.card', table_code: '12', requester_name: 'Hamza', details: { amount: 220_000 } };
    store.onAlert(view({ alert_id: 'A1', card, needs_pin: 'always' }));
    store.onInbox([inboxRow({ alert_id: 'A1' })]);
    expect(store.snapshot().rows[0]?.card).toBeUndefined();
    expect(store.snapshot().rows[0]?.needs_pin).toBeUndefined();
  });

  it('[01d §8.1 m6] listing a row from the inbox is not showing it: a later catch-up still re-notifies it once', () => {
    const { sink, store } = setup();
    store.onInbox([inboxRow({ alert_id: 'A1' })]);
    expect(sink.played).toEqual([]);
    store.onCatchUp([{ ...view({ alert_id: 'A1' }), seen_by_me: false, from_business_day: null }]);
    expect(sink.played.map((p) => p.sound)).toEqual(['urgent']);
  });

  it('[01d §8.3] the escalation step-up applies only when the alert is not yet seen by me', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onSeen('A1');
    store.onAlert(view({ alert_id: 'A1', step: 2, escalation: true }));
    timers.advance(REMINDER_MS);
    expect(sink.played.map((p) => p.gain)).toEqual([BASE_GAIN, BASE_GAIN, BASE_GAIN]);
  });

  it('[01d #61 client] an open earlier-day row missing from the catch-up is closed too', () => {
    const { store } = setup();
    store.onCatchUp([{ ...view({ alert_id: 'Y1' }), seen_by_me: false, from_business_day: '2026-11-01' }]);
    store.onCatchUp([]);
    expect(store.snapshot().rows[0]).toMatchObject({ alert_id: 'Y1', state: 'closed' });
  });

  it('[01d §8.1] reset() clears rows, banners and timers but keeps the shown set (no replayed sound)', () => {
    const { timers, sink, store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.reset();
    expect(store.snapshot()).toMatchObject({ rows: [], banners: [], unseen: 0 });
    timers.advance(REMINDER_MS);
    expect(sink.played).toHaveLength(1);
    store.onCatchUp([{ ...view({ alert_id: 'A1' }), seen_by_me: false, from_business_day: null }]);
    expect(sink.played).toHaveLength(1);
    expect(store.snapshot().rows[0]).toMatchObject({ alert_id: 'A1', seen_by_me: false });
  });
});

describe('[01d v1.3 §3.13.1] the row keeps `target` (M2)', () => {
  const lineTarget = { type: 'order_line', order_id: 'O1', order_item_id: 'L1' } as const;

  it('[01d §5.4] a frame, catch-up or inbox row keeps its target; the latest view wins; a pre-v1.3 row has none', () => {
    const { store } = setup();
    store.onAlert(view({ alert_id: 'A1', target: lineTarget }));
    expect(store.snapshot().rows[0]?.target).toEqual(lineTarget);
    // a lock-only catch-up row (no card) still carries the target: it is lock-safe and is not dropped with the card
    store.onCatchUp([{ ...view({ alert_id: 'A1', target: lineTarget }), seen_by_me: false, from_business_day: null }]);
    expect(store.snapshot().rows[0]?.target).toEqual(lineTarget);
    // the latest server view wins: a later null replaces it
    store.onInbox([{ ...view({ alert_id: 'A1', target: null }), seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null }]);
    expect(store.snapshot().rows[0]?.target).toBeNull();
    // a row from a hub before v1.3 carries no key: nothing is invented
    store.onAlert(view({ alert_id: 'A2' }));
    expect(store.snapshot().rows.find((r) => r.alert_id === 'A2')?.target).toBeUndefined();
  });

  it('[01d #96] an alert whose frame carried an unknown target type re-notifies once on reconnect and opens its sheet with today\'s tap', () => {
    const { sink, store } = setup();
    const station = { type: 'station', station_id: 'K1' };
    // the live frame, through the client's parse: kept, target null, banner and sound (#70 (d), client half)
    const frame = WsServerMessage.parse({ type: 'alert', alert: { ...view({ alert_id: 'A1', answers: ['approve', 'reject'] }), target: station } });
    if (frame.type !== 'alert') throw new Error('not an alert frame');
    expect(frame.alert.target).toBeNull();
    store.onAlert(frame.alert);
    expect(sink.played.map((p) => p.sound)).toEqual(['urgent']);
    expect(store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);
    expect(store.snapshot().rows[0]).toMatchObject({ alert_id: 'A1', target: null });

    // a reload (fresh store, empty shown set): the alerts_open row with the same unknown target re-notifies once
    const again = setup();
    const open = WsServerMessage.parse({
      type: 'alerts_open',
      alerts: [{ ...view({ alert_id: 'A1' }), target: station, seen_by_me: false }],
      binding_route_until: null,
    });
    if (open.type !== 'alerts_open') throw new Error('not alerts_open');
    again.store.onCatchUp(open.alerts);
    again.store.onCatchUp(open.alerts); // a second reconnect: not again
    expect(again.sink.played.map((p) => p.sound)).toEqual(['urgent']);
    expect(again.store.snapshot().banners.map((b) => b.alert_id)).toEqual(['A1']);

    // its inbox row appears, and the tap is today's (rule 1: target null → the request's own sheet)
    const inbox = AlertInboxRow.parse({
      ...view({ alert_id: 'A1', answers: ['approve', 'reject'] }),
      target: station,
      seen_by_me: false,
      moved_to_name: null,
      for_staff_name: null,
      state: 'open',
      close_reason: null,
    });
    again.store.onInbox([inbox]);
    const row = again.store.snapshot().rows[0]!;
    expect(row).toMatchObject({ alert_id: 'A1', state: 'open', target: null, answers: ['approve', 'reject'] });
    expect(isRequest(row)).toBe(true);
    again.store.open('A1');
    expect(again.store.snapshot().rows[0]?.seen_by_me).toBe(true);
  });
});

describe('[01d v1.3.8 owner 2026-11-28 Q10] alert_closed note', () => {
  it('the frame\'s note stays on the closed row (the card says why); no note → null', () => {
    const { store } = setup();
    store.onAlert(view({ alert_id: 'A1' }));
    store.onAlert(view({ alert_id: 'A2' }));
    store.onClosed({ type: 'alert_closed', alert_id: 'A1', reason: 'obsolete', decision: null, by_name: null, note: 'due_changed' });
    store.onClosed({ type: 'alert_closed', alert_id: 'A2', reason: 'withdrawn', decision: null, by_name: null });
    const rows = new Map(store.snapshot().rows.map((r) => [r.alert_id, r]));
    expect(rows.get('A1')).toMatchObject({ state: 'closed', close_reason: 'obsolete', close_note: 'due_changed' });
    expect(rows.get('A2')).toMatchObject({ state: 'closed', close_note: null });
  });
});
