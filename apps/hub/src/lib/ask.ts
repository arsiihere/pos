/// <reference types="node" />
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { writeFileAtomic } from '../config/write.js';
import { thisHost } from '../host/index.js';
import type { Host } from '../host/types.js';

// 10 v0.20 I-3 (HA17-2, HA18-1, HA18-6, HA18-7), status AD-8: one question function with two front ends. Every command
// that asks — `restore` in all its questions (the newer-event count, `DAMAGED`, `OLD HUB IS OFF`, the files, the key) and
// `launcher upgrade` — asks through an `Ask`. The folder format is the launcher's (`src/launcher/ask.ts`, which keeps
// its own copy because the launcher uses Node builtins only); `test/launcher/ask-contract.test.ts` runs both on one folder.
// - console: the question on the output, one typed line back (an empty line = the default).
// - folder (`--ask-dir <dir>`, written by Inno Setup / install.sh): `question-<n>.json { n, id, type, text, choices?,
//   default? }`, `id` = `<key>-<random>`, `choices` = [{ value, text }], n = 1 + the highest `question-<n>` already in
//   the folder (a child `restore` and `upgrade` never reuse a number); the answer is `answer-<n>.json { id, value }`
//   (A9a write by the installer); an answer with another `id`, or a `choice` value outside the choices, is ignored; a
//   `secret` answer is deleted as soon as it is read. The installer writes `alive` every 5 s: no change for 60 s on
//   the monotonic clock → the default, or, with none, `AskTimeout` (the command stops before its next change).
//   Only the process that holds the operator lock writes `launcher-alive` ({ n, at }, now and every 5 s) and
//   `result.json` ({ ok, outcome, text, at }): a child given `--lock` writes neither (the holder already does).

export type QuestionType = 'choice' | 'text' | 'secret' | 'file';

export interface Question {
  /** a stable name for the question; the file's `id` is `<key>-<random>` */
  key: string;
  type: QuestionType;
  text: string;
  choices?: Array<{ value: string; text: string }>;
  default?: string;
}

export interface AskResult {
  ok: boolean;
  outcome: string;
  text: string;
}

export interface Ask {
  /** the answer; the default when nobody answers in time; `AskTimeout` when there is none */
  ask(q: Question): Promise<string>;
  /** the last file of a run (folder front end: `result.json`, only by the lock holder); console: nothing */
  result(body: AskResult): void;
  close(): void;
}

/** nobody answered and the question has no default: the command stops before its next change */
export class AskTimeout extends Error {
  constructor(readonly key: string) {
    super(`no answer to ${key}`);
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
  /** wall clock (ms) for `launcher-alive.at` and `result.json.at` */
  wallNow?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** A6i: only the process holding the operator lock writes `launcher-alive` and `result.json` */
  isLockHolder: boolean;
  host?: Pick<Host, 'fsyncDir' | 'secureFile'>;
  /** a repeating timer for `launcher-alive` (default setInterval, unref'd); returns its cancel */
  every?: (ms: number, fn: () => void) => () => void;
  newId?: () => string;
}

export function folderAsk(o: FolderAskOptions): Ask {
  const monoNow = o.monoNow;
  const wallNow = o.wallNow ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const host = o.host ?? thisHost();
  const newId = o.newId ?? (() => randomBytes(4).toString('hex'));
  const write = (name: string, body: unknown): void => writeFileAtomic(join(o.dir, name), JSON.stringify(body), undefined, host);
  let stopAlive: () => void = () => undefined;
  if (o.isLockHolder) {
    let beats = 0;
    const beat = (): void => {
      beats += 1;
      try {
        write('launcher-alive', { n: beats, at: wallNow() });
      } catch {
        // a missed heartbeat is written at the next beat
      }
    };
    beat();
    const every =
      o.every ??
      ((ms: number, fn: () => void) => {
        const t = setInterval(fn, ms);
        t.unref();
        return () => clearInterval(t);
      });
    stopAlive = every(HEARTBEAT_MS, beat);
  }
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
      const id = `${q.key}-${newId()}`;
      write(`question-${n}.json`, {
        n,
        id,
        type: q.type,
        text: q.text,
        ...(q.choices === undefined ? {} : { choices: q.choices }),
        ...(q.default === undefined ? {} : { default: q.default }),
      });
      const answerPath = join(o.dir, `answer-${n}.json`);
      let stamp = aliveStamp();
      let changedAt = monoNow();
      for (;;) {
        const value = readAnswer(answerPath, id, q);
        if (value !== null) {
          if (q.type === 'secret') {
            try {
              unlinkSync(answerPath);
            } catch {
              // already gone
            }
          }
          return value;
        }
        const now = aliveStamp();
        if (now !== stamp) {
          stamp = now;
          changedAt = monoNow();
        } else if (monoNow() - changedAt >= ALIVE_TIMEOUT_MS) {
          if (q.default !== undefined) return q.default;
          throw new AskTimeout(q.key);
        }
        await sleep(POLL_MS);
      }
    },
    result(body) {
      if (!o.isLockHolder) return;
      write('result.json', { ok: body.ok, outcome: body.outcome, text: body.text, at: wallNow() });
    },
    close() {
      stopAlive();
      stopAlive = () => undefined;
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

/** the answer's value when the file is complete, parses, repeats `id` and (a choice) is one of the choices; else null */
function readAnswer(path: string, id: string, q: Question): string | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(text) as { id?: unknown; value?: unknown };
    if (parsed.id !== id || typeof parsed.value !== 'string') return null;
    if (q.type === 'choice' && !(q.choices ?? []).some((c) => c.value === parsed.value)) return null;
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
      const choices = q.choices === undefined ? '' : ` [${q.choices.map((c) => c.value).join('/')}]`;
      const dflt = q.default === undefined ? '' : ` (${q.default})`;
      // a secret is typed without echo by the terminal the operator uses; it is never printed back here
      output.write(`${q.text}${choices}${dflt}: `);
      const line = await nextLine();
      if (q.type === 'secret') output.write('\n');
      if (line === null || line.trim() === '') {
        if (q.default !== undefined) return q.default;
        if (line === null) throw new AskTimeout(q.key);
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
