/// <reference types="node" />
import { readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import type { Log } from './runfiles.js';

// 10 §6.4 I-3 (HA17-2, HA18-1, HA18-6, HA18-7): the launcher's side of the question files (the hub's `src/lib/ask.ts`
// is the same format for `restore`; the launcher uses Node builtins only, so it has its own copy of the folder part).
// - `question-<n>.json` = { n, id, type: 'choice' | 'text' | 'secret' | 'file', text, choices?, default? }, written
//   with A9a; n = 1 + the highest `question-<n>` already in the folder (a child restore and `upgrade` never reuse one).
//   `id` = `<key>-<random>`; `choices` = [{ value, text }].
// - `answer-<n>.json` = { id, value: string }, written by the installer with A9a. An answer with another `id`, an
//   unparseable one, or a `choice` value not among the choices is ignored (the installer may write it again). A
//   `secret` answer is deleted as soon as it is read.
// - `alive`: written by the installer every 5 s; watched **by change** on the monotonic clock: 60 s without a change
//   → the question's default, or InstallerGone where there is none (the caller stops before its next change and
//   writes result.json).
// - `launcher-alive`: written by the launcher every 5 s (the installer says "run the installer again" after 60 s
//   without a change). A long synchronous step (`launcher install`'s copy, BR-5) calls `pulse()` between its parts, so
//   the beat goes on while the timer cannot run.
// - `result.json`: the last file, written only by the process that holds the operator lock.

export type QuestionType = 'choice' | 'text' | 'secret' | 'file';

export interface Question {
  /** a stable name for the question (`id` = `<key>-<random>`) */
  key: string;
  type: QuestionType;
  text: string;
  choices?: Array<{ value: string; text: string }>;
  default?: string;
}

export interface AskDeps {
  dir: string;
  host: Pick<Host, 'fsyncDir' | 'secureFile'>;
  monoNow: () => number;
  wallNow: () => number;
  sleep: (ms: number) => Promise<void>;
  newId: () => string;
  log: Log;
  /** a repeating timer (default setInterval, unref'd); returns its cancel */
  every?: (ms: number, fn: () => void) => () => void;
  pollMs?: number;
}

export interface Asker {
  readonly dir: string;
  ask(q: Question): Promise<string>;
  /** true once `alive` has not changed for 60 s */
  installerGone(): boolean;
  /** writes `launcher-alive` now and every 5 s; returns the stop */
  startAlive(): () => void;
  /** BR-5: writes `launcher-alive` when the last one is 5 s old (between the parts of a long synchronous step) */
  pulse(): void;
  result(body: { ok: boolean; outcome: string; text: string }): void;
}

export const ALIVE_TIMEOUT_MS = 60_000;
export const LAUNCHER_ALIVE_MS = 5_000;
export const ANSWER_POLL_MS = 250;

export class InstallerGone extends Error {
  constructor(question: string) {
    super(`no answer from the installer (its alive file has not changed for 60 s): stopped before the next change (${question})`);
    this.name = 'InstallerGone';
  }
}

const QUESTION = /^question-(\d+)\.json$/;

export function nextQuestionNumber(dir: string): number {
  let max = 0;
  for (const name of readdirSync(dir)) {
    const m = QUESTION.exec(name);
    if (m !== null) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

function signature(path: string): string | null {
  try {
    const st = statSync(path);
    return `${st.mtimeMs}:${st.size}:${readFileSync(path, 'utf8')}`;
  } catch {
    return null;
  }
}

export function folderAsker(d: AskDeps): Asker {
  const pollMs = d.pollMs ?? ANSWER_POLL_MS;
  const alivePath = join(d.dir, 'alive');
  let lastSig = signature(alivePath);
  let lastChange = d.monoNow();
  let beats = 0;
  let lastBeat = d.monoNow();
  const write = (name: string, body: unknown): void => writeFileAtomic(join(d.dir, name), JSON.stringify(body), undefined, d.host);

  const beat = (): void => {
    beats += 1;
    lastBeat = d.monoNow();
    try {
      write('launcher-alive', { n: beats, at: d.wallNow() });
    } catch (error) {
      d.log({ level: 40, time: d.wallNow(), msg: 'launcher_alive_failed', err: (error as Error).message });
    }
  };

  const gone = (): boolean => {
    const sig = signature(alivePath);
    if (sig !== lastSig) {
      lastSig = sig;
      lastChange = d.monoNow();
    }
    return d.monoNow() - lastChange >= ALIVE_TIMEOUT_MS;
  };

  const readAnswer = (n: number, id: string, q: Question): string | null => {
    const path = join(d.dir, `answer-${n}.json`);
    let value: unknown;
    try {
      value = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
    if (typeof value !== 'object' || value === null) return null;
    const a = value as { id?: unknown; value?: unknown };
    if (a.id !== id || typeof a.value !== 'string') return null;
    if (q.type === 'choice' && !(q.choices ?? []).some((c) => c.value === a.value)) return null;
    if (q.type === 'secret') {
      try {
        unlinkSync(path);
      } catch {
        // already gone
      }
    }
    return a.value;
  };

  return {
    dir: d.dir,
    async ask(q) {
      const n = nextQuestionNumber(d.dir);
      const id = `${q.key}-${d.newId()}`;
      write(`question-${n}.json`, {
        n,
        id,
        type: q.type,
        text: q.text,
        ...(q.choices === undefined ? {} : { choices: q.choices }),
        ...(q.default === undefined ? {} : { default: q.default }),
      });
      d.log({ level: 30, time: d.wallNow(), msg: 'question', n, key: q.key, type: q.type });
      for (;;) {
        const answer = readAnswer(n, id, q);
        if (answer !== null) {
          d.log({ level: 30, time: d.wallNow(), msg: 'answer', n, key: q.key, ...(q.type === 'secret' ? {} : { value: answer }) });
          return answer;
        }
        if (gone()) {
          d.log({ level: 40, time: d.wallNow(), msg: 'installer_gone', n, key: q.key, default: q.default ?? null });
          if (q.default !== undefined) return q.default;
          throw new InstallerGone(q.key);
        }
        await d.sleep(pollMs);
      }
    },
    installerGone: gone,
    startAlive() {
      beat();
      const every =
        d.every ??
        ((ms: number, fn: () => void) => {
          const t = setInterval(fn, ms);
          t.unref();
          return () => clearInterval(t);
        });
      return every(LAUNCHER_ALIVE_MS, beat);
    },
    pulse() {
      if (d.monoNow() - lastBeat >= LAUNCHER_ALIVE_MS) beat();
    },
    result(body) {
      write('result.json', { ...body, at: d.wallNow() });
    },
  };
}
