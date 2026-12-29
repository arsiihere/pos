import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { commandAs } from './support';
import { wifiText } from '../../src/guest/table-cards';
import { qrPath } from '../../src/lib/qr';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 02q §6.4, Q-6, R12-4 (T-25): the codes on the cards.
let hub: TestHub;
beforeEach(async () => {
  hub = await createTestHub({ config: { guest: { enabled: false, address: '10.0.0.2', port: 8080, wifi: { ssid: 'Guest; 1', password: 'a:b' } } } });
  await seedDirectory(hub);
  const table = (table_id: string, sort_order: number) => ({ table_id, name: table_id, seats: 4, sort_order, zone_id: null });
  swapBranchConfig({
    config: aBranchConfig({ floors: [{ floor_id: 'F1', name: 'Ground', sort_order: 0, zones: [], tables: [table('T1', 0), table('T2', 1)] }] } as unknown as Partial<BranchConfig>),
    snapshotHash: 'h'.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0,
  });
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});
const codes = () => Object.fromEntries((hub.deps.db.prepare('SELECT table_id, code FROM table_qr_codes ORDER BY table_id').all() as Array<{ table_id: string; code: string }>).map((r) => [r.table_id, r.code]));

describe('02q §6.4 table codes', () => {
  it('EnsureTableQrCodes makes only the missing ones; SetTableQrCode replaces one', async () => {
    const admin = commandAs(hub, 'admin', 'S_MGR');
    expect(await admin('EnsureTableQrCodes', { table_ids: ['T1'] })).toMatchObject({ status: 200, result: { made: 1 } });
    const first = codes();
    expect(first['T1']).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
    expect(await admin('EnsureTableQrCodes', { table_ids: ['T1', 'T2', 'T2'] })).toMatchObject({ result: { made: 1 } });
    expect(codes()['T1']).toBe(first['T1']);
    const r = await admin('SetTableQrCode', { table_id: 'T1' });
    expect(r).toMatchObject({ status: 200, result: { code: codes()['T1'] } });
    expect(codes()['T1']).not.toBe(first['T1']);
  });

  it('[02q R12-3] table-cards: the address of each code and the Wi-Fi, for manage-devices only', async () => {
    await commandAs(hub, 'admin', 'S_MGR')('EnsureTableQrCodes', { table_ids: ['T1'] });
    const read = async (staffId: string) => {
      const device = pairDevice(hub, { type: 'tablet' });
      const session = openSession(hub, { kind: 'admin', staffId, deviceId: device.deviceId });
      const res = await hub.app.inject({ url: '/admin/queries/table-cards', headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
      return { status: res.statusCode, data: res.json().data };
    };
    expect((await read('S_CASH')).status).toBe(403);
    const { data } = await read('S_MGR');
    expect(data).toMatchObject({ door: { enabled: false }, wifi: { ssid: 'Guest; 1', password: 'a:b' }, floors: [{ name: 'Ground', tables: [{ name: 'T1', card: { url: `http://10.0.0.2:8080/q/${codes()['T1']}` } }, { name: 'T2', card: null }] }] });
    expect(data.floors[0].tables[0].card.qr).toEqual(qrPath(`http://10.0.0.2:8080/q/${codes()['T1']}`));
  });

  it('wifiText: what the phones’ cameras read', () => {
    expect(wifiText({ ssid: 'Guest; 1', password: 'a:b\\c' })).toBe('WIFI:T:WPA;S:Guest\\; 1;P:a\\:b\\\\c;;');
    expect(wifiText({ ssid: 'Free', password: null })).toBe('WIFI:T:nopass;S:Free;;');
  });

  it('an unknown table, a person without manage-devices', async () => {
    expect(await commandAs(hub, 'admin', 'S_MGR')('SetTableQrCode', { table_id: 'T9' })).toMatchObject({ status: 404, code: 'TABLE_NOT_FOUND' });
    expect(await commandAs(hub, 'admin', 'S_CASH')('SetTableQrCode', { table_id: 'T1' })).toMatchObject({ status: 403 });
    expect(codes()).toEqual({});
  });

  it('a rebuild of the projection brings the codes back', async () => {
    await commandAs(hub, 'admin', 'S_MGR')('EnsureTableQrCodes', { table_ids: ['T1', 'T2'] });
    const before = codes();
    hub.deps.db.exec(`DELETE FROM projection_checkpoints WHERE projection = 'tables'; DELETE FROM table_qr_codes`);
    hub.deps.projections.catchUp(hub.deps.db, 'branch-1');
    expect(codes()).toEqual(before);
  });
});
