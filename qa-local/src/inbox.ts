/// <reference types="node" />
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QA } from './env';

// QA-only (QA19): the Kit tab's "Ask the kit operator" box. Questions live in qa-local/inbox.md (gitignored):
//   ## Q<n> · <time>
//   <text>
//   (waiting)            ← `qa.sh answer <n> "<text>"` replaces this line with **A:** <text>
// `qa.sh inbox` prints the open questions; `qa.sh inbox all` prints every one; `qa.sh inbox remove <n>` drops one.

export const INBOX = join(QA, process.env['QA_KIT'] === 'b' ? 'inbox-b.md' : 'inbox.md');
const WAITING = '(waiting)';
const HEAD = /^## Q(\d+) · (.*)$/;

export interface Question {
  n: number;
  time: string;
  text: string;
  answer: string | null;
}

export function readInbox(): Question[] {
  if (!existsSync(INBOX)) return [];
  const out: Question[] = [];
  let cur: { n: number; time: string; body: string[] } | null = null;
  const flush = () => {
    if (cur === null) return;
    const body = cur.body.join('\n').trim();
    const i = body.lastIndexOf('\n');
    const last = i === -1 ? body : body.slice(i + 1);
    const rest = i === -1 ? '' : body.slice(0, i);
    if (last === WAITING) out.push({ n: cur.n, time: cur.time, text: rest.trim(), answer: null });
    else {
      const a = body.indexOf('\n**A:** ');
      out.push(a === -1 ? { n: cur.n, time: cur.time, text: body, answer: null } : { n: cur.n, time: cur.time, text: body.slice(0, a).trim(), answer: body.slice(a + 8).trim() });
    }
  };
  for (const line of readFileSync(INBOX, 'utf8').split('\n')) {
    const m = HEAD.exec(line);
    if (m !== null) {
      flush();
      cur = { n: Number(m[1]), time: m[2]!, body: [] };
    } else if (cur !== null) cur.body.push(line);
  }
  flush();
  return out;
}

function writeInbox(qs: Question[]): void {
  writeFileSync(INBOX, qs.map((q) => `## Q${q.n} · ${q.time}\n${q.text}\n${q.answer === null ? WAITING : `**A:** ${q.answer}`}\n`).join('\n'));
}

const now = () => new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', hour12: false });

/** a new question (plain text, ≤ 2000 chars, no line starting "## Q" so it can't forge another question) */
export function ask(text: string): Question {
  const clean = text.replace(/\r/g, '').trim().slice(0, 2000).replace(/^## Q/gm, '# Q');
  if (clean === '') throw new Error('empty question');
  const qs = readInbox();
  const n = qs.reduce((m, q) => Math.max(m, q.n), 0) + 1;
  const q: Question = { n, time: now(), text: clean, answer: null };
  appendFileSync(INBOX, `${qs.length > 0 ? '\n' : ''}## Q${n} · ${q.time}\n${clean}\n${WAITING}\n`);
  return q;
}

export function answer(n: number, text: string): void {
  const qs = readInbox();
  const q = qs.find((x) => x.n === n);
  if (q === undefined) throw new Error(`no question Q${n}`);
  q.answer = text.trim();
  writeInbox(qs);
}

export function remove(n: number): void {
  const qs = readInbox();
  if (!qs.some((x) => x.n === n)) throw new Error(`no question Q${n}`);
  writeInbox(qs.filter((x) => x.n !== n));
}

// CLI: qa.sh inbox [all | remove <n>] · qa.sh answer <n> "<text>"
if (process.argv[1]?.endsWith('inbox.ts') === true) {
  const [cmd, a, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'answer') {
      const n = Number(a);
      if (!Number.isInteger(n) || rest.join(' ').trim() === '') throw new Error('usage: qa.sh answer <n> "<text>"');
      answer(n, rest.join(' '));
      console.log(`Q${n} answered`);
    } else if (cmd === 'remove') {
      remove(Number(a));
      console.log(`Q${a} removed`);
    } else {
      const qs = readInbox().filter((q) => cmd === 'all' || q.answer === null);
      if (qs.length === 0) console.log(cmd === 'all' ? 'no questions' : 'no open questions');
      for (const q of qs) console.log(`Q${q.n} · ${q.time}\n${q.text}\n${q.answer === null ? WAITING : `**A:** ${q.answer}`}\n`);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
