// @vitest-environment node
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readJsonDone, writeJsonAtomic } from '../e2e/ipc';

// QA round 4 A-1 (owner 2026-11-29 QA-R4): the e2e drivers answer through files; a reader that saw a half-written file
// failed CI with "Unexpected end of JSON input". The writer renames a complete temp file into place; the reader retries.
describe('e2e file IPC', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pos-ipc-'));

  it('writes through a temp file and a rename, leaving no temp file behind', () => {
    const path = join(dir, 'a.json');
    writeJsonAtomic(path, { ok: 1 });
    expect(existsSync(path)).toBe(true);
    expect(readdirSync(dir).filter((f) => f.includes('.tmp'))).toEqual([]);
  });

  it('a partial JSON file is not read as done: the reader waits until it is whole', async () => {
    const path = join(dir, 'b.json');
    writeFileSync(path, '{"now": 12');
    setTimeout(() => writeFileSync(path, '{"now": 1234}'), 150);
    await expect(readJsonDone<{ now: number }>(path, { tries: 30, everyMs: 20 })).resolves.toEqual({ now: 1234 });
    expect(existsSync(path)).toBe(false);
  });

  it('a missing file stays undefined after the tries', async () => {
    await expect(readJsonDone(join(dir, 'none.json'), { tries: 3, everyMs: 5 })).resolves.toBeUndefined();
  });
});
