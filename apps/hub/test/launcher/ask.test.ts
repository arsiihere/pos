/// <reference types="node" />
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { ALIVE_TIMEOUT_MS, folderAsker, LAUNCHER_ALIVE_MS, InstallerGone, nextQuestionNumber, type AskDeps } from '../../src/launcher/ask';
import { tempHome, WALL } from './fixtures';

// 10 §6.4 I-3 (HA17-2, HA18-1, HA18-6, HA18-7): the launcher's side of the question files. `question-<n>.json`
// { n, id, type, text, choices?, default? } with n = 1 + the highest already in the folder; the answer
// `answer-<n>.json` { id, value } repeats `id` (another id is ignored); a `secret` answer is deleted once read;
// the installer's `alive` watched by change on the monotonic clock (60 s → the default, or InstallerGone);
// `launcher-alive` written by the launcher; `result.json`. T25's question-type rows. No timing asserts: a fake clock.

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function setup(o: { answer?: (q: Record<string, unknown>) => unknown; alive?: boolean } = {}) {
  const dir = join(tempHome(cleanups), 'run');
  let mono = 0;
  let aliveN = 0;
  const seen: Array<Record<string, unknown>> = [];
  const installer = (): void => {
    if (o.alive !== false) writeFileSync(join(dir, 'alive'), String(++aliveN));
    for (const name of readdirSync(dir)) {
      const m = /^question-(\d+)\.json$/.exec(name);
      if (m === null || existsSync(join(dir, `answer-${m[1]}.json`))) continue;
      const q = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
      if (!seen.some((s) => s.n === q.n)) seen.push(q);
      const value = o.answer?.(q);
      if (value !== undefined) writeFileSync(join(dir, `answer-${m[1]}.json`), JSON.stringify(value));
    }
  };
  let ids = 0;
  const deps: AskDeps = {
    dir,
    host: new FakeHost(),
    monoNow: () => mono,
    wallNow: () => WALL + mono,
    sleep: async (ms) => {
      mono += ms;
      installer();
    },
    newId: () => `id${++ids}`,
    log: () => undefined,
    every: () => () => undefined,
  };
  return { dir, deps, seen, advance: (ms: number) => (mono += ms) };
}

describe('[10 I-3] question files (launcher side)', () => {
  it('n = 1 + the highest question already in the folder (a child restore and upgrade never reuse a number, HA18-1)', () => {
    const { dir } = setup();
    expect(nextQuestionNumber(dir)).toBe(1);
    writeFileSync(join(dir, 'question-3.json'), '{}');
    writeFileSync(join(dir, 'question-12.json'), '{}');
    writeFileSync(join(dir, 'answer-40.json'), '{}');
    expect(nextQuestionNumber(dir)).toBe(13);
  });

  it('every type: choice, text, file, secret; the answer repeats id; a secret answer is deleted as soon as it is read', async () => {
    const { dir, deps, seen } = setup({
      answer: (q) => ({ id: q.id, value: q.type === 'choice' ? 'yes' : q.type === 'secret' ? 'KEY-1234' : `/media/${String(q.type)}` }),
    });
    const ask = folderAsker(deps);
    expect(await ask.ask({ key: 'go', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'no' })).toBe('yes');
    expect(await ask.ask({ key: 'name', type: 'text', text: 'Name?' })).toBe('/media/text');
    expect(await ask.ask({ key: 'db', type: 'file', text: 'The DB file' })).toBe('/media/file');
    expect(await ask.ask({ key: 'key', type: 'secret', text: 'The key' })).toBe('KEY-1234');
    expect(seen.map((q) => [q.n, q.type])).toEqual([
      [1, 'choice'],
      [2, 'text'],
      [3, 'file'],
      [4, 'secret'],
    ]);
    expect(seen[0]).toEqual({ n: 1, id: 'go-id1', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'no' });
    expect(existsSync(join(dir, 'answer-4.json'))).toBe(false);
    expect(existsSync(join(dir, 'answer-1.json'))).toBe(true);
  });

  it('an answer with another id or a value not among the choices is ignored until a matching one is written', async () => {
    const { dir, deps } = setup({ alive: true });
    const ask = folderAsker(deps);
    let tick = 0;
    const base = deps.sleep;
    deps.sleep = async (ms) => {
      tick += 1;
      const q = JSON.parse(readFileSync(join(dir, 'question-1.json'), 'utf8')) as { id: string };
      const body = tick === 1 ? { id: 'stale', value: 'yes' } : tick === 2 ? { id: q.id, value: 'maybe' } : tick === 3 ? 'not json' : { id: q.id, value: 'no' };
      writeFileSync(join(dir, 'answer-1.json'), typeof body === 'string' ? body : JSON.stringify(body));
      await base(ms);
    };
    expect(await ask.ask({ key: 'go', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }] })).toBe('no');
    expect(tick).toBe(4);
  });

  it('alive without a change for 60 s on the monotonic clock → the default; no default → InstallerGone (stop before the next change)', async () => {
    const { deps } = setup({ alive: false });
    const ask = folderAsker(deps);
    expect(await ask.ask({ key: 'go', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'no' })).toBe('no');
    await expect(ask.ask({ key: 'file', type: 'file', text: 'The file' })).rejects.toBeInstanceOf(InstallerGone);
  });

  it('alive that keeps changing keeps the question open past 60 s; once it stops changing the 60 s count from the last change', async () => {
    const { dir, deps } = setup({ alive: false });
    let ticks = 0;
    const base = deps.sleep;
    deps.sleep = async (ms) => {
      ticks += 1;
      if (ticks * ms <= 3 * ALIVE_TIMEOUT_MS) writeFileSync(join(dir, 'alive'), String(ticks)); // changes for 180 s
      await base(ms);
    };
    const ask = folderAsker(deps);
    const answer = await ask.ask({ key: 'go', type: 'choice', text: 'Go?', choices: [{ value: 'yes', text: 'Yes' }], default: 'yes' });
    expect(answer).toBe('yes');
    expect(deps.monoNow()).toBeGreaterThanOrEqual(4 * ALIVE_TIMEOUT_MS);
  });

  it('launcher-alive is written at start and on every beat; result.json is written last', () => {
    const { dir, deps } = setup();
    let beat: (() => void) | null = null;
    deps.every = (_ms, fn) => {
      beat = fn;
      return () => (beat = null);
    };
    const ask = folderAsker(deps);
    const stop = ask.startAlive();
    const first = readFileSync(join(dir, 'launcher-alive'), 'utf8');
    (beat as unknown as () => void)();
    expect(readFileSync(join(dir, 'launcher-alive'), 'utf8')).not.toBe(first);
    stop();
    expect(beat).toBe(null);
    ask.result({ ok: true, outcome: 'installed', text: 'done' });
    expect(JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'))).toEqual({ ok: true, outcome: 'installed', text: 'done', at: WALL });
  });
  it('BR-5: pulse() between the parts of a long synchronous step writes launcher-alive once 5 s have passed since the last one', () => {
    const { dir, deps, advance } = setup();
    const ask = folderAsker(deps);
    const stop = ask.startAlive();
    const read = (): string => readFileSync(join(dir, 'launcher-alive'), 'utf8');
    const first = read();
    advance(LAUNCHER_ALIVE_MS - 1);
    ask.pulse();
    expect(read()).toBe(first);
    advance(1);
    ask.pulse();
    const second = read();
    expect(second).not.toBe(first);
    expect(JSON.parse(second)).toMatchObject({ n: 2 });
    ask.pulse();
    expect(read()).toBe(second);
    stop();
  });
});
