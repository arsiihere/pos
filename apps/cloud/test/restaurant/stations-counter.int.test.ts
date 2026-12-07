// ⚠️ 01a v2.15 CS-2 (builds v2.14 CS-2): the station's counter mark `is_counter` — cloud migration 0027
// (`stations.is_counter BOOLEAN NOT NULL DEFAULT false`), the admin POST / PATCH body and every station answer.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { owner, restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

describe('[01a v2.15 CS-2] station is_counter', () => {
  let cloud: TestCloud;
  let f: RestaurantFixture;

  beforeAll(async () => {
    cloud = await createTestCloud({ captureLogs: true });
    await cloud.app.ready();
  });
  afterAll(async () => {
    await cloud.close();
  });
  beforeEach(async () => {
    f = await restaurantFixture(cloud);
  });

  const stationsUrl = (branchId: string) => `/v1/admin/branches/${branchId}/stations`;
  const createStation = (payload: object) => cloud.app.inject({ method: 'POST', url: stationsUrl(f.branches[0]), ...owner(f), payload });
  const patchStation = (stationId: string, payload: object) =>
    cloud.app.inject({ method: 'PATCH', url: `${stationsUrl(f.branches[0])}/${stationId}`, ...owner(f), payload });
  const listed = async (stationId: string) =>
    ((await cloud.app.inject({ method: 'GET', url: stationsUrl(f.branches[0]), ...owner(f) })).json().data.stations as Array<{ station_id: string; is_counter: boolean }>).find(
      (s) => s.station_id === stationId,
    );
  const version = async () =>
    Number((await cloud.pool.query<{ v: string }>(`SELECT config_version AS v FROM branches WHERE branch_id = $1`, [f.branches[0]])).rows[0]!.v);
  const audits = async (stationId: string) =>
    (await cloud.pool.query<{ action: string; before: { is_counter?: boolean } | null; after: { is_counter?: boolean } }>(
      `SELECT action, before, after FROM config_audit WHERE entity = 'station' AND entity_id = $1 ORDER BY at, audit_id`,
      [stationId],
    )).rows;

  it('the column: NOT NULL DEFAULT false — a row written without it (an old row) reads false', async () => {
    const col = (
      await cloud.pool.query<{ is_nullable: string; column_default: string; data_type: string }>(
        `SELECT is_nullable, column_default, data_type FROM information_schema.columns WHERE table_name = 'stations' AND column_name = 'is_counter'`,
      )
    ).rows[0];
    expect(col).toEqual({ is_nullable: 'NO', column_default: 'false', data_type: 'boolean' });
    await cloud.pool.query(
      `INSERT INTO stations (tenant_id, branch_id, station_id, point_id, name, station_type, capacity, created_at, updated_at)
       VALUES ($1, $2, 'ST-OLD', (SELECT point_id FROM points WHERE tenant_id = $1 AND branch_id = $2 AND name = 'Pass'), 'Old', 'slot', 2, 0, 0)`,
      [f.tenantId, f.branches[0]],
    );
    expect((await listed('ST-OLD'))?.is_counter).toBe(false);
  });

  it('POST: absent → false; true → stored and answered; a non-boolean → 400 VALIDATION_FAILED on is_counter', async () => {
    const plain = await createStation({ name: 'Tawa', station_type: 'slot', capacity: 4 });
    expect(plain.statusCode, plain.body).toBe(201);
    expect(plain.json().data.station.is_counter).toBe(false);
    const counter = await createStation({ name: 'Counter', station_type: 'slot', capacity: 6, is_counter: true });
    expect(counter.statusCode, counter.body).toBe(201);
    expect(counter.json().data.station.is_counter).toBe(true);
    expect((await listed(counter.json().data.station.station_id))?.is_counter).toBe(true);
    expect((await audits(counter.json().data.station.station_id))[0]?.after.is_counter).toBe(true);
    const bad = await createStation({ name: 'Bad', station_type: 'slot', capacity: 1, is_counter: 'yes' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('VALIDATION_FAILED');
    expect(bad.json().error.details.issues[0].path).toBe('is_counter');
  });

  it('PATCH is_counter alone: audited update (before false, after true), branch version bumps, reload shows it; the same value again is a no-op (no audit, no bump); back to false', async () => {
    const id = (await createStation({ name: 'Drinks', station_type: 'slot', capacity: 6 })).json().data.station.station_id as string;
    const v0 = await version();
    const on = await patchStation(id, { is_counter: true });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().data.station.is_counter).toBe(true);
    expect(await version()).toBe(v0 + 1);
    expect((await listed(id))?.is_counter).toBe(true);
    const rows = await audits(id);
    expect(rows.at(-1)).toMatchObject({ action: 'update', before: { is_counter: false }, after: { is_counter: true } });

    const again = await patchStation(id, { is_counter: true });
    expect(again.statusCode).toBe(200);
    expect(await version()).toBe(v0 + 1);
    expect(await audits(id)).toHaveLength(rows.length);

    const off = await patchStation(id, { is_counter: false });
    expect(off.json().data.station.is_counter).toBe(false);
    expect(await version()).toBe(v0 + 2);
    expect((await listed(id))?.is_counter).toBe(false);
  });

  it('PATCH without is_counter keeps it; only a slot station can be a counter (review M-4): batch + true → 400 on is_counter, a counter cannot turn batch; a non-boolean → 400', async () => {
    const id = (await createStation({ name: 'Chai', station_type: 'slot', capacity: 10, is_counter: true, completion_mode: 'auto_done' })).json().data.station
      .station_id as string;
    const renamed = await patchStation(id, { name: 'Chai counter' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json().data.station.is_counter).toBe(true);
    const toBatch = await patchStation(id, { station_type: 'batch' });
    expect([toBatch.statusCode, toBatch.json().error.code, toBatch.json().error.details.issues[0].path]).toEqual([400, 'VALIDATION_FAILED', 'is_counter']);
    const batch = await createStation({ name: 'Fryer', station_type: 'batch', capacity: 8, is_counter: true });
    expect([batch.statusCode, batch.json().error.details.issues[0].path]).toEqual([400, 'is_counter']);
    const fryer = (await createStation({ name: 'Fryer', station_type: 'batch', capacity: 8 })).json().data.station.station_id as string;
    expect((await patchStation(fryer, { is_counter: true })).statusCode).toBe(400);
    expect((await patchStation(fryer, { is_counter: false })).statusCode).toBe(200);
    const bad = await patchStation(id, { is_counter: 1 });
    expect(bad.statusCode).toBe(400);
  });

  it('(review M-1) a 201 stored before 0027 replays with is_counter false, the replay header, no new writes or bump; the same body hashes the same (omitted stays omitted)', async () => {
    const key = '01J0000000000000000000CS21';
    const send = () =>
      cloud.app.inject({ method: 'POST', url: stationsUrl(f.branches[0]), headers: { ...owner(f).headers, 'idempotency-key': key }, payload: { name: 'Lassi bar', station_type: 'slot', capacity: 3 } });
    const first = await send();
    expect(first.statusCode, first.body).toBe(201);
    const station = first.json().data.station as { station_id: string };
    await cloud.pool.query(`UPDATE idempotency_keys SET response_body = response_body #- '{station,is_counter}' WHERE idempotency_key = $1`, [key]);
    const v = await version();
    const n = (await audits(station.station_id)).length;
    const replay = await send();
    expect(replay.statusCode, replay.body).toBe(201);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.json().data.station).toEqual({ ...station, is_counter: false });
    expect(await version()).toBe(v);
    expect(await audits(station.station_id)).toHaveLength(n);
  });
});
