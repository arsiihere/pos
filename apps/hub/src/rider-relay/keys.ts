import type { RelayDevice } from '@pos/events';
import type Database from 'better-sqlite3';
import { sha256hex } from '../lib/hash.js';
import type { IdGen } from '../lib/ids.js';
import type { SecretGen } from '../lib/secrets.js';
import { branchConfig } from '../sync/branch-config-holder.js';

// 12r v0.10 RL-3, RL-4: a rider phone's relay key and token, made at its sign-in on the Wi-Fi. The hub keeps the newest
// key and the last one used; the token only as its hash. Neither is ever logged (§7).

const REVOKED_KEPT_MS = 24 * 3_600_000; // RL-4: long enough for the phone to hear of the revoke

/** RL-8: `delivery.rider_online_enabled` of the branch snapshot; absent = off. Null before the first config. */
export function riderOnline(): boolean | null {
  const config = branchConfig();
  return config === null ? null : config.delivery?.rider_online_enabled === true;
}

/** Runs in the sign-in's own transaction. */
export function makeRelayKey(db: Database.Database, deps: { ids: IdGen; secrets: SecretGen }, deviceId: string, now: number): { token: string; key_id: string; key: string } {
  // Two rows here mean that the newer one was never used: its first use would have deleted the other (noteKeyUsed).
  const kept = db.prepare('SELECT key_id FROM rider_relay_keys WHERE device_id = ? ORDER BY rowid DESC').pluck().all(deviceId) as string[];
  if (kept.length > 1) db.prepare('DELETE FROM rider_relay_keys WHERE device_id = ? AND key_id = ?').run(deviceId, kept[0]);
  const made = { token: deps.secrets.token256(), key_id: deps.ids.next(), key: deps.secrets.bytes(32) };
  db.prepare('INSERT INTO rider_relay_keys (device_id, key_id, key, token_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(deviceId, made.key_id, made.key, sha256hex(made.token), now);
  return { ...made, key: made.key.toString('base64') };
}

export function relayKey(db: Database.Database, deviceId: string, keyId: string): Buffer | undefined {
  return db.prepare('SELECT key FROM rider_relay_keys WHERE device_id = ? AND key_id = ?').pluck().get(deviceId, keyId) as Buffer | undefined;
}

/** A message opened with this key: when it is the newest, the older one is of no use any more. */
export function noteKeyUsed(db: Database.Database, deviceId: string, keyId: string): void {
  db.prepare(
    `DELETE FROM rider_relay_keys
      WHERE device_id = @device AND rowid < (SELECT rowid FROM rider_relay_keys WHERE device_id = @device AND key_id = @key)`,
  ).run({ device: deviceId, key: keyId });
}

/** RL-4: the full token list; the keys of a phone revoked 24 h ago are deleted first. */
export function relayDevices(db: Database.Database, now: number): RelayDevice[] {
  db.prepare('DELETE FROM rider_relay_keys WHERE device_id IN (SELECT device_id FROM devices WHERE revoked_at <= ?)').run(now - REVOKED_KEPT_MS);
  return db.prepare('SELECT device_id, token_hash FROM rider_relay_keys ORDER BY rowid').all() as RelayDevice[];
}
