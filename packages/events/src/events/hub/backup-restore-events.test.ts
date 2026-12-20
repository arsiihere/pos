// 10 Hub Appliance v0.19 §5, A21, A24-S S4, A24e (Foundation v1.21 E-1): the six hub events of backup, restore
// and (P2, declared only) update. All on stream `hub`, stream id = the branch id (HA16-8). Strict payloads.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BackupCompletedPayload,
  BackupFailedPayload,
  HubRestoredPayload,
  HubUpdateRolledBackPayload,
  HubUpdatedPayload,
  RestoreConfirmedPayload,
  latestVersion,
  parseEvent,
  payloadSchema,
} from '../../index.js';

const TYPES = ['BackupCompleted', 'BackupFailed', 'HubRestored', 'RestoreConfirmed', 'HubUpdated', 'HubUpdateRolledBack'] as const;

type Fixture = { branch_id: string; stream_type: string; stream_id: string; event_type: string; schema_version: number; payload: Record<string, unknown> };
function fixture(type: string, kind: 'v1' | 'latest' = 'v1'): Fixture {
  return JSON.parse(readFileSync(new URL(`../../../fixtures/${type}.${kind}.json`, import.meta.url), 'utf8')) as Fixture;
}
const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => schema.safeParse(v).success;

const completed = { destination: 'local', file: 'pos-01J00000000000000000000003-20261218-2315.sqlite.enc', max_seq: 4210, bytes: 1_048_576 };
const series = { max: 1234, floor: null };
const prior = { sale: series, credit: { max: null, floor: 9_999 }, unread: [] as string[] };
const restored = { restore_id: '01J00000000000000000000050', source: 'pair', hold: true, restored_max_seq: 4210, backup_at: 1_766_000_000_000, prior };
const confirmed = { by: '01J00000000000000000000009', floors: { sale: 41_233, credit: 39_999 }, jump: 30_000 };

describe('[10 §5, F E-1] hub backup and restore events v1', () => {
  it('[10 §5] each event has one v1 fixture on stream hub with stream id = branch id; registered at v1; parses unchanged', () => {
    for (const type of TYPES) {
      const f = fixture(type);
      expect(f.stream_type, type).toBe('hub');
      expect(f.stream_id, type).toBe(f.branch_id);
      expect(f.event_type, type).toBe(type);
      expect(f.schema_version, type).toBe(1);
      expect(latestVersion(type), type).toBe(1);
      expect(payloadSchema(type, 1).parse(f.payload), type).toEqual(f.payload);
      expect(parseEvent(JSON.parse(JSON.stringify(f))), type).toEqual(f);
      expect(fixture(type, 'latest'), type).toEqual(f);
    }
  });

  it('[10 A21, A22] BackupCompleted { destination, file, max_seq, bytes }: destination local | usb; the pair\'s DB file name; strict', () => {
    expect(ok(BackupCompletedPayload, completed)).toBe(true);
    expect(ok(BackupCompletedPayload, { ...completed, destination: 'usb' })).toBe(true);
    for (const destination of ['cloud', 'USB', '']) expect(ok(BackupCompletedPayload, { ...completed, destination }), destination).toBe(false);
    for (const file of ['', 'C:\\ProgramData\\PosHub\\backups\\pos-B-20261218-2315.sqlite.enc', 'pos-B-20261218-2315.config.enc', 'pos-B-2026-12-18.sqlite.enc'])
      expect(ok(BackupCompletedPayload, { ...completed, file }), file).toBe(false);
    for (const [key, value] of [['max_seq', 0], ['max_seq', 1.5], ['bytes', 0], ['bytes', -1]] as const)
      expect(ok(BackupCompletedPayload, { ...completed, [key]: value }), `${key} ${value}`).toBe(false);
    expect(ok(BackupCompletedPayload, { ...completed, sha256: 'x' })).toBe(false);
    for (const key of Object.keys(completed)) {
      const missing: Record<string, unknown> = { ...completed };
      delete missing[key];
      expect(ok(BackupCompletedPayload, missing), key).toBe(false);
    }
  });

  it('[10 v0.23 BR-35, R2-2] BackupCompleted may carry flush: \'failed\' (a verified, renamed pair whose flush failed); optional, nothing else', () => {
    expect(ok(BackupCompletedPayload, { ...completed, destination: 'usb', flush: 'failed' })).toBe(true);
    expect(ok(BackupCompletedPayload, { ...completed, destination: 'usb' })).toBe(true);
    for (const flush of ['ok', '', 'FAILED', true, null]) expect(ok(BackupCompletedPayload, { ...completed, destination: 'usb', flush }), String(flush)).toBe(false);
  });

  it('[10 A21, A22] BackupFailed { destination, reason }: reason a non-empty text (e.g. usb not_found); strict', () => {
    expect(ok(BackupFailedPayload, { destination: 'usb', reason: 'not_found' })).toBe(true);
    expect(ok(BackupFailedPayload, { destination: 'local', reason: 'ENOSPC' })).toBe(true);
    expect(ok(BackupFailedPayload, { destination: 'usb', reason: '' })).toBe(false);
    expect(ok(BackupFailedPayload, { destination: 'nas', reason: 'x' })).toBe(false);
    expect(ok(BackupFailedPayload, { destination: 'usb' })).toBe(false);
    expect(ok(BackupFailedPayload, { destination: 'usb', reason: 'x', file: 'f' })).toBe(false);
  });

  it('[10 §5, A24-S S4] HubRestored: source pair | pre_migrate; prior = per series { max, floor } (null = none) + unread; strict at every level', () => {
    expect(ok(HubRestoredPayload, restored)).toBe(true);
    expect(ok(HubRestoredPayload, { ...restored, source: 'pre_migrate', hold: false })).toBe(true);
    expect(ok(HubRestoredPayload, { ...restored, prior: { ...prior, unread: ['data-01J00000000000000000000060'] } })).toBe(true);
    expect(ok(HubRestoredPayload, { ...restored, prior: { sale: { max: null, floor: null }, credit: { max: null, floor: null }, unread: [] } })).toBe(true);
    for (const source of ['use_folder', 'undo', '']) expect(ok(HubRestoredPayload, { ...restored, source }), source).toBe(false);
    expect(ok(HubRestoredPayload, { ...restored, hold: 'true' })).toBe(false);
    for (const [key, value] of [['restored_max_seq', 0], ['backup_at', 1.5], ['restore_id', '']] as const)
      expect(ok(HubRestoredPayload, { ...restored, [key]: value }), `${key} ${value}`).toBe(false);
    // prior: both series, the unread list, nothing else
    const bad: unknown[] = [
      { credit: prior.credit, unread: [] },
      { sale: series, credit: prior.credit },
      { ...prior, unread: [''] },
      { ...prior, unread: 'data' },
      { ...prior, fiscal: series },
      { ...prior, sale: { max: 1234 } },
      { ...prior, sale: { ...series, at: 1 } },
      { ...prior, sale: { max: 0, floor: null } },
      { ...prior, sale: { max: 1.5, floor: null } },
      { ...prior, sale: { max: null, floor: -1 } },
    ];
    for (const p of bad) expect(ok(HubRestoredPayload, { ...restored, prior: p }), JSON.stringify(p)).toBe(false);
    expect(ok(HubRestoredPayload, { ...restored, mode: 'pair' })).toBe(false);
  });

  it('[10 A24e] RestoreConfirmed { by, floors: { sale, credit }, jump }: jump at least 10 000; strict', () => {
    expect(ok(RestoreConfirmedPayload, confirmed)).toBe(true);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, jump: 10_000 })).toBe(true);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, jump: 9_999 })).toBe(false);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, jump: 10_000.5 })).toBe(false);
    const missingJump: Record<string, unknown> = { ...confirmed };
    delete missingJump.jump;
    expect(ok(RestoreConfirmedPayload, missingJump)).toBe(false);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, by: '' })).toBe(false);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, by: null })).toBe(false);
    for (const floors of [{ sale: 1 }, { sale: 1, credit: -1 }, { sale: 1.5, credit: 1 }, { sale: 1, credit: 1, fiscal: 1 }, { sale: null, credit: 1 }])
      expect(ok(RestoreConfirmedPayload, { ...confirmed, floors }), JSON.stringify(floors)).toBe(false);
    expect(ok(RestoreConfirmedPayload, { ...confirmed, reason: 'restore' })).toBe(false);
  });

  it('[10 §5, P2] HubUpdated { from, to, build } and HubUpdateRolledBack { from, to, reason } are declared, strict', () => {
    const updated = { from: '1.4.0', to: '1.5.0', build: '20261218.1' };
    expect(ok(HubUpdatedPayload, updated)).toBe(true);
    expect(ok(HubUpdatedPayload, { ...updated, build: '' })).toBe(false);
    expect(ok(HubUpdatedPayload, { ...updated, reason: 'x' })).toBe(false);
    const rolledBack = { from: '1.5.0', to: '1.4.0', reason: 'health_check_failed' };
    expect(ok(HubUpdateRolledBackPayload, rolledBack)).toBe(true);
    expect(ok(HubUpdateRolledBackPayload, { ...rolledBack, reason: '' })).toBe(false);
    expect(ok(HubUpdateRolledBackPayload, { ...rolledBack, build: 'x' })).toBe(false);
    for (const key of ['from', 'to']) {
      const missing: Record<string, unknown> = { ...rolledBack };
      delete missing[key];
      expect(ok(HubUpdateRolledBackPayload, missing), key).toBe(false);
    }
  });
});
