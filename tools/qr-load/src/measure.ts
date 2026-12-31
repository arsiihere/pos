// 02q T-20a, T-20: what was counted, and PASS or FAIL. Pure.

/** what a staff command may take with the phones: 1.2 times as long as without, or 30 ms more, whichever allows more */
export const TIMES = 1.2;
export const MORE_MS = 30;
export const allowed = (without: number): number => Math.max(without * TIMES, without + MORE_MS);

/** how often the phones send the largest cart: as T-20 asks, or in the second run at the start, in the middle and at the end */
export type Bigs = 'each minute' | 'three';
/** how many of them may have been sent by `at` */
export const bigsDue = (bigs: Bigs, at: number, forMs: number): number => (bigs === 'each minute' ? Infinity : [0, forMs / 2, forMs - 60_000].filter((t) => at >= t).length);

export interface StaffNumbers {
  /** ms from the request to the answer, as the device waits */
  SubmitOrder: number[];
  CloseSplit: number[];
  other: number[];
  /** `<command> <code>` → how often */
  errors: Record<string, number>;
}
/** a pause of the hub this long is named on the page, each one with its minute */
export const LONG_MS = 1000;
/** second: from the start of the part it was in */
export interface LongPause {
  second: number;
  ms: number;
}
export interface HubNumbers {
  longest_pause_ms: number;
  rss_mb: number;
  /** 100 = one processor all the time: the hub's own work cannot use more */
  hub_cpu_pct: number;
  pc_cpu_pct: number;
  /** where the hub stood for more than 50 ms: second of the half, ms, and what the writer did in it (for us, in numbers.json) */
  slow: Array<{ second: number; ms: number; writer_ms: number; wrote: string }>;
  /** every one of LONG_MS or more */
  long: LongPause[];
  /** the hub's writer busy with one largest cart */
  biggest_cart_ms: number[];
  /** the dishes in the engine at that moment, with the served ones whose order has not left it yet */
  dishes_held?: number;
}
export interface Half {
  staff: StaffNumbers;
  hub: HubNumbers;
  /** the long pauses of the time just before this half: warming up, or the phones coming in */
  before: LongPause[];
}
export interface PhoneNumbers {
  where: 'this PC' | 'a second computer';
  wanted: number;
  joined: number;
  streams_open_min: number;
  streams_lost: number;
  scans: number;
  videos: number;
  big_sends: number;
  /** null: as many as the carts allow */
  wanted_bigs: number | null;
  cart: number[];
  quote: number[];
  send: number[];
  wanted_taps: number;
  wanted_sends: number;
  taps: number;
  sends: number;
  sent_ok: number;
  calls: number;
  bills: number;
  /** the hub said no: `<call> <code>` */
  refused: Record<string, number>;
  /** no answer, or an answer of the 500s */
  broken: Record<string, number>;
}

/** the smallest value that 95 of 100 do not pass */
export function p95(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return [...xs].sort((a, b) => a - b)[Math.ceil(0.95 * xs.length) - 1]!;
}
export const sum = (r: Record<string, number>): number => Object.values(r).reduce((a, b) => a + b, 0);

export interface Judged {
  verdict: 'PASS' | 'FAIL' | 'NOT MEASURED';
  /** plain sentences for the owner */
  reasons: string[];
  ratio: { SubmitOrder: number | null; CloseSplit: number | null };
}

const whole = (ms: number): string => `${ms.toFixed(0)} ms`;

/** 95 of 100 of what was asked of the phones must have happened, else a good number says nothing */
const ENOUGH = 0.95;

export function judge(without: Half, withPhones: Half, phones: PhoneNumbers | null): Judged {
  const failed: string[] = [];
  const good: string[] = [];
  const missing: string[] = [];
  const ratio: Judged['ratio'] = { SubmitOrder: null, CloseSplit: null };
  for (const [command, words] of [['SubmitOrder', 'Sending an order'], ['CloseSplit', 'Closing a bill']] as const) {
    const a = p95(without.staff[command]);
    const b = p95(withPhones.staff[command]);
    if (a === null || b === null) missing.push(`${words}: not done often enough to say anything.`);
    else {
      ratio[command] = b / a;
      const says = `${words} takes the staff ${whole(b)} with the phones and ${whole(a)} without them (allowed: ${whole(allowed(a))}).`;
      (b > allowed(a) ? failed : good).push(says);
    }
  }
  const errors = sum(without.staff.errors) + sum(withPhones.staff.errors);
  if (errors > 0) failed.push(`${errors} staff ${errors === 1 ? 'command was' : 'commands were'} refused or not answered (allowed: none).`);
  if (phones === null) missing.push('The phones never reported.');
  else {
    const part = (did: number, wanted: number, words: string): void => {
      if (did < wanted * ENOUGH) missing.push(`${words}: ${did} of ${wanted}.`);
    };
    if (phones.joined < phones.wanted) missing.push(`Phones at a table: ${phones.joined} of ${phones.wanted}.`);
    part(phones.streams_open_min, phones.wanted, 'Phones that stayed connected');
    part(phones.taps, phones.wanted_taps, 'Taps on a cart');
    part(phones.sent_ok, phones.wanted_sends, 'Orders that phones sent');
    part(phones.scans, 60, 'Scans with a first menu');
    part(phones.videos, 60, 'Videos loaded');
    if (phones.big_sends === 0) missing.push('The largest cart was never sent.');
    else if (phones.wanted_bigs !== null && phones.big_sends < phones.wanted_bigs) missing.push(`The largest cart: ${phones.big_sends} of ${phones.wanted_bigs}.`);
    const calls = phones.cart.length + phones.quote.length + phones.send.length;
    if (sum(phones.broken) > calls * 0.01) missing.push(`Phones got no answer ${sum(phones.broken)} times.`);
  }
  const many = phones === null ? [] : [`The test ran with ${phones.wanted} phones.`];
  if (failed.length > 0) return { verdict: 'FAIL', reasons: [...failed, ...missing, ...many], ratio };
  if (missing.length > 0) return { verdict: 'NOT MEASURED', reasons: missing, ratio };
  return { verdict: 'PASS', reasons: [...good, 'No staff command failed.', ...many], ratio };
}
