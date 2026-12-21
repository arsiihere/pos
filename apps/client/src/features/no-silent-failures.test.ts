// The guard reads the client sources from disk (node:* stays out of the browser code)
/* eslint-disable no-restricted-imports */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2)): "any failed command or request shows a clear message on screen —
// no error may be swallowed silently anywhere in the client". This guard reads every client source file (tests left
// out) and refuses the shapes that drop a COMMAND's answer (the staff api `command(…)`, the queue `enqueue(…)`):
//   (1) a command whose rejection is thrown away: `.command(…).catch(() => undefined | {} | void 0)`;
//   (2) a command fired with `void` and its answer never read: `void x.command(…)` / `void x.enqueue(…)` with no `.then(`.
// `.catch(() => null)` stays allowed: the caller then reads `null` as "no answer" and says so (RiderSettle, use-intake).
// Background reads and stores where silence is by design (draft store writes, queue drain, prefetch, sound, storage)
// are not commands and are not matched here; spec 12 v1.6 lists them.
// ALLOWED: `file: snippet` of a by-design match, with its reason. Empty today.
const ALLOWED: ReadonlyArray<{ file: string; snippet: string; why: string }> = [];

const ROOT = join(__dirname, '..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

/** the file without comments, every run of whitespace one space (a chained call reads as one line) */
const flat = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
    .replace(/\s+/g, ' ');

const SWALLOWED = /\.(?:command|enqueue)\s*(?:<[^>]*>)?\s*\((?:[^;]*?)\)\s*\.catch\(\s*\(\s*\)\s*=>\s*(?:undefined|\{\s*\}|void 0)\s*\)/g;
const VOIDED = /\bvoid\s+[\w.]+\s*\.\s*(?:command|enqueue)\s*(?:<[^>]*>)?\s*\([^;]*;/g;

function offenders(): string[] {
  const out: string[] = [];
  for (const path of sources(ROOT)) {
    const file = relative(ROOT, path);
    const text = flat(readFileSync(path, 'utf8'));
    const hits = [...text.matchAll(SWALLOWED)].map((m) => m[0]);
    for (const m of text.matchAll(VOIDED)) if (!m[0].includes('.then(')) hits.push(m[0]);
    for (const hit of hits) {
      if (ALLOWED.some((a) => a.file === file && hit.includes(a.snippet))) continue;
      out.push(`${file}: ${hit.slice(0, 160)}`);
    }
  }
  return out;
}

describe('[12 v1.6 R3-22 (2)] no command answer is swallowed silently in the client', () => {
  it('no command / enqueue whose failure is thrown away (.catch to nothing, or void with no .then)', () => {
    expect(offenders()).toEqual([]);
  });

  it('the guard sees the shapes it refuses (and lets a read-and-say one pass)', () => {
    const bad = [
      "await shell.enqueue('SubmitOrder', rest, { label }).catch(() => undefined);",
      "void shell.api.command('WithdrawRequest', { alert_id }).catch(() => {});",
      "onSend={(id) => void shell.enqueue('SendHeldOrder', { order_id: id }, meta);",
    ];
    for (const src of bad) {
      const text = flat(src);
      const hit = SWALLOWED.test(text) || [...text.matchAll(VOIDED)].some((m) => !m[0].includes('.then('));
      SWALLOWED.lastIndex = 0;
      expect(hit, src).toBe(true);
    }
    const fine = "const r = await shell.api.command('WithdrawRequest', { alert_id }).catch(() => null); if (r === null || !r.ok) toast();";
    expect(SWALLOWED.test(flat(fine))).toBe(false);
    SWALLOWED.lastIndex = 0;
  });
});
