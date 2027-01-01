import { describe, expect, it } from 'vitest';
import { createLiveBus, type LiveMessage } from './live';

const ev = (seq: number, event_type = 'TableOpened') => ({ type: 'event' as const, seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload: {} } });

describe('[02 W0.6] live bus', () => {
  it('[02 W0.6] catch_up / event frames reach subscribers in seq order; reconnect and visibilitychange→visible are published', () => {
    const bus = createLiveBus();
    const got: LiveMessage[] = [];
    const off = bus.subscribe((m) => got.push(m));
    bus.connection(true); // the first connect is no reconnect
    bus.frame({ type: 'catch_up', as_of_seq: 10, state: { tables: { as_of_seq: 10, floors: [] } } });
    bus.frame(ev(9)); // covered by the catch-up
    bus.frame(ev(11));
    bus.frame(ev(11)); // a duplicate
    bus.frame(ev(12, 'ItemAdded'));
    bus.frame({ type: 'error', error: { code: 'X', message: 'm' } });
    bus.connection(false);
    bus.connection(false);
    bus.connection(true);
    bus.frame({ type: 'catch_up', as_of_seq: 20, state: {} });
    bus.frame(ev(21));
    bus.visibility('hidden');
    bus.visibility('visible');
    expect(got.map((m) => (m.kind === 'event' ? `event:${m.seq}` : m.kind === 'catch_up' ? `catch_up:${m.as_of_seq}` : m.kind))).toEqual([
      'catch_up:10',
      'event:11',
      'event:12',
      'reconnect',
      'catch_up:20',
      'event:21',
      'visible',
    ]);
    expect(bus.lastSeq()).toBe(21);
    expect(bus.part('tables')).toBeUndefined(); // the second catch-up had no tables part
    off();
    bus.frame(ev(22));
    expect(got).toHaveLength(7);
  });

  it('[02 W0.6] the last catch-up parts stay readable for a screen that mounts later', () => {
    const bus = createLiveBus();
    const tables = { as_of_seq: 3, floors: [] };
    bus.frame({ type: 'catch_up', as_of_seq: 3, state: { tables, orders: { orders: [], zone_stock: [] } } });
    expect(bus.part('tables')).toBe(tables);
    expect(bus.part('orders')).toEqual({ orders: [], zone_stock: [] });
  });

  it('[BUG-12] forget() drops the parts and the seq of the session that ended; the next catch-up fills them again', () => {
    const bus = createLiveBus();
    bus.frame({ type: 'catch_up', as_of_seq: 30, state: { orders: { orders: [], zone_stock: [] } } });
    bus.forget();
    expect(bus.part('orders')).toBeUndefined();
    expect(bus.lastSeq()).toBe(-1);
    const got: LiveMessage[] = [];
    bus.subscribe((m) => got.push(m));
    bus.frame({ type: 'catch_up', as_of_seq: 12, state: { orders: { orders: [], zone_stock: [] } } });
    bus.frame(ev(13));
    expect(got.map((m) => m.kind)).toEqual(['catch_up', 'event']);
    expect(bus.part('orders')).toBeDefined();
  });

  it('[02a v1.1.16 DN-29, review H-12] liveAt: the latest of the last frame, the socket coming up and the drop being seen; a repeated down keeps the drop', () => {
    let now = 100;
    const bus = createLiveBus(() => now);
    expect(bus.liveAt?.()).toBeNull();
    bus.connection(false); // never up: nothing known
    expect(bus.liveAt?.()).toBeNull();
    bus.connection(true);
    expect(bus.liveAt?.()).toBe(100);
    now = 200;
    bus.frame(ev(1));
    expect(bus.liveAt?.()).toBe(200);
    now = 900;
    bus.connection(false);
    expect(bus.liveAt?.()).toBe(900);
    now = 1500;
    bus.connection(false);
    expect(bus.liveAt?.()).toBe(900);
  });
});

// ⚠️ 00 v1.16 CR-6 (QA14-3): `reread()` publishes `reconnect` (reads answer again after failing); the projections
// (map store) drop a read or catch-up older than what they show — the bus passes every catch-up on (a hub restored
// from a backup starts its seq lower).
describe('[00 v1.16 CR-6; QA14-3] live bus reread', () => {
  it('reread publishes reconnect', () => {
    const bus = createLiveBus(() => 0);
    const heard: string[] = [];
    bus.subscribe((m) => heard.push(m.kind === 'catch_up' ? `c${m.as_of_seq}` : m.kind));
    bus.frame({ type: 'catch_up', as_of_seq: 10, state: {} });
    bus.reread?.();
    expect(heard).toEqual(['c10', 'reconnect']);
  });
});

// ⚠️ 12 v1.4 §3.11 (D3-M16), Q1: `delivery_board_changed { bill_keys }` reaches the Delivery screen, which reads Q1 again.
describe('[12 §3.11] delivery_board_changed', () => {
  it('is published with its bill keys', () => {
    const bus = createLiveBus(() => 0);
    const seen: unknown[] = [];
    bus.subscribe((m) => seen.push(m));
    bus.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:O1'] });
    expect(seen).toEqual([{ kind: 'delivery_board_changed', bill_keys: ['delivery:O1'] }]);
  });
});

// 12r v0.10 §6.10: a rider's position is newer (no content): the map and the Find line read `rider-live` again.
describe('[12r §6.10] rider_moved', () => {
  it('is published', () => {
    const bus = createLiveBus(() => 0);
    const seen: unknown[] = [];
    bus.subscribe((m) => seen.push(m));
    bus.frame({ type: 'rider_moved' });
    expect(seen).toEqual([{ kind: 'rider_moved' }]);
  });
});
