import type { DeviceProfileSetPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, openSession, seedDirectory, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { COOK, append, appendOrder, cookDirectory, FX, openDay, pairDevice } from './fixtures';

// ⚠️ 12 v1.6 (QA round 2, bug 30; 03b §6.15, §6.16, 05a K-1): the Pass screen added to a device that is already signed
// in — its profile gains `pass` + a point (DeviceProfileSet) — gets that point's view live (`point_view_refresh`), so the
// Pass never sits on its loading placeholders until a reload. A device commit that moves no session's point sends none.

let hub: TestHub;
const sockets: WsClient[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  await hub?.close();
});
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));
type Refresh = { type: 'point_view_refresh'; view: { point_id: string; orders: Array<{ order_id: string }> } | null };
const refreshes = (ws: WsClient): Refresh[] => ws.messages.filter((m) => (m as { type?: string }).type === 'point_view_refresh') as Refresh[];

function profileSet(device_id: string, point_id: string | null, profile_version: number) {
  const payload: DeviceProfileSetPayload = {
    device_id, device_name: 'Tablet', access: 'listed', staff_ids: [COOK.staff], screens: point_id === null ? ['dine_in'] : ['pass', 'dine_in'],
    point_id, profile_version, cause: profile_version === 1 ? 'approved' : 'edited', needs_review: false,
  };
  return { stream_type: 'hub' as const, stream_id: device_id, event_type: 'DeviceProfileSet', payload };
}

describe('[12 v1.6 QA bug 30 · 03b §6.16] a signed-in device gains the Pass', () => {
  it('DeviceProfileSet with pass + point P1 → that socket gets point_view_refresh of P1 (with the order cooking there); a profile edit keeping P1 → no second refresh', async () => {
    hub = await createTestHub({ provisioned: true });
    await seedDirectory(hub, await cookDirectory());
    openDay(hub);
    const tablet = pairDevice(hub, { type: 'tablet', name: 'Tablet' });
    const session = openSession(hub, { kind: 'staff', staffId: COOK.staff, deviceId: tablet.deviceId });
    const ws = await connectWs(hub.app);
    sockets.push(ws);
    ws.send({ type: 'auth', device_token: tablet.token, session_token: session.token });
    await ws.untilCount(1);
    expect((ws.messages[0] as { state: Record<string, unknown> }).state['point_view']).toBeUndefined();

    const order = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'QL1', item_id: FX.piece }] }).order_id;

    hub.deps.db.prepare("UPDATE devices SET point_id = 'P1' WHERE device_id = ?").run(tablet.deviceId);
    append(hub, [profileSet(tablet.deviceId, 'P1', 2)], { actor: 'S_MGR' });
    await settle();
    const got = refreshes(ws);
    expect(got).toHaveLength(1);
    expect(got[0]!.view!.point_id).toBe('P1');
    expect(got[0]!.view!.orders.map((o) => o.order_id)).toContain(order);

    append(hub, [profileSet(tablet.deviceId, 'P1', 3)], { actor: 'S_MGR' });
    await settle();
    expect(refreshes(ws)).toHaveLength(1);
  });
});
