/* global process */
// 10 §11 spike S2 / S3: one table of every spike-results/<id>.json, printed to the job log, written to
// spike-results/summary.md and to the GitHub job summary.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'spike-results';
const rows = existsSync(dir)
  ? readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => {
        try {
          return JSON.parse(readFileSync(join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
        } catch (error) {
          return { id: f, status: 'FAIL', detail: `unreadable result file: ${error.message}` };
        }
      })
      .filter((r) => typeof r.status === 'string')
  : [];
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
const md = ['| Check | Result | Detail |', '|---|---|---|', ...rows.map((r) => `| ${cell(r.id)} | ${r.status} | ${cell(r.detail)} |`)].join('\n');
const counts = ['PASS', 'FAIL', 'SKIP'].map((s) => `${s} ${rows.filter((r) => r.status === s).length}`).join(', ');
const text = `## Windows spike S2 / S3 (${counts})\n\n${md}\n`;
process.stdout.write(`${text}\n`);
for (const r of rows) process.stdout.write(`SPIKE ${r.id} ${r.status} ${cell(r.detail)}\n`);
if (existsSync(dir)) writeFileSync(join(dir, 'summary.md'), text);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
