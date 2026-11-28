import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { T1Request } from './t1-fixture';

// The global setup's test-hub driver (t1-fixture `startT1Driver`): a request file in, an answer file out. Its own
// module (no support imports) so every support file may use it — ⚠️ 05 v1.0.40 DG-6: 02b-support's `shiftOpen`.

let seq = 0;
/** One request to the global setup's T1 driver (t1-fixture `startT1Driver`). */
export async function t1Hub<T>(req: T1Request): Promise<T> {
  const base = (process.env['POS_E2E_HUB'] ?? '').replace(/\.json$/, '');
  const id = `${process.pid}-${++seq}`;
  const done = `${base}.t1-${id}.json`;
  writeFileSync(`${base}.t1-req.json`, JSON.stringify({ ...req, id }));
  for (let i = 0; i < 300; i++) {
    if (existsSync(done)) {
      const res = JSON.parse(readFileSync(done, 'utf8')) as T & { error?: string };
      rmSync(done, { force: true });
      if (res.error !== undefined) throw new Error(res.error);
      return res;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('the e2e hub did not answer the T1 request');
}
