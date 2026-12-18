/// <reference types="node" />
import { readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { writeFileAtomic } from '../config/write.js';
import { thisHost } from '../host/index.js';
import type { Host } from '../host/types.js';

// 10 v0.20 I-3 (HA17-2, HA18-1, HA18-6, HA18-7): one question function with two front ends. Every command that asks —
// `restore` in all its questions (the newer-event count, `DAMAGED`, `OLD HUB IS OFF`, the files, the key) and
// `launcher upgrade` — asks through an `Ask`.
// - console: the question on the output, one typed line back (an empty line = the default).
// - folder (`--ask-dir <dir>`, written by Inno Setup / install.sh): `question-<n>.json { n, id, type, text, choices?,
//   default? }` with n = 1 + the highest `question-<n>` already in the folder (a child `restore` and `upgrade` never reuse
//   a number); the answer is `answer-<n>.json { id, value }` (A9a write by the installer); an answer with another `id` is
//   ignored; a `secret` answer is deleted as soon as it is read. The installer writes `alive` every 5 s: no change for
//   60 s on the monotonic clock → the default, or, with none, `AskTimeout` (the command stops before its next change).
//   This side writes `launcher-alive` every 5 s while it waits. `result.json` is written only by the lock holder.

export type QuestionType = 'choice' | 'text' | 'secret' | 'file';

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  choices?: string[];
  default?: string;
}

export interface Ask {
  /** the answer; the default when nobody answers in time; `AskTimeout` when there is none */
  ask(q: Question): Promise<string>;
  /** the last file of a run (folder front end: `result.json`, only by the lock holder); console: nothing */
  result(body: Record<string, unknown>): void;
  close(): void;
}

/** nobody answered and the question has no default: the command stops before its next change */
export class AskTimeout extends Error {
  constructor(readonly id: string) {
    super(`no answer to ${id}`);
    this.name = 'AskTimeout';
  }
}

export const ALIVE_TIMEOUT_MS = 60_000;
export const HEARTBEAT_MS = 5_000;
const POLL_MS = 200;

export interface FolderAskOptions {
  dir: string;
  /** monotonic clock (ms; F §6.7: the caller's clock) */
  monoNow: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** A6i: only the process holding the operator lock writes `result.json` */
  isLockHolder: boolean;
  host?: Pick<Host, 'fsyncDir' | 'secureFile'>;
}

export function folderAsk(o: FolderAskOptions): Ask {
  const monoNow = o.monoNow;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const host = o.host ?? thisHost();
  let beats = 0;
  let lastBeat = -Infinity;
  const beat = (): void => {
    if (monoNow() - lastBeat < HEARTBEAT_MS) return;
    lastBeat = monoNow();
    beats += 1;
    try {
      writeFileAtomic(join(o.dir, 'launcher-alive'), String(beats), undefined, host);
    } catch {
      // a missed heartbeat is retried at the next poll
    }
  };
  const aliveStamp = (): string => {
    try {
      const s = statSync(join(o.dir, 'alive'));
      return `${s.mtimeMs}:${s.size}:${readFileSync(join(o.dir, 'alive'), 'utf8')}`;
    } catch {
      return 'absent';
    }
  };
  return {
    async ask(q) {
      const n = nextNumber(o.dir);
      const body: Record<string, unknown> = { n, id: q.id, type: q.type, text: q.text };
      if (q.choices !== undefined) body.choices = q.choices;
      if (q.default !== undefined) body.default = q.default;
      writeFileAtomic(join(o.dir, `question-${n}.json`), JSON.stringify(body), undefined, host);
      const answerPath = join(o.dir, `answer-${n}.json`);
      let stamp = aliveStamp();
      let changedAt = monoNow();
      for (;;) {
        beat();
        const value = readAnswer(answerPath, q.id);
        if (value !== null) {
          if (q.type === 'secret') unlinkSync(answerPath);
          return value;
        }
        const now = aliveStamp();
        if (now !== stamp) {
          stamp = now;
          changedAt = monoNow();
        } else if (monoNow() - changedAt >= ALIVE_TIMEOUT_MS) {
          if (q.default !== undefined) return q.default;
          throw new AskTimeout(q.id);
        }
        await sleep(POLL_MS);
      }
    },
    result(body) {
      if (!o.isLockHolder) return;
      writeFileAtomic(join(o.dir, 'result.json'), JSON.stringify(body), undefined, host);
    },
    close() {
      // nothing held open
    },
  };
}

function nextNumber(dir: string): number {
  let highest = 0;
  for (const name of readdirSync(dir)) {
    const m = /^question-(\d+)\.json$/.exec(name);
    if (m !== null) highest = Math.max(highest, Number(m[1]));
  }
  return highest + 1;
}

/** the answer's value when the file is complete, parses and repeats `id`; else null (keep waiting) */
function readAnswer(path: string, id: string): string | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(text) as { id?: unknown; value?: unknown };
    if (parsed.id !== id || typeof parsed.value !== 'string') return null;
    return parsed.value;
  } catch {
    return null;
  }
}

export interface ConsoleAskOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
}

export function consoleAsk(o: ConsoleAskOptions = {}): Ask {
  const input = o.input ?? process.stdin;
  const output = o.output ?? process.stdout;
  let rl: Interface | null = null;
  const lines: string[] = [];
  const waiting: Array<{ resolve: (line: string | null) => void }> = [];
  let ended = false;
  const open = (): Interface => {
    if (rl !== null) return rl;
    rl = createInterface({ input, terminal: false });
    rl.on('line', (line) => {
      const w = waiting.shift();
      if (w !== undefined) w.resolve(line);
      else lines.push(line);
    });
    rl.on('close', () => {
      ended = true;
      for (const w of waiting.splice(0)) w.resolve(null);
    });
    return rl;
  };
  const nextLine = (): Promise<string | null> => {
    open();
    const line = lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (ended) return Promise.resolve(null);
    return new Promise((resolve) => waiting.push({ resolve }));
  };
  return {
    async ask(q) {
      const choices = q.choices === undefined ? '' : ` [${q.choices.join('/')}]`;
      const dflt = q.default === undefined ? '' : ` (${q.default})`;
      // a secret is typed without echo by the terminal the operator uses; it is never printed back here
      output.write(`${q.text}${choices}${dflt}: `);
      const line = await nextLine();
      if (q.type === 'secret') output.write('\n');
      if (line === null || line.trim() === '') {
        if (q.default !== undefined) return q.default;
        if (line === null) throw new AskTimeout(q.id);
        return '';
      }
      return line.trim();
    },
    result() {
      // the console shows the outcome as it goes
    },
    close() {
      rl?.close();
    },
  };
}
