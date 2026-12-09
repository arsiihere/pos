// 08 v1.4 Part C §10.4 test 33 (device half), §4.3 "02b audiences": OrderCosted reaches no device socket — no frame
// for it, on any socket kind, with every hub module's audiences registered (a full test hub).
import type { PosEvent } from '@pos/events';
import { anOrderCosted } from '@pos/events/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audienceAllows } from '../../src/ws/audience';
import type { SocketCtx } from '../../src/ws/catch-up';
import { createTestHub, type TestHub } from '../helpers/test-hub';

const socket = (o: Partial<SocketCtx>): SocketCtx => ({ deviceId: 'D1', deviceType: 'tablet', sessionId: 'X1', kind: 'staff', staffId: 'S_CASH', stationId: null, asOfSeq: 1, ...o });

describe('[08c #33] OrderCosted has no device audience', () => {
  let hub: TestHub;
  beforeAll(async () => {
    hub = await createTestHub();
  });
  afterAll(async () => {
    await hub.close();
  });

  it('[08c #33] no socket kind is allowed an OrderCosted frame (staff tablet / phone, cashier kiosk, KDS station)', () => {
    const event = anOrderCosted() as PosEvent;
    const sockets = [
      socket({}),
      socket({ deviceType: 'phone' }),
      socket({ deviceType: 'cashier_kiosk' }),
      socket({ deviceType: 'kds', kind: 'station', staffId: null, stationId: 'S1' }),
    ];
    for (const s of sockets) expect(audienceAllows(event, s), `${s.deviceType}/${s.kind}`).toBe(false);
    // the check is live: an order event the cashier sees is allowed on the same kiosk socket
    expect(audienceAllows({ ...event, event_type: 'OrdersBilled', payload: { order_ids: ['O1'], bill_id: 'B1' } } as PosEvent, sockets[2]!)).toBe(true);
  });
});
