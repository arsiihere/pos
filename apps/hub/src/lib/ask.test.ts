/// <reference types="node" />
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { AskTimeout, consoleAsk, folderAsk } from './ask';

// 10 v0.20 I-3 (HA17-2, HA18-1, HA18-6, HA18-7): one question function, two front ends. The folder protocol is driven
// with a fake monotonic clock and a fake sleep, so nothing here waits on real time.

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'pos-ask-'));
  dirs.push(d);
  return d;
};

/** a fake clock + sleep; `onSleep` runs the "installer" between polls */
function driver(onSleep: (t: number) => void) {
  let t = 0;
  return {
    monoNow: () => t,
    sleep: async (ms: number) => {
      t += ms;
      onSleep(t);
    },
  };
}

const readJson = (p: string): Record<string, unknown> => JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;

describe('folderAsk', () => {
  it('writes question-<n>.json with n = highest + 1, reads answer-<n>.json with the same id, returns its value', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'question-3.json'), '{}'); // a question of another process (upgrade)
    const d = driver(() => {
      const q = join(dir, 'question-4.json');
      if (existsSync(q) && !existsSync(join(dir, 'answer-4.json'))) {
        const body = readJson(q);
        writeFileSync(join(dir, 'answer-4.json'), JSON.stringify({ n: 4, id: body.id, value: 'OLD HUB IS OFF' }));
      }
      writeFileSync(join(dir, 'alive'), String(Math.random()));
    });
    const ask = folderAsk({ dir, ...d, isLockHolder: true });
    const value = await ask.ask({ id: 'old_hub_off', type: 'text', text: 'Type OLD HUB IS OFF' });
    expect(value).toBe('OLD HUB IS OFF');
    expect(readJson(join(dir, 'question-4.json'))).toEqual({ n: 4, id: 'old_hub_off', type: 'text', text: 'Type OLD HUB IS OFF' });
  });

  it('an answer with another id is ignored; a secret answer is deleted as soon as it is read', async () => {
    const dir = tmp();
    let step = 0;
    const d = driver(() => {
      writeFileSync(join(dir, 'alive'), String(step));
      step += 1;
      if (step === 2) writeFileSync(join(dir, 'answer-1.json'), JSON.stringify({ n: 1, id: 'other', value: 'nope' }));
      if (step === 4) writeFileSync(join(dir, 'answer-1.json'), JSON.stringify({ n: 1, id: 'key', value: 'SECRET-KEY' }));
    });
    const ask = folderAsk({ dir, ...d, isLockHolder: true });
    expect(await ask.ask({ id: 'key', type: 'secret', text: 'Backup key' })).toBe('SECRET-KEY');
    expect(existsSync(join(dir, 'answer-1.json'))).toBe(false);
  });

  it('alive unchanged for 60 s on the monotonic clock → the default; without a default → AskTimeout', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'alive'), '1'); // written once, never changed again
    const d = driver(() => undefined);
    const ask = folderAsk({ dir, ...d, isLockHolder: true });
    expect(await ask.ask({ id: 'install_anyway', type: 'choice', text: 'Install anyway?', choices: ['Yes', 'No'], default: 'No' })).toBe('No');
    const started = d.monoNow();
    await expect(ask.ask({ id: 'files', type: 'file', text: 'The backup DB file' })).rejects.toBeInstanceOf(AskTimeout);
    expect(d.monoNow() - started).toBeGreaterThanOrEqual(60_000);
  });

  it('a changing alive keeps the question open past 60 s', async () => {
    const dir = tmp();
    const d = driver((t) => {
      writeFileSync(join(dir, 'alive'), String(t));
      if (t > 200_000) writeFileSync(join(dir, 'answer-1.json'), JSON.stringify({ id: 'q', value: 'late' }));
    });
    const ask = folderAsk({ dir, ...d, isLockHolder: true });
    expect(await ask.ask({ id: 'q', type: 'text', text: 'q' })).toBe('late');
  });

  it('launcher-alive is written while waiting; result.json only by the lock holder', async () => {
    const dir = tmp();
    const d = driver((t) => {
      writeFileSync(join(dir, 'alive'), String(t));
      if (t >= 10_000) writeFileSync(join(dir, 'answer-1.json'), JSON.stringify({ id: 'q', value: 'x' }));
    });
    const holder = folderAsk({ dir, ...d, isLockHolder: true });
    await holder.ask({ id: 'q', type: 'text', text: 'q' });
    expect(existsSync(join(dir, 'launcher-alive'))).toBe(true);
    holder.result({ ok: true });
    expect(readJson(join(dir, 'result.json'))).toEqual({ ok: true });
    const child = folderAsk({ dir: tmp(), ...d, isLockHolder: false });
    child.result({ ok: false });
    expect(readdirSync(dirs.at(-1)!)).not.toContain('result.json');
  });
});

describe('consoleAsk', () => {
  it('prints the question with its choices and returns the typed line; empty → the default', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let printed = '';
    output.on('data', (c: Buffer) => (printed += c.toString()));
    const ask = consoleAsk({ input, output });
    const first = ask.ask({ id: 'go', type: 'choice', text: 'Go back?', choices: ['Yes', 'No'], default: 'No' });
    input.write('\n');
    expect(await first).toBe('No');
    const second = ask.ask({ id: 'count', type: 'text', text: 'Type the count' });
    input.write('12\n');
    expect(await second).toBe('12');
    expect(printed).toContain('Go back? [Yes/No] (No)');
    ask.close();
  });

  it('a closed input with no default → AskTimeout (the command stops before its next change)', async () => {
    const input = new PassThrough();
    const ask = consoleAsk({ input, output: new PassThrough() });
    const p = ask.ask({ id: 'key', type: 'secret', text: 'Backup key' });
    input.end();
    await expect(p).rejects.toBeInstanceOf(AskTimeout);
  });
});
