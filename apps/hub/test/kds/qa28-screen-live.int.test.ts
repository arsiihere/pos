import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, pairDevice, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { FX, append, openDay, signInCook } from './fixtures';

// ⚠️ 03b v1.0.48 KQ28-3 (QA27 #18): a kitchen screen paired after the Pass connected — the Pass reads it live (a
// `point_view_refresh` of its point), never "No screen" until a reload. A device commit that changes no screen station
// sends nothing.

let hub: TestHub;
const sockets: WsClient[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  await hub?.close();
});
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));
type Refresh = { type: 'point_view_refresh'; view: { stations: Array<{ station_id: string; screenless: boolean }> } | null };
const refreshes = (ws: WsClient): Refresh[] => ws.messages.filter((m) => (m as { type?: string }).type === 'point_view_refresh') as Refresh[];

function paired(device_id: string, device_type: string, station_id: string | null) {
  return {
    stream_type: 'hub' as const,
    stream_id: device_id,
    event_type: 'DevicePaired',
    payload: { device_id, device_name: device_type, device_type, station_id, owner_staff_id: null, pairing_token_id: null, pairing_request_id: `PR_${device_id}` },
  };
}

describe('[03b v1.0.48 KQ28-3] the Pass learns a screen pairing live', () => {
  it('a kds paired for a station of the point → the Pass gets a refresh with that station no longer screenless; a revoke → screenless again; a phone paired → nothing', async () => {
    hub = await createTestHub({ provisioned: true });
    const cook = await signInCook(hub, { pointId: 'P1' });
    openDay(hub);
    const ws = await connectWs(hub.app);
    sockets.push(ws);
    ws.send({ type: 'auth', device_token: cook.token, session_token: cook.sessionToken });
    await ws.untilCount(1);
    const first = (ws.messages[0] as { state: { point_view: { stations: Array<{ station_id: string; screenless: boolean }> } } }).state.point_view;
    expect(first.stations.find((s) => s.station_id === FX.station)?.screenless).toBe(true);

    const kds = pairDevice(hub, { type: 'kds', stationId: FX.station });
    append(hub, [paired(kds.deviceId, 'kds', FX.station)], { actor: 'S_MGR' });
    await settle();
    const after = refreshes(ws);
    expect(after).toHaveLength(1);
    expect(after[0]!.view!.stations.find((s) => s.station_id === FX.station)?.screenless).toBe(false);

    const phone = pairDevice(hub, { type: 'phone', ownerStaffId: 'S_WAIT' });
    append(hub, [paired(phone.deviceId, 'phone', null)], { actor: 'S_MGR' });
    await settle();
    expect(refreshes(ws)).toHaveLength(1);

    hub.deps.db.prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(hub.clock.branchNow(), kds.deviceId);
    append(hub, [{ stream_type: 'hub', stream_id: kds.deviceId, event_type: 'DeviceRevoked', payload: { device_id: kds.deviceId, reason: null, cause: 'manual' } }], { actor: 'S_MGR' });
    await settle();
    const back = refreshes(ws);
    expect(back).toHaveLength(2);
    expect(back[1]!.view!.stations.find((s) => s.station_id === FX.station)?.screenless).toBe(true);
  });
});
