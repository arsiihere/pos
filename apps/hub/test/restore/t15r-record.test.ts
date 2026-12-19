/// <reference types="node" />
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { appendRestoreRecord, readRestoreRecord, RESTORES_FILE } from '../../src/restore/record';

// 10 v0.22 BR-18 (R1-2): the PC restore record `<home>/restores.json` — read, damaged, append.
let home: string;
const host = new FakeHost();
const T = Date.UTC(2026, 11, 19, 12, 0, 0);
const entry = (id: string, sale: number, credit = 0) => ({ restore_id: id, backup_at: T - 1, floors: { sale, credit }, at: T });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'pos-br18-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('[10 v0.22 BR-18] readRestoreRecord', () => {
  it('absent → no floors, not damaged', () => {
    expect(readRestoreRecord(home)).toEqual({ entries: [], floors: null, damaged: false, latest_at: null });
  });

  it('every recorded floor counts: the highest per series', () => {
    writeFileSync(join(home, RESTORES_FILE), JSON.stringify([entry('a', 10_002, 4), entry('b', 9_000, 9_999)]));
    expect(readRestoreRecord(home)).toMatchObject({ floors: { sale: 10_002, credit: 9_999 }, damaged: false });
  });

  it('cut or bad JSON / wrong shape → damaged; the floors that parse still count', () => {
    writeFileSync(join(home, RESTORES_FILE), '[{"restore_id":"a","floors":{"sale":10002,"credit":4}},{"restore_id":"b","floors":{"sale":3000');
    expect(readRestoreRecord(home)).toMatchObject({ floors: { sale: 10_002, credit: 4 }, damaged: true });
    writeFileSync(join(home, RESTORES_FILE), '{"not":"a list"}');
    expect(readRestoreRecord(home)).toMatchObject({ floors: null, damaged: true });
    writeFileSync(join(home, RESTORES_FILE), '');
    expect(readRestoreRecord(home)).toMatchObject({ damaged: true });
  });

  it('a renamed .bad-<time> file still counts (not damaged any more)', () => {
    writeFileSync(join(home, `${RESTORES_FILE}.bad-20261219T120000000Z`), '[{"floors":{"sale":55000,"credit":1}');
    writeFileSync(join(home, RESTORES_FILE), JSON.stringify([entry('a', 10_002)]));
    expect(readRestoreRecord(home)).toMatchObject({ floors: { sale: 55_000, credit: 1 }, damaged: false });
  });
});

describe('[10 v0.23 BR-34] readRestoreRecord: the newest `at` of every file (a time the Confirm counts from)', () => {
  it('the newest entry `at`; from a damaged file and a .bad-<time> file the `at` values that parse (never `backup_at`)', () => {
    writeFileSync(join(home, RESTORES_FILE), JSON.stringify([{ ...entry('a', 1), at: T - 5 }, { ...entry('b', 2), at: T + 7 }]));
    expect(readRestoreRecord(home).latest_at).toBe(T + 7);
    writeFileSync(join(home, RESTORES_FILE), `[{"restore_id":"a","backup_at":${T + 999},"floors":{"sale":1,"credit":0},"at":${T + 3}},{"restore_id":"b","at":`);
    writeFileSync(join(home, `${RESTORES_FILE}.bad-20261219T120000000Z`), `[{"floors":{"sale":5,"credit":1},"at":${T + 11}`);
    expect(readRestoreRecord(home)).toMatchObject({ damaged: true, latest_at: T + 11 });
    rmSync(join(home, `${RESTORES_FILE}.bad-20261219T120000000Z`));
    expect(readRestoreRecord(home).latest_at).toBe(T + 3);
  });
});

describe('[10 v0.22 BR-18] appendRestoreRecord (A9a write)', () => {
  it('creates the file, then appends', () => {
    appendRestoreRecord(home, entry('a', 10_002), { host, now: () => T });
    appendRestoreRecord(home, entry('b', 20_001), { host, now: () => T });
    expect(JSON.parse(readFileSync(join(home, RESTORES_FILE), 'utf8'))).toEqual([entry('a', 10_002), entry('b', 20_001)]);
    expect(readdirSync(home)).toEqual([RESTORES_FILE]); // no temp left
  });

  it('over a damaged file: renamed .bad-<time> first, then a new file with the new entry', () => {
    writeFileSync(join(home, RESTORES_FILE), '[{"floors":{"sale":55000');
    appendRestoreRecord(home, entry('b', 65_000), { host, now: () => T });
    expect(readdirSync(home).sort()).toEqual([RESTORES_FILE, `${RESTORES_FILE}.bad-20261219T120000000Z`]);
    expect(JSON.parse(readFileSync(join(home, RESTORES_FILE), 'utf8'))).toEqual([entry('b', 65_000)]);
    expect(readRestoreRecord(home)).toMatchObject({ floors: { sale: 65_000 }, damaged: false });
  });
});
