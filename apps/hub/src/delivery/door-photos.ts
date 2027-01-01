// 12r v0.10 §3.8 PH-3 – PH-5, §6.5: the picture of a door payment (R10). One JPEG per payment in
// `data_dir/door-photos/<door_payment_id>.jpg`, outside the database, so never in an event, the cloud or the nightly
// backup, and not copied by a restore; `door_payment_proofs.photo_at` says that there is one. Sent by the rider's phone after
// #16, replaced by a second one, read by who settles or answers for the shift, gone after 30 days. The log gets the
// payment's id and an error code only: never the picture or a path (§7 Logs).
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DomainError, ULID_RE } from '@pos/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { deviceProfile } from '../auth/device-profile.js';
import { currentDirectory } from '../auth/guards.js';
import type { HubDeps } from '../server.js';

/** PH-3: 512 KB */
export const DOOR_PHOTO_LIMIT = 512 * 1024;
/** PH-5 */
export const DOOR_PHOTO_KEEP_MS = 30 * 86_400_000;

const JPEG = 'image/jpeg';
const URL = '/delivery/door-payments/:id/photo';

const PAYMENT = `SELECT d.rider_staff_id, c.archived_at IS NOT NULL AS archived
  FROM delivery_door_payments d LEFT JOIN delivery_keys k ON k.bill_key = d.bill_key LEFT JOIN customers c ON c.customer_id = k.customer_id
 WHERE d.door_payment_id = ?`;

const photoDir = (dataDir: string) => join(dataDir, 'door-photos');

export function registerDoorPhotos(app: FastifyInstance, deps: Pick<HubDeps, 'config' | 'readDb' | 'writer' | 'clock'>): void {
  // A scope of its own: this body parser is for these routes only, and no other body is read here.
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(JPEG, { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

    scope.post(
      URL,
      {
        config: { group: 'device-session' },
        bodyLimit: DOOR_PHOTO_LIMIT,
        errorHandler(error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 413) throw new DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: DOOR_PHOTO_LIMIT });
          if (status === 415) throw new DomainError('DOOR_PHOTO_INVALID');
          throw error;
        },
      },
      async (request) => {
        const device_type = request.device?.device_type;
        if (device_type !== 'rider') throw new DomainError('DEVICE_TYPE_NOT_ALLOWED', { device_type: device_type ?? null, allowed: ['rider'] });
        const id = idOf(request);
        // the payment and its rider: the row stands in `delivery_door_payments` (a proof row exists only with a number or a picture that follows)
        const row = deps.readDb.prepare(PAYMENT).get(id) as { rider_staff_id: string; archived: 0 | 1 } | undefined; // 1
        // §6.8: a picture that comes after the customer was archived is not kept (404 is final for the phone)
        if (row === undefined || row.archived === 1 || row.rider_staff_id !== request.session?.staff_id) throw notFound(id);
        const body = request.body;
        if (!Buffer.isBuffer(body) || body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff) throw new DomainError('DOOR_PHOTO_INVALID');
        // The file, then its time, with nothing awaited between them: no sweep and no second upload can come in the middle.
        logged(request, id, () => writePhoto(deps.config.data_dir, id, body));
        const photo_at = deps.clock.branchNow();
        deps.writer.run((tx) =>
          tx.db
            .prepare('INSERT INTO door_payment_proofs (door_payment_id, photo_at) VALUES (?, ?) ON CONFLICT (door_payment_id) DO UPDATE SET photo_at = excluded.photo_at, photo_due = NULL')
            .run(id, photo_at),
        );
        return { data: { door_payment_id: id, photo_at } };
      },
    );

    scope.get(URL, { config: { group: 'device-session' } }, async (request, reply) => {
      requireViewer(app, request);
      const id = idOf(request);
      const has = deps.readDb.prepare('SELECT 1 FROM door_payment_proofs WHERE door_payment_id = ? AND photo_at IS NOT NULL').get(id); // 1
      if (has === undefined) throw notFound(id);
      const photo = logged(request, id, () => readPhoto(deps.config.data_dir, id));
      if (photo === undefined) throw notFound(id); // PH-4: the file is not there (a restored hub): "Picture not available"
      return reply.type(JPEG).header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').send(photo);
    });
  });
}

/** `:id` before it touches a path: a ULID, else no such payment. */
function idOf(request: FastifyRequest): string {
  const { id } = request.params as { id: string };
  if (!ULID_RE.test(id)) throw new DomainError('DOOR_PAYMENT_NOT_FOUND');
  return id;
}

const notFound = (door_payment_id: string) => new DomainError('DOOR_PAYMENT_NOT_FOUND', { door_payment_id });

/** PH-5: `settle-rider-cash` or `close-shift-for-others`, through the device's view (05a §3.3a). */
function requireViewer(app: FastifyInstance, request: FastifyRequest): void {
  const session = request.session;
  const staff = session?.staff_id ?? null;
  if (session !== undefined && staff !== null) {
    const directory = currentDirectory(app).forSession(session, deviceProfile);
    if (directory.resolve(staff, 'settle-rider-cash').grant === 'allowed' || directory.resolve(staff, 'close-shift-for-others').grant === 'allowed') return;
  }
  throw new DomainError('PERMISSION_DENIED', { permission: 'settle-rider-cash' });
}

/** A disk error names the file's path: the log gets the payment's id and the error's code instead. */
function logged<T>(request: FastifyRequest, door_payment_id: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    request.log.error({ door_payment_id, code: (error as NodeJS.ErrnoException).code }, 'door photo file failed');
    throw new DomainError('INTERNAL_ERROR');
  }
}

function writePhoto(dataDir: string, id: string, photo: Buffer): void {
  const dir = photoDir(dataDir);
  mkdirSync(dir, { recursive: true });
  const final = join(dir, `${id}.jpg`);
  const temp = `${final}.tmp`;
  try {
    const fd = openSync(temp, 'w');
    try {
      writeFileSync(fd, photo);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, final);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function readPhoto(dataDir: string, id: string): Buffer | undefined {
  try {
    return readFileSync(join(photoDir(dataDir), `${id}.jpg`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** §6.8, after the commit that cleared their rows. A file that cannot be deleted now has no row: the sweep takes it. */
export function deleteDoorPhotos(dataDir: string, ids: readonly string[]): void {
  for (const id of ids) removeQuietly(join(photoDir(dataDir), `${id}.jpg`));
}

function removeQuietly(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // held open (Windows)
  }
}

/**
 * PH-5, at 00's maintenance hour (auth/session-sweeper.ts): pictures older than 30 days, then every file that no payment
 * claims (an expired or erased one, a cut-off upload). A file that cannot be deleted now goes on a later day.
 */
export function purgeDoorPhotos(deps: Pick<HubDeps, 'config' | 'db' | 'writer'>, now: number): number {
  const cutoff = now - DOOR_PHOTO_KEEP_MS;
  const old = deps.db.prepare('SELECT 1 FROM door_payment_proofs WHERE photo_at < ? LIMIT 1').get(cutoff);
  const cleared = old === undefined ? 0 : deps.writer.run((tx) => tx.db.prepare('UPDATE door_payment_proofs SET photo_at = NULL WHERE photo_at < ?').run(cutoff).changes).result;
  const dir = photoDir(deps.config.data_dir);
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return cleared; // no picture was ever sent
  }
  const kept = new Set((deps.db.prepare('SELECT door_payment_id FROM door_payment_proofs WHERE photo_at IS NOT NULL').pluck().all() as string[]).map((id) => `${id}.jpg`));
  for (const file of files) {
    if (!kept.has(file)) removeQuietly(join(dir, file));
  }
  return cleared;
}
