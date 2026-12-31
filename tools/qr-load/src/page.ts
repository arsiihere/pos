import { allowed, MORE_MS, p95, sum, TIMES, type Half, type Judged, type LongPause, type PhoneNumbers } from './measure';

// 02q T-20: one plain page. No names, addresses or keys in it.

export interface Result {
  judged: Judged;
  without: Half;
  with: Half;
  phones: PhoneNumbers | null;
  minutes: number;
  orders_an_hour: number;
  disk_write_p95_ms: number;
  sqlite: string;
  build: string;
  system: string;
  phones_from: 'this PC' | 'a second computer';
}

const HEAD = { PASS: 'PASS: this PC can carry the phones', FAIL: 'FAIL: the phones slow the staff down', 'NOT MEASURED': 'NOT MEASURED: the test did not run as it should' };
const ms = (n: number | null): string => (n === null ? '-' : `${n.toFixed(1)} ms`);
const list = (r: Record<string, number>): string => Object.entries(r).map(([k, n]) => `${k}: ${n}`).join(', ') || 'none';

function rows(r: Result): Array<[string, string, string]> {
  const { without: a, with: b, phones: p } = r;
  const both = (name: string, f: (h: Half) => string): [string, string, string] => [name, f(a), f(b)];
  const only = (name: string, v: string): [string, string, string] => [name, '', v];
  const limit = (c: 'SubmitOrder' | 'CloseSplit'): string => {
    const x = p95(a.staff[c]);
    return x === null ? '' : `; allowed ${ms(allowed(x))}`;
  };
  return [
    both('Staff SubmitOrder, p95', (h) => `${ms(p95(h.staff.SubmitOrder))} (${h.staff.SubmitOrder.length} times)${h === b ? limit('SubmitOrder') : ''}`),
    both('Staff CloseSplit, p95', (h) => `${ms(p95(h.staff.CloseSplit))} (${h.staff.CloseSplit.length} times)${h === b ? limit('CloseSplit') : ''}`),
    both('Other staff commands (kitchen, payment, table), p95', (h) => `${ms(p95(h.staff.other))} (${h.staff.other.length} times)`),
    both('Staff errors', (h) => list(h.staff.errors)),
    both("Longest pause of the hub's loop", (h) => ms(h.hub.longest_pause_ms)),
    both('Memory of the hub, at the end', (h) => `${h.hub.rss_mb.toFixed(0)} MB`),
    both('Processor: the hub (100 % = one of them all the time)', (h) => `${h.hub.hub_cpu_pct.toFixed(0)} %`),
    both('Processor: the whole PC', (h) => `${h.hub.pc_cpu_pct.toFixed(0)} %`),
    only("The largest cart (40 lines, 200 units) in the hub's writer", b.hub.biggest_cart_ms.length === 0 ? '-' : `longest ${ms(Math.max(...b.hub.biggest_cart_ms))} (${b.hub.biggest_cart_ms.length} times)`),
    ...(p === null
      ? []
      : [
          only('Phones at a table', `${p.joined} of ${p.wanted}; always connected at least ${p.streams_open_min}; connections lost ${p.streams_lost}`),
          only('Phone: tap on the cart, p95', `${ms(p95(p.cart))} (${p.taps} of ${p.wanted_taps} taps)`),
          only('Phone: quote, p95', `${ms(p95(p.quote))} (${p.quote.length} times)`),
          only('Phone: send, p95', `${ms(p95(p.send))} (${p.sent_ok} of ${p.wanted_sends} orders reached the kitchen, ${p.big_sends} of them the largest cart)`),
          only('Scans with a first menu, videos, calls, bills', `${p.scans}, ${p.videos}, ${p.calls}, ${p.bills}`),
          only('Phone calls the hub refused', `${sum(p.refused)} (${list(p.refused)})`),
          only('Phone calls without an answer', `${sum(p.broken)} (${list(p.broken)})`),
        ]),
  ];
}
const facts = (r: Result): string[] => [
  `${r.minutes} minutes without phones, then ${r.minutes} minutes with them. Staff: ${r.orders_an_hour} orders and bills an hour, in both halves.`,
  ...(r.minutes < 20 ? ['A short try: PASS or FAIL counts only with 20 minutes or more.'] : []),
  `Allowed for the staff's SubmitOrder and CloseSplit, p95: ${TIMES} times as long as without phones, or ${MORE_MS} ms more, whichever allows more.`,
  `The phones came from ${r.phones_from}.${r.phones_from === 'this PC' ? ' They took part of its processor, so the real evening is a little easier.' : ''}`,
  `Disk: one safe write takes ${r.disk_write_p95_ms.toFixed(1)} ms (p95). SQLite: ${r.sqlite}.`,
  `${r.system}. Build ${r.build}.`,
];

/** every pause of the hub of one second or more: which run, which part, which minute. Told, not judged. */
function pauses(runs: readonly [Result, Result?]): string[] {
  const where = runs[1] === undefined ? 'in the first run' : 'in both runs';
  const lines: string[] = [];
  let times = 0;
  runs.forEach((r, i) => {
    if (r === undefined) return;
    const parts: Array<[string, LongPause[]]> = [['warming up', r.without.before], ['without phones', r.without.hub.long], ['while the phones came in', r.with.before], ['with phones', r.with.hub.long]];
    for (const [part, all] of parts) {
      const minutes = new Map<number, string[]>();
      for (const p of all) {
        const minute = Math.floor(p.second / 60) + 1;
        minutes.set(minute, [...(minutes.get(minute) ?? []), `${(p.ms / 1000).toFixed(1)} s`]);
      }
      times += all.length;
      for (const [minute, long] of minutes) lines.push(`Run ${i + 1}, ${part}, minute ${minute}: ${long.join(', ')}`);
    }
  });
  if (times === 0) return [`The hub never stood still for one second or more, ${where}.`];
  return [`The hub stood still for one second or more ${times === 1 ? 'once' : `${times} times`}, ${where}. The staff wait during such a pause.`, ...lines];
}

const SECOND = 'Second run: the largest cart only at the start, in the middle and at the end';
const SECOND_IS = 'Everything else as in the first run, on a new hub. For comparison only: the verdict is the first run\'s.';
const NO_SECOND = 'The second run is not here: it was still going on, or it was stopped.';

/** the first run gives the verdict; the second one, when there is one, stands below it */
export function textPage([r, second]: readonly [Result, Result?]): string {
  const table = (x: Result): string[] => rows(x).map(([n, a, b]) => `${n}\n    without phones: ${a || '-'}\n    with phones:    ${b}`);
  const more = second === undefined ? [NO_SECOND] : [`=== ${SECOND} ===`, SECOND_IS, '', `By itself: ${second.judged.verdict}`, ...second.judged.reasons, '', ...table(second), '', ...facts(second)];
  return [HEAD[r.judged.verdict], '', ...r.judged.reasons, '', ...pauses([r, second]), '', '--- Numbers (the largest cart about each minute) ---', '', ...table(r), '', ...facts(r), '', ...more, ''].join('\r\n');
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function htmlPage([r, second]: readonly [Result, Result?]): string {
  const colour = { PASS: '#17683a', FAIL: '#a32020', 'NOT MEASURED': '#7a5a00' }[r.judged.verdict];
  const ps = (xs: readonly string[]): string => xs.map((x) => `<p>${esc(x)}</p>`).join('');
  const table = (x: Result): string => `<table><tr><th></th><th>Without phones</th><th>With phones</th></tr>${rows(x).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>\n${ps(facts(x))}`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Table QR load test</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#222;background:#fff}h1{color:${colour};font-size:26px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}</style>
<h1>${esc(HEAD[r.judged.verdict])}</h1>${ps(r.judged.reasons)}
<h2>Pauses</h2>${ps(pauses([r, second]))}
<h2>Numbers (the largest cart about each minute)</h2>${table(r)}
${second === undefined ? ps([NO_SECOND]) : `<h2>${esc(SECOND)}</h2>${ps([SECOND_IS, `By itself: ${second.judged.verdict}`, ...second.judged.reasons])}${table(second)}`}</html>
`;
}
