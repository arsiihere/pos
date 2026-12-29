import { DomainError } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { IdempotentReplay } from '../commands/replay.js';
import { readOnlyTx } from '../engine-host/read-only-tx.js';
import type { Writer, WriterTx } from '../engine-host/writer.js';
import type { HubConfig } from '../config/schema.js';
import type { Clock } from '../lib/clock.js';
import { Semaphore, SemaphoreTimeoutError } from '../lib/semaphore.js';
import type { DeviceProfile } from './device-profile.js';
import type { StaffDirectory } from './staff-directory.js';

export interface RateSubject {
  type: 'device' | 'ip';
  id: string;
}

interface LockRow {
  failed_count: number;
  window_started_at: number;
  locked_until: number | null;
}

interface LockView {
  count: number;
  windowStarted: number;
  lockedUntil: number | null;
  locked: boolean;
}

const WAIT_MS = 2_000;

/**
 * 05a §3.5: the sign-in check of `POST /auth/pin` and `POST /admin/auth`, run before 00 §3.5 step 2 (no counter, no
 * argon2, no statement: the profile is the in-memory `deviceProfile` map). A `listed` device accepts only its people;
 * an `everyone` device accepts any directory staff. A device with **no profile** keeps today's rule (v1.0.1 R-1): a
 * `phone` accepts only its `owner_staff_id` (none when it is null; 12r v0.9 RP-2: so does a `rider` phone), a tablet or
 * kiosk any staff. `DEVICE_NOT_OWNED`
 * is no longer returned (m-8).
 */
export function checkDeviceAccess(
  device: { device_id: string; device_type: string; owner_staff_id: string | null },
  staffId: string,
  profile: DeviceProfile | undefined,
): void {
  const allowed =
    profile === undefined
      ? (device.device_type !== 'phone' && device.device_type !== 'rider') || (device.owner_staff_id !== null && device.owner_staff_id === staffId)
      : profile.access === 'everyone' || profile.staff_ids.has(staffId);
  if (!allowed) throw new DomainError('DEVICE_ACCESS_DENIED', { device_id: device.device_id });
}

// 00 v1.6 H-3: a PIN-bearing command decides its answer in ONE counting transaction for both PINs.
export interface CheckPinHooks<P> {
  // Runs inside the transaction, after the lock re-read and before the match / mismatch branch, on a
  // read-only view (`readOnlyTx`). Its value goes to `onMatch`.
  prepare?(tx: WriterTx): P;
  // prepare ok + mismatch: drafts appended after the counters, then 401.
  onMismatch?(tx: WriterTx): EventDraft[];
  // prepare threw (any PIN): drafts appended after one failure is counted, then the prepare error.
  onPrepareFailed?(tx: WriterTx, error: unknown, matched: boolean): EventDraft[];
}

interface PinLog {
  error(obj: object, msg: string): void;
}

export async function checkPin<T, P = undefined>(
  deps: {
    db: Database.Database;
    writer: Writer;
    directory: () => StaffDirectory;
    clock: Clock;
    config: HubConfig;
    semaphore: Semaphore;
    verify: (pinHash: string, pin: string) => Promise<boolean>;
    log?: PinLog;
    testHooks?: { betweenVerifyAndWriter?: () => Promise<void> };
  },
  o: { staffId: string; pin: string; subject: RateSubject; eventDeviceId: string },
  onMatch: (tx: WriterTx, prepared: P) => T,
  hooks?: CheckPinHooks<P>,
): Promise<T> {
  const branchId = deps.config.provisioned?.branch_id;
  if (branchId === undefined) throw new DomainError('HUB_NOT_PROVISIONED');
  const subjectCode = o.subject.type === 'ip' ? 'IP_LOCKED_OUT' : 'DEVICE_LOCKED_OUT';
  const subjectWindow = deps.config.auth.device_failure_window_ms;
  const openedAt = deps.clock.branchNow();
  const subjectNow = view(readLock(deps.db, branchId, o.subject.type, o.subject.id), openedAt, subjectWindow);
  if (subjectNow.locked && subjectNow.lockedUntil !== null) {
    throw new DomainError(subjectCode, { retry_after_ms: subjectNow.lockedUntil - openedAt });
  }
  const staffNow = view(readLock(deps.db, branchId, 'staff', o.staffId), openedAt, null);
  if (staffNow.locked && staffNow.lockedUntil !== null) {
    throw new DomainError('PIN_LOCKED_OUT', { retry_after_ms: staffNow.lockedUntil - openedAt });
  }
  const staff = deps.directory().get(o.staffId);
  if (staff === undefined) throw new DomainError('STAFF_NOT_FOUND', { staff_id: o.staffId });

  let release: () => void;
  try {
    release = await deps.semaphore.acquire(WAIT_MS);
  } catch (error) {
    if (error instanceof SemaphoreTimeoutError) throw new DomainError('SERVICE_UNAVAILABLE', { retry_after_ms: 1000 });
    throw error;
  }
  let matched = false;
  try {
    matched = await deps.verify(staff.pin_hash, o.pin);
  } finally {
    release();
  }
  await deps.testHooks?.betweenVerifyAndWriter?.();

  let staffReset = false;
  let prepareFailure: { error: unknown } | null = null;
  let outcome: {
    result:
      | { kind: 'mismatch'; attemptsRemaining: number }
      | { kind: 'match'; value: T }
      | { kind: 'prepare_failed'; error: unknown };
  };
  try {
    outcome = deps.writer.run((tx) => {
      const now = deps.clock.branchNow();
      const subject = view(readLock(tx.db, tx.branchId, o.subject.type, o.subject.id), now, subjectWindow);
      if (subject.locked && subject.lockedUntil !== null) {
        throw new DomainError(subjectCode, { retry_after_ms: subject.lockedUntil - now });
      }
      const staffLock = view(readLock(tx.db, tx.branchId, 'staff', o.staffId), now, null);
      if (staffLock.locked && staffLock.lockedUntil !== null) {
        throw new DomainError('PIN_LOCKED_OUT', { retry_after_ms: staffLock.lockedUntil - now });
      }
      const countFailure = (): number => {
        const staffCount = recordFailure(tx, 'staff', o.staffId, now, null, deps.config.auth.pin_max_failures, deps.config.auth.pin_lockout_ms, (count, lockedUntil) => ({
          stream_type: 'staff',
          stream_id: o.staffId,
          event_type: 'StaffPinLockedOut',
          schema_version: 1,
          payload: { staff_id: o.staffId, locked_until: lockedUntil, failed_count: count },
          occurred_at: now,
          actor_id: null,
          device_id: o.eventDeviceId,
        }));
        recordFailure(tx, o.subject.type, o.subject.id, now, subjectWindow, deps.config.auth.device_max_failures, deps.config.auth.pin_lockout_ms, (count, lockedUntil) => ({
          stream_type: 'hub',
          stream_id: o.subject.type === 'ip' ? `ip:${o.subject.id}` : o.subject.id,
          event_type: 'DevicePinLockedOut',
          schema_version: 1,
          payload: { subject_type: o.subject.type, subject_id: o.subject.id, locked_until: lockedUntil, failed_count: count },
          occurred_at: now,
          actor_id: null,
          device_id: o.eventDeviceId,
        }));
        return staffCount;
      };
      let prepared = undefined as P;
      if (hooks?.prepare !== undefined) {
        try {
          prepared = hooks.prepare(readOnlyTx(tx));
        } catch (error) {
          if (error instanceof IdempotentReplay) throw error;
          // Same counter delta for both PINs (01d §3.3 rule 4 (d)); the staff counter is never reset here.
          prepareFailure = { error };
          countFailure();
          const drafts = hooks.onPrepareFailed?.(tx, error, matched) ?? [];
          if (drafts.length > 0) tx.append(drafts);
          return { kind: 'prepare_failed' as const, error };
        }
      }
      if (!matched) {
        const staffCount = countFailure();
        const drafts = hooks?.onMismatch?.(tx) ?? [];
        if (drafts.length > 0) tx.append(drafts);
        return { kind: 'mismatch' as const, attemptsRemaining: Math.max(0, deps.config.auth.pin_max_failures - staffCount) };
      }
      resetStaffCounter(tx, o.staffId);
      staffReset = true;
      return { kind: 'match' as const, value: onMatch(tx, prepared) };
    });
  } catch (error) {
    if (prepareFailure !== null) {
      // BF-2: the counting transaction failed; the answer must not differ by PIN, so the original
      // prepare error is returned (never a 500).
      deps.log?.error({ err: error, phase: 'onPrepareFailed' }, 'checkPin counting transaction failed');
      throw (prepareFailure as { error: unknown }).error;
    }
    if (staffReset) {
      deps.log?.error({ err: error, phase: 'onMatch' }, 'checkPin onMatch failed after the reset');
      try {
        deps.writer.run((tx) => resetStaffCounter(tx, o.staffId));
      } catch (resetError) {
        deps.log?.error({ err: resetError, phase: 'reset' }, 'checkPin counter reset failed');
      }
    }
    throw error;
  }
  if (outcome.result.kind === 'prepare_failed') throw outcome.result.error;
  if (outcome.result.kind === 'mismatch') {
    throw new DomainError('PIN_INVALID', { attempts_remaining: outcome.result.attemptsRemaining });
  }
  return outcome.result.value;
}

function resetStaffCounter(tx: WriterTx, staffId: string): void {
  tx.db
    .prepare(
      `UPDATE auth_lockouts SET failed_count = 0, locked_until = NULL
       WHERE branch_id = ? AND subject_type = 'staff' AND subject_id = ?`,
    )
    .run(tx.branchId, staffId);
}

function recordFailure(
  tx: WriterTx,
  subjectType: 'staff' | 'device' | 'ip',
  subjectId: string,
  now: number,
  windowMs: number | null,
  threshold: number,
  lockMs: number,
  event: (count: number, lockedUntil: number) => Parameters<WriterTx['append']>[0][number],
): number {
  const state = view(readLock(tx.db, tx.branchId, subjectType, subjectId), now, windowMs);
  const count = state.count + 1;
  const lockedUntil = count >= threshold ? now + lockMs : null;
  tx.db
    .prepare(
      `INSERT INTO auth_lockouts (branch_id, subject_type, subject_id, failed_count, window_started_at, locked_until)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (branch_id, subject_type, subject_id) DO UPDATE SET
         failed_count = excluded.failed_count,
         window_started_at = excluded.window_started_at,
         locked_until = excluded.locked_until`,
    )
    .run(tx.branchId, subjectType, subjectId, count, state.windowStarted, lockedUntil);
  if (lockedUntil !== null) tx.append([event(count, lockedUntil)]);
  return count;
}

function view(row: LockRow | undefined, now: number, windowMs: number | null): LockView {
  if (row === undefined) return { count: 0, windowStarted: now, lockedUntil: null, locked: false };
  if (row.locked_until !== null && row.locked_until > now) {
    return { count: row.failed_count, windowStarted: row.window_started_at, lockedUntil: row.locked_until, locked: true };
  }
  const expired = row.locked_until !== null && row.locked_until <= now;
  const windowElapsed = windowMs !== null && now >= row.window_started_at + windowMs;
  if (expired || windowElapsed) return { count: 0, windowStarted: now, lockedUntil: null, locked: false };
  return { count: row.failed_count, windowStarted: row.window_started_at, lockedUntil: null, locked: false };
}

function readLock(db: Database.Database, branchId: string, subjectType: string, subjectId: string): LockRow | undefined {
  return db
    .prepare(
      `SELECT failed_count, window_started_at, locked_until FROM auth_lockouts
       WHERE branch_id = ? AND subject_type = ? AND subject_id = ?`,
    )
    .get(branchId, subjectType, subjectId) as LockRow | undefined;
}
