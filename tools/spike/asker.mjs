/* global process */
// 10 §11 spike S2, I-3 question files (HA17-2, HA18-1): a stand-in for `launcher upgrade --ask-dir <folder>`. Asks two
// questions through files, then writes result.json. Started by the Inno Setup script ask.iss without waiting.
//   node asker.mjs <ask dir>
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { until } from './lib.mjs';

const [dir] = process.argv.slice(2);
const id = 'spike-ask-1';
const write = (name, value) => {
  // A9a: write a temp file, then rename (the reader never sees half a file)
  writeFileSync(join(dir, `${name}.tmp`), JSON.stringify(value));
  renameSync(join(dir, `${name}.tmp`), join(dir, name));
};
const questions = [
  { n: 1, id, type: 'choice', text: 'Install build 2?', choices: ['yes', 'no'], default: 'no' },
  { n: 2, id, type: 'text', text: 'Type OLD HUB IS OFF' },
];
const answers = [];
for (const q of questions) {
  write(`question-${q.n}.json`, q);
  writeFileSync(join(dir, 'launcher-alive'), new Date().toISOString());
  const answer = await until(() => {
    const f = join(dir, `answer-${q.n}.json`);
    if (!existsSync(f)) return null;
    try {
      const a = JSON.parse(readFileSync(f, 'utf8'));
      return a.id === id ? a : null; // an answer with another id is ignored
    } catch {
      return null;
    }
  }, 60_000, 100);
  answers.push(answer);
  if (answer === null) break;
}
write('result.json', { ok: answers.every((a) => a !== null), answers });
