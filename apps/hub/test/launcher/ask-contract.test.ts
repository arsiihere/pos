/// <reference types="node" />
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { folderAsker } from '../../src/launcher/ask';
import { consoleAsk, folderAsk } from '../../src/lib/ask';
import { tempHome, WALL } from './fixtures';
import { keyOf } from './upgrade-fixtures';

// 10 §6.4 I-3 (HA17-2, HA18-1, HA18-6), status AD-8: one question-file format for both writers — the launcher
// (`src/launcher/ask.ts`, Node builtins only) and the hub (`src/lib/ask.ts`, a child `restore --ask-dir`). Same
// `question-<n>.json` { n, id = <key>-<random>, type, text, choices?: [{ value, text }], default? }, `n` counted across
// both, `answer-<n>.json` { id, value }, a `secret` answer deleted, a `choice` value outside the choices ignored. Only the
// lock holder writes `launcher-alive` ({ n, at }) and `result.json`: a child given `--lock` writes neither.

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function world() {
  const dir = join(tempHome(cleanups), 'run');
  let mono = 0;
  const answers: Record<string, string> = {};
  const seen: Array<Record<string, unknown>> = [];
  const installer = (): void => {
    writeFileSync(join(dir, 'alive'), String(mono));
    for (const name of readdirSync(dir)) {
      const m = /^question-(\d+)\.json$/.exec(name);
      if (m === null || existsSync(join(dir, `answer-${m[1]}.json`))) continue;
      const q = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
      if (seen.some((s) => s.n === q.n)) continue; // answered once (a deleted secret is not written again)
      seen.push(q);
      const value = answers[keyOf(q)];
      if (value !== undefined) writeFileSync(join(dir, `answer-${m[1]}.json`), JSON.stringify({ id: q.id, value }));
    }
  };
  const sleep = async (ms: number): Promise<void> => {
    mono += ms;
    installer();
    await new Promise((r) => setImmediate(r));
  };
  let ids = 0;
  const launcher = folderAsker({ dir, host: new FakeHost(), monoNow: () => mono, wallNow: () => WALL + mono, sleep, newId: () => `l${++ids}`, log: () => undefined, every: () => () => undefined });
  const hub = (isLockHolder: boolean, every?: (ms: number, fn: () => void) => () => void) =>
    folderAsk({ dir, host: new FakeHost(), monoNow: () => mono, wallNow: () => WALL + mono, sleep, isLockHolder, every: every ?? (() => () => undefined) });
  return { dir, answers, seen, launcher, hub, now: () => WALL + mono, advance: (ms: number) => (mono += ms) };
}

describe('[10 I-3, AD-8] one question-file format (launcher and hub)', () => {
  it('n is counted across the launcher and a child restore; the hub writes the launcher’s shape (id = <key>-<random>, choices [{ value, text }])', async () => {
    const w = world();
    Object.assign(w.answers, { go_back: 'yes', pick: 'b', key: 'K-1' });
    expect(await w.launcher.ask({ key: 'go_back', type: 'choice', text: 'Go back?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'yes' })).toBe('yes');
    const child = w.hub(false);
    expect(await child.ask({ key: 'pick', type: 'choice', text: 'Pick', choices: [{ value: 'a', text: 'A' }, { value: 'b', text: 'B' }], default: 'a' })).toBe('b');
    expect(await child.ask({ key: 'key', type: 'secret', text: 'The key' })).toBe('K-1');
    expect(await w.launcher.ask({ key: 'go_back', type: 'choice', text: 'Again?', choices: [{ value: 'yes', text: 'Yes' }] })).toBe('yes');
    expect(w.seen.map((q) => [q.n, keyOf(q)])).toEqual([
      [1, 'go_back'],
      [2, 'pick'],
      [3, 'key'],
      [4, 'go_back'],
    ]);
    const hubQ = w.seen[1]!;
    expect(Object.keys(hubQ).sort()).toEqual(['choices', 'default', 'id', 'n', 'text', 'type']);
    expect(hubQ).toMatchObject({ n: 2, type: 'choice', text: 'Pick', choices: [{ value: 'a', text: 'A' }, { value: 'b', text: 'B' }], default: 'a' });
    expect(String(hubQ.id)).toMatch(/^pick-[0-9a-z]+$/);
    expect(existsSync(join(w.dir, 'answer-3.json'))).toBe(false); // the secret, deleted once read
    expect(existsSync(join(w.dir, 'answer-2.json'))).toBe(true);
  });

  it('the hub ignores a choice value outside the choices and an answer with another id (it waits for a valid one)', async () => {
    const w = world();
    const child = w.hub(false);
    writeFileSync(join(w.dir, 'answer-1.json'), JSON.stringify({ id: 'pick-other', value: 'a' }));
    const pending = child.ask({ key: 'pick', type: 'choice', text: 'Pick', choices: [{ value: 'a', text: 'A' }] });
    await new Promise((r) => setImmediate(r));
    const q = JSON.parse(readFileSync(join(w.dir, 'question-1.json'), 'utf8')) as { id: string };
    writeFileSync(join(w.dir, 'answer-1.json'), JSON.stringify({ id: q.id, value: 'zzz' }));
    await new Promise((r) => setTimeout(r, 450));
    writeFileSync(join(w.dir, 'answer-1.json'), JSON.stringify({ id: q.id, value: 'a' }));
    expect(await pending).toBe('a');
  });

  it('launcher-alive and result.json: only the lock holder writes them; a child given --lock writes neither (HA18-1, HA18-6)', async () => {
    const w = world();
    w.answers.ok = 'yes';
    const beats: Array<() => void> = [];
    const child = w.hub(false, (_ms, fn) => (beats.push(fn), () => undefined));
    await child.ask({ key: 'ok', type: 'text', text: 'ok?' });
    w.advance(30_000);
    for (const b of beats) b();
    child.result({ ok: true, outcome: 'done', text: 'done' });
    child.close();
    expect(existsSync(join(w.dir, 'launcher-alive'))).toBe(false);
    expect(existsSync(join(w.dir, 'result.json'))).toBe(false);

    const t0 = w.now();
    const holder = w.hub(true, (ms, fn) => {
      expect(ms).toBe(5_000);
      beats.push(fn);
      return () => undefined;
    });
    const first = JSON.parse(readFileSync(join(w.dir, 'launcher-alive'), 'utf8')) as { n: number; at: number };
    expect(first).toEqual({ n: 1, at: t0 });
    w.advance(5_000);
    for (const b of beats) b();
    expect(JSON.parse(readFileSync(join(w.dir, 'launcher-alive'), 'utf8'))).toEqual({ n: 2, at: t0 + 5_000 });
    holder.result({ ok: true, outcome: 'restored', text: 'done' });
    expect(JSON.parse(readFileSync(join(w.dir, 'result.json'), 'utf8'))).toEqual({ ok: true, outcome: 'restored', text: 'done', at: t0 + 5_000 });
    holder.close();
  });

  it('console front end: the choices by value, the default on an empty line', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let shown = '';
    output.on('data', (c) => (shown += String(c)));
    const ask = consoleAsk({ input, output });
    input.write('\n');
    expect(await ask.ask({ key: 'go', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'no' })).toBe('no');
    expect(shown).toBe('Go? [yes/no] (no): ');
    ask.close();
  });
});
