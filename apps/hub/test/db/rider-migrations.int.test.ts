import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';

// 12r v0.9 §5 migrations (a) and (b1) on a hub that already has data.
const ALL = fileURLToPath(new URL('../../src/db/migrations/', import.meta.url));
const T = 1_798_500_000_000;
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

async function hubAt53(): Promise<Database.Database> {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  dirs.push(dir);
  for (const f of readdirSync(ALL)) if (Number(f.slice(0, 4)) <= 53) cpSync(join(ALL, f), join(dir, f));
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  await runMigrations(db, { dir, clock: fixedClock(T) });
  return db;
}

describe('hub migrations 0054_rider_device and 0055_rider_outcomes', () => {
  it('[12r R13, R12] every device, profile, pairing request, release and staging survives; rider is accepted, nonsense is not', async () => {
    const db = await hubAt53();
    db.exec(`
      INSERT INTO devices (device_id, branch_id, token_hash, device_name, device_type, station_id, owner_staff_id, paired_at, paired_by, point_id, lane_label)
        VALUES ('D1','B','h1','Kiosk','cashier_kiosk',NULL,NULL,1,'S',NULL,'L'), ('D2','B','h2','Grill','kds','ST',NULL,2,'S',NULL,NULL), ('D3','B','h3','Ali','phone',NULL,'S1',3,'S',NULL,NULL);
      INSERT INTO device_profiles VALUES ('D1','everyone','["desk"]',1,0), ('D3','listed','["alerts"]',4,1);
      INSERT INTO device_people VALUES ('D3','S1');
      INSERT INTO pair_requests (request_id, branch_id, poll_secret_hash, display_code, device_name, requester_ip, created_at, expires_at, hardware_hint)
        VALUES ('R1','B','p','ABC123','New','10.0.0.9',1,9,'tablet'), ('R2','B','p','ABC124','Old','10.0.0.9',1,9,NULL);
      INSERT INTO app_releases VALUES (7,'1.7','s7',NULL,1), (8,'1.8','s8','D3',2);`);
    const read = () => ['devices', 'device_profiles', 'device_people', 'pair_requests'].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all());
    const before = read();
    expect((await runMigrations(db, { dir: ALL, clock: fixedClock(T) })).applied.slice(0, 2)).toEqual(['0054_rider_device.sql', '0055_rider_outcomes.sql']);
    expect(read()).toEqual(before);
    expect(db.prepare('SELECT app, version_code, staged_device_id FROM app_releases ORDER BY 2').all()).toEqual([
      { app: 'staff', version_code: 7, staged_device_id: null },
      { app: 'staff', version_code: 8, staged_device_id: 'D3' },
    ]);
    const add = (type: string) => db.prepare("INSERT INTO devices (device_id, branch_id, token_hash, device_name, device_type, paired_at, paired_by) VALUES (?, 'B', ?, 'x', ?, 1, 'S')").run(type, type, type);
    expect(() => add('rider')).not.toThrow();
    expect(() => add('fridge')).toThrow(/CHECK/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'pair_requests_pending'").get()).toBeDefined();
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('[12r §5 b1] delivery texts are kept, bag_note is new, and the delivery projection folds again', async () => {
    const db = await hubAt53();
    db.exec("INSERT INTO delivery_texts VALUES ('O1','address_text','Flat 5'), ('C1','came_back_note','gate shut'); INSERT INTO projection_checkpoints (projection, branch_id, last_seq) VALUES ('delivery','B',5), ('customers','B',5);");
    await runMigrations(db, { dir: ALL, clock: fixedClock(T) });
    expect(db.prepare('SELECT * FROM delivery_texts ORDER BY 1').all()).toEqual([
      { subject_id: 'C1', field: 'came_back_note', text: 'gate shut' },
      { subject_id: 'O1', field: 'address_text', text: 'Flat 5' },
    ]);
    expect(() => db.exec("INSERT INTO delivery_texts VALUES ('O1','bag_note','rider says he lost it')")).not.toThrow();
    expect(db.prepare('SELECT projection FROM projection_checkpoints').pluck().all()).toEqual(['customers']);
  });
});
