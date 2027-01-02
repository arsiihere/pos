#!/usr/bin/env node
/* global process, console */
// Owner 2026-12-08 (CI speed): split the lane e2e set into N shards by MEASURED time per spec file, not by file order
// (Playwright's --shard cut by order and gave one shard 17 min, another 6). Prints the spec files for shard i (1-based).
// Usage: node tools/ci/e2e-shard.mjs <project> <n> <i>   (run from the repo root or apps/client)
//        node tools/ci/e2e-shard.mjs <project> <n> <i> audit   → "1" when this shard also runs the owner layout audit
// Owner 2026-12-14 (07 v0.9.7 §21): the owner layout audit (apps/client/playwright.owner-audit.config.ts, its own config and
// viewports) is one more item of the kiosk set, placed by its measured time like a file; the shard that gets it runs it
// after its spec files (no new job). Its timing key is "owner-audit" (60 s until measured).
// Timings: tools/ci/e2e-timings.json (seconds per file per project, from a CI run). A file with no timing counts 30 s (3 s if it was
// timed only on the other project, i.e. it skips here).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [project, nArg, iArg, mode] = process.argv.slice(2);
const n = Number(nArg), i = Number(iArg);
if (!project || !(n >= 1) || !(i >= 1 && i <= n)) { console.error('usage: e2e-shard.mjs <project> <n> <i>'); process.exit(2); }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SET = ['02b-', 't1-', '03b-', '05-', '02-golden', 'smoke', '02a-map', '02a-offline', '07-', '08-', '12-', '12r-', '14-', '15-', '17-', '02q-', '20-', '20b-']; // the lane pre-push set (CLAUDE.md; 02a-offline: lead ruling 2026-12-08, green 10× fresh hub; 07-: owner G-9 2026-12-12; 12-: delivery e2e, owner 2026-12-20; 12r-: the rider app's counter screens, 12r-plan 1.11, `12-` does not match `12r-`; 08-: the Inventory screen, 08 v1.4.4 test #42; 20b-: the order settings, spec 23)
const files = readdirSync(join(root, 'apps/client/e2e'))
  // t1-dayclose: playwright.config.ts ignores it (its own job, playwright.dayclose.config.ts) — never a phantom 30 s here
  .filter((f) => f.endsWith('.spec.ts') && SET.some((p) => f.startsWith(p)) && f !== 't1-dayclose.spec.ts')
  .sort();
const all = JSON.parse(readFileSync(join(root, 'tools/ci/e2e-timings.json'), 'utf8'));
const timings = all[project] ?? {};
// a file timed on another project but not this one skips here (e.g. the 05- desk specs on the tablet): ~3 s
const elsewhere = (f) => Object.entries(all).some(([p, t]) => p !== project && f in t);
const AUDIT = 'owner-audit';
const cost = (f) => timings[f] ?? (f === AUDIT ? 60 : elsewhere(f) ? 3 : 30);
const items = project === 'kiosk' ? [...files, AUDIT] : files;
// longest first into the lightest bin (LPT); ties by name so every shard computes the same split
const bins = Array.from({ length: n }, () => ({ t: 0, f: [] }));
for (const f of [...items].sort((a, b) => cost(b) - cost(a) || a.localeCompare(b))) {
  const bin = bins.reduce((m, b) => (b.t < m.t ? b : m));
  bin.t += cost(f); bin.f.push(f);
}
if (mode === 'audit') {
  process.stdout.write(bins[i - 1].f.includes(AUDIT) ? '1\n' : '\n');
  process.exit(0);
}
process.stdout.write(bins[i - 1].f.filter((f) => f !== AUDIT).map((f) => `e2e/${f}`).join(' ') + '\n');
console.error(`[e2e-shard] ${project} ${i}/${n}: ${bins[i - 1].f.length} files, ~${Math.round(bins[i - 1].t / 60)} min of tests`);
