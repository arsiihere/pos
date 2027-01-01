// 12r v0.10 §3.8 PH-3 – PH-5, §6.5 (§10.1 test R10): the picture of a door payment.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { retentionOnce, setMaintenanceHour } from '../../src/auth/session-sweeper';
import { DOOR_PHOTO_KEEP_MS, DOOR_PHOTO_LIMIT, purgeDoorPhotos } from '../../src/delivery/door-photos';
import { signInOn } from '../billing/fixtures';
import type { Who } from '../customers/fixtures';
import { pairDevice } from '../helpers/test-hub';
import { BILAL, MANAGER, ok, startDoor, ulid, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const hub = () => d.h.hub;
const jpeg = (words: string, size = 0) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(words), Buffer.alloc(size)]);
const headers = (w: Who) => ({ authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken });
const send = (id: string, body: Buffer | string, w: Who = d.phone(), type: string | null = 'image/jpeg') =>
  hub().app.inject({ method: 'POST', url: `/delivery/door-payments/${id}/photo`, headers: { ...headers(w), ...(type === null ? {} : { 'content-type': type }) }, payload: body });
const view = (id: string, w: Who = d.counter()) => hub().app.inject({ method: 'GET', url: `/delivery/door-payments/${id}/photo`, headers: headers(w) });
const dir = () => join(hub().deps.config.data_dir, 'door-photos');
const files = () => (existsSync(dir()) ? readdirSync(dir()).sort() : []);
const photoAt = (id: string) => d.db().prepare('SELECT photo_at FROM door_payment_proofs WHERE door_payment_id = ?').pluck().get(id);
const answer = (res: { statusCode: number; json(): unknown }) => [res.statusCode, (res.json() as { error: { code: string } }).error.code];

/** a door payment of Owais, with no number (so no proof row yet) unless given */
async function paid(reference?: string): Promise<{ id: string; order_id: string; trip_id: string }> {
  const bag = await d.out();
  const id = ulid();
  ok(await d.tap(bag, { id, reference }));
  return { id, order_id: bag.order_id, trip_id: bag.trip_id };
}

describe('[12r R10] upload', () => {
  it('accepted from the rider who recorded it, number or none; a second one replaces it; the number stands; nothing left beside it', async () => {
    const [a, b] = [await paid(), await paid('TX1')];
    const now = hub().clock.branchNow();
    const res = await send(a.id, jpeg('first'));
    expect([res.statusCode, res.json()]).toEqual([200, { data: { door_payment_id: a.id, photo_at: now } }]);
    hub().clock.advance(5_000);
    expect((await send(a.id, jpeg('second'))).statusCode).toBe(200);
    expect(photoAt(a.id)).toBe(now + 5_000);
    expect((await view(a.id)).rawPayload.equals(jpeg('second'))).toBe(true);
    expect((await send(b.id, jpeg('b'))).statusCode).toBe(200);
    expect(d.db().prepare('SELECT reference FROM door_payment_proofs WHERE door_payment_id = ?').pluck().get(b.id)).toBe('TX1');
    expect(files()).toEqual([`${a.id}.jpg`, `${b.id}.jpg`].sort());
  });

  it('also after the settle, and for a payment the counter typed by hand (DP-9: the phone gets that row\'s id)', async () => {
    const a = await paid('TX9');
    ok(await d.done(a, d.phone()));
    d.db().prepare("UPDATE delivery_keys SET state = 'settled' WHERE root_order_id = ?").run(a.order_id);
    d.db().prepare("UPDATE delivery_door_payments SET state = 'settled', source = 'cashier' WHERE door_payment_id = ?").run(a.id);
    expect((await send(a.id, jpeg('late'))).statusCode).toBe(200);
  });

  it('[QA R-58] PH-2: with_photo = "not sent yet" at the settle and in Door payments until the picture is here; without it nothing is said', async () => {
    const [due, bare] = [await d.out(), await d.out()];
    const [id, plain] = [ulid(), ulid()];
    const recorded = ok(await d.tap(due, { id, with_photo: true }));
    expect(recorded.events).toMatchObject([{ payload: { door_payment_id: id, with_photo: true, has_reference: false } }]);
    expect(ok(await d.tap(bare, { id: plain, reference: 'N7' })).events[0]!.payload).not.toHaveProperty('with_photo'); // an app that does not say
    const seen = async () => {
      const cash = await d.h.query(d.counter(), 'rider-cash', {});
      const list = await d.h.query(d.counter(), 'door-payments', {});
      const settle = (cash.body.data as { riders: Array<{ deliveries: Array<{ door_payments: Array<Record<string, unknown>> }> }> }).riders.flatMap((r) => r.deliveries.flatMap((x) => x.door_payments));
      return [settle, (list.body.data as { payments: Array<Record<string, unknown>> }).payments].map((rows) => [id, plain].map((x) => rows.find((r) => r['door_payment_id'] === x)).map((r) => [r!['has_photo'], r!['photo_due']]));
    };
    expect(await seen()).toEqual([[[false, true], [false, undefined]], [[false, true], [false, undefined]]]);
    expect((await send(id, jpeg('here'))).statusCode).toBe(200);
    expect(await seen()).toEqual([[[true, undefined], [false, undefined]], [[true, undefined], [false, undefined]]]);
    // the same tap again, after the picture: it is not awaited a second time
    ok(await d.tap(due, { id, with_photo: true, reference: 'LATE1' }));
    expect(await seen()).toEqual([[[true, undefined], [false, undefined]], [[true, undefined], [false, undefined]]]);
    expect(d.db().prepare('SELECT reference, reference_key FROM door_payment_proofs WHERE door_payment_id = ?').get(id)).toEqual({ reference: 'LATE1', reference_key: 'LATE1' });
  });

  it('not a JPEG by its first bytes or its type → 422; over 512 KB → 413, exactly 512 KB passes; nothing is kept of a refused one', async () => {
    const { id } = await paid();
    for (const [body, type] of [[Buffer.from('\u0089PNG....'), 'image/jpeg'], [Buffer.alloc(0), 'image/jpeg'], [Buffer.from([0xff, 0xd8]), 'image/jpeg'], [jpeg('x'), 'image/png'], ['{"a":1}', 'application/json'], ['{', 'application/json'], [jpeg('x'), null]] as const) {
      expect(answer(await send(id, body, undefined, type)), String(type)).toEqual([422, 'DOOR_PHOTO_INVALID']);
    }
    const big = await send(id, jpeg('', DOOR_PHOTO_LIMIT - 3));
    expect([...answer(big), big.json().error.details]).toEqual([413, 'PAYLOAD_TOO_LARGE', { limit_bytes: DOOR_PHOTO_LIMIT }]);
    expect([files(), photoAt(id)]).toEqual([[], undefined]);
    expect((await send(id, jpeg('', DOOR_PHOTO_LIMIT - 4))).statusCode).toBe(200);
    // another route's body is read as before
    expect((await hub().app.inject({ method: 'POST', url: '/auth/pin', headers: headers(d.phone()), payload: {} })).statusCode).toBe(400);
  });

  it('another rider, no such payment, and an id that is not one → 404, no path touched; a counter → 403; no session → 401', async () => {
    const { id } = await paid();
    for (const [target, who] of [[id, d.phone(BILAL)], [ulid(), d.phone()], ['..%2f..%2fhub', d.phone()], ['x', d.phone()], [id.toLowerCase(), d.phone()]] as const) {
      expect(answer(await send(target, jpeg('x'), who)), target).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
    }
    expect(answer(await send(id, jpeg('x'), d.counter()))).toEqual([403, 'DEVICE_TYPE_NOT_ALLOWED']);
    expect((await send(id, jpeg('x'), { ...d.phone(), sessionToken: 'gone' })).statusCode).toBe(401);
    expect(files()).toEqual([]);
  });

  it('a disk error → 500; the log has the payment\'s id and the error code, no path', async () => {
    const { id } = await paid();
    writeFileSync(dir(), ''); // a file where the folder belongs
    expect(answer(await send(id, jpeg('x')))).toEqual([500, 'INTERNAL_ERROR']);
    expect(photoAt(id)).toBeUndefined();
    const line = hub().logs().split('\n').find((l) => l.includes('door photo file failed'))!;
    expect(JSON.parse(line)).toMatchObject({ door_payment_id: id, code: 'EEXIST' });
    expect(hub().logs()).not.toContain('door-photos');
  });
});

describe('[12r R10] view', () => {
  it('settle-rider-cash or close-shift-for-others: image/jpeg, no-store; anyone else and the rider\'s phone → 403; none or its file gone → 404', async () => {
    const { id } = await paid();
    expect(answer(await view(id))).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
    await send(id, jpeg('seen'));
    for (const w of [d.counter(), d.h.who(MANAGER)]) {
      const res = await view(id, w);
      expect([res.statusCode, res.headers['content-type'], res.headers['cache-control'], res.rawPayload.equals(jpeg('seen'))]).toEqual([200, 'image/jpeg', 'no-store', true]);
    }
    const waiter = signInOn(hub(), 'S_C_WAIT', pairDevice(hub(), { type: 'tablet', profile: { access: 'everyone', screens: ['dine_in'] } })) as unknown as Who;
    expect(answer(await view(id, waiter))).toEqual([403, 'PERMISSION_DENIED']);
    expect(answer(await view(id, d.phone()))).toEqual([403, 'DEVICE_TYPE_NOT_ALLOWED']);
    expect(answer(await view('..%2fhub'))).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
    hub().deps.config.data_dir = join(hub().deps.config.data_dir, 'restored'); // a restore brings the row, not the file
    expect(answer(await view(id))).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
  });
});

describe('[12r R10] kept 30 days, in its folder only', () => {
  it('the maintenance sweep clears a picture after 30 days and deletes files without a row; a younger one stays; no folder is no error', async () => {
    expect(purgeDoorPhotos(hub().deps, hub().clock.branchNow())).toBe(0);
    const [a, b] = [await paid('TXA'), await paid()];
    const at = hub().clock.branchNow();
    await send(a.id, jpeg('a'));
    hub().clock.advance(1);
    await send(b.id, jpeg('b'));
    mkdirSync(dir(), { recursive: true });
    writeFileSync(join(dir(), `${ulid()}.jpg`), 'no row');
    writeFileSync(join(dir(), `${b.id}.jpg.tmp`), 'cut off');
    const now = at + DOOR_PHOTO_KEEP_MS;
    expect(purgeDoorPhotos(hub().deps, now)).toBe(0); // exactly 30 days
    expect(files()).toEqual([`${a.id}.jpg`, `${b.id}.jpg`].sort());
    setMaintenanceHour(new Date(now + 1).getHours());
    retentionOnce(hub().deps, now + 1); // through the sweeper
    expect([photoAt(a.id), photoAt(b.id), files()]).toEqual([null, at + 1, [`${b.id}.jpg`]]);
    expect(d.db().prepare('SELECT reference FROM door_payment_proofs WHERE door_payment_id = ?').pluck().get(a.id)).toBe('TXA');
    expect(answer(await view(a.id))).toEqual([404, 'DOOR_PAYMENT_NOT_FOUND']);
  });

  it('nothing of it in events, the log or the database file, which is all a backup copies', async () => {
    const { id } = await paid();
    const events = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const before = events();
    await send(id, jpeg('PICTURE-MARK'));
    expect(events()).toBe(before);
    d.db().pragma('wal_checkpoint(TRUNCATE)');
    expect(readFileSync(d.db().name).includes('PICTURE-MARK')).toBe(false);
    expect(hub().logs()).not.toContain('PICTURE-MARK');
  });
});
