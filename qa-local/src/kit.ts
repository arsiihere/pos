/// <reference types="node" />
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type http from 'node:http';
import { join } from 'node:path';
import { KIT_ID, PORTS, QA, ROOT, SLIPS } from './env';
import { hubSqlite } from './hubdb';
import { ask, readInbox } from './inbox';

// QA-only (QA19): the Control page's Kit tab, http://localhost:3399/kit, so the browser QA tester runs kit tasks and
// reads slips without the kit operator.
// - Commands: a FIXED allowlist of buttons. A button maps to a fixed qa.sh argument list (only `slips` takes a number,
//   checked 1–200), started with child_process.execFile (no shell) through qa-local/kit-run.sh, in its own session (so
//   fresh / setup / restart, which restart this process, don't kill the run). One run at a time (the page says "busy").
//   fresh and setup reset data: the page must send the typed confirm "RESET". Every run is logged to kit-runs.log.
// - Slips: /kit/slips (newest, text inline, jobs printed vs cancelled), /kit/slips/<file> (one slip). Read-only, only
//   plain file names inside qa-local/slips/.
// - Questions: "Ask the kit operator" → qa-local/inbox.md; `qa.sh inbox` / `qa.sh answer <n> "<text>"` on the laptop.
// Guard: the Control server listens on 127.0.0.1 only; every /kit request must have Host localhost:3399, and every POST
// an Origin of http://localhost:3399 (another site open in the browser can't press a button). DEMO DATA only.

const HOST = `localhost:${PORTS.control}`;
const ORIGIN = `http://${HOST}`;
const STATE = join(QA, process.env['QA_KIT'] === 'b' ? '.state-b' : '.state');
const RUN_JSON = join(STATE, 'kit-run.json');
const RUN_OUT = join(STATE, 'kit-run.out');
const KIT_RUN = join(QA, 'kit-run.sh');
/** QA25: the real tablet's screenshots (tools/qa/device.sh shot), read-only */
const SHOTS = join(SLIPS, 'device');
const SHOT_FILE = /^\d{6}-\d{6}\.png$/;
/** QA25: text logs the device tester keeps beside the shots (e.g. qa25-waiter-log.md), read-only */
const LOG_FILE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}\.(md|txt)$/;
function deviceLogs(): string[] {
  if (!existsSync(SHOTS)) return [];
  return readdirSync(SHOTS).filter((f) => LOG_FILE.test(f)).sort();
}
function shotFiles(): string[] {
  if (!existsSync(SHOTS)) return [];
  return readdirSync(SHOTS).filter((f) => SHOT_FILE.test(f)).sort().reverse();
}

interface Button {
  label: string;
  args: (v: { n: number; time: string }) => string[];
  reset?: true;
  number?: true;
  /** QA22: takes the HH:MM box (validated: 00:00–23:59) */
  time?: true;
}
/** the ONLY commands the page can run (id → fixed qa.sh arguments) */
const BUTTONS: Record<string, Button> = {
  health: { label: 'health', args: () => ['health'] },
  slips: { label: 'slips', args: ({ n }) => ['slips', String(n)], number: true },
  'dump-slips': { label: 'dump-slips', args: () => ['dump-slips'] },
  rush: { label: 'rush (reseeds a busy day)', args: () => ['rush'] },
  dinein: { label: 'dinein (reseeds mid-service)', args: () => ['dinein'] },
  // UX audit (2026-12-14): fresh + the Pass / manager-phone rush (tools/qa/seed-rush.sh)
  'seed-rush': { label: 'Seed rush (UX audit)', args: () => ['seed-rush'] },
  // QA22: "unreachable" = the fake printer stops listening, so the hub's connect fails and the jobs wait as Not printed
  'printer-off-kitchen': { label: 'Kitchen printer: unreachable', args: () => ['printer', 'off', 'kitchen'] },
  'printer-on-kitchen': { label: 'Kitchen printer: back', args: () => ['printer', 'on', 'kitchen'] },
  'printer-off-counter': { label: 'Counter printer: unreachable', args: () => ['printer', 'off', 'counter'] },
  'printer-on-counter': { label: 'Counter printer: back', args: () => ['printer', 'on', 'counter'] },
  'drawerlimit-low': { label: 'drawerlimit low (Rs 20,000)', args: () => ['drawerlimit', 'low'] },
  'drawerlimit-high': { label: 'drawerlimit high (Rs 100,000)', args: () => ['drawerlimit', 'high'] },
  restart: { label: 'restart (same data)', args: () => ['restart'] },
  // QA25: LAN access (ufw, the local subnet only) and the owner's real tablet over wireless adb (fixed subcommands)
  'lan-on': { label: 'LAN access: on (local subnet)', args: () => ['lan', 'on'] },
  'lan-off': { label: 'LAN access: off', args: () => ['lan', 'off'] },
  'lan-status': { label: 'LAN access: status', args: () => ['lan', 'status'] },
  'device-connect': { label: 'Tablet: connect', args: () => ['device', 'connect'] },
  'device-shot': { label: 'tablet: screenshot', args: () => ['device', 'shot'] },
  'device-wifi60': { label: 'tablet: Wi-Fi off 60 s (adb lost after: owner re-enables Wireless debugging, then Tablet: connect)', args: () => ['device', 'wifi-off-60'] },
  'device-sleep': { label: 'tablet: sleep', args: () => ['device', 'sleep'] },
  'device-wake': { label: 'tablet: wake', args: () => ['device', 'wake'] },
  'device-status': { label: 'tablet: status', args: () => ['device', 'status'] },
  // QA22: the hub's clock, forward only (qa.sh clock; restarts the hub, data kept; real time again on the next reset)
  'clock-show': { label: 'hub clock: show', args: () => ['clock', 'show'] },
  'clock-set': { label: 'hub clock: set to', args: ({ time }) => ['clock', time], time: true },
  'clock-30m': { label: 'hub clock: +30 min', args: () => ['clock', '+30m'] },
  'clock-1h': { label: 'hub clock: +1 h', args: () => ['clock', '+1h'] },
  fresh: { label: 'fresh (RESETS the data)', args: () => ['fresh'], reset: true },
  setup: { label: 'setup (REBUILDS everything)', args: () => ['setup'], reset: true },
};

type RunState = { state: 'idle' } | { state: 'running'; command: string; started: string; pid: number } | { state: 'done'; command: string; started: string; exit: number; seconds: number };

function runState(): RunState {
  if (!existsSync(RUN_JSON)) return { state: 'idle' };
  try {
    const s = JSON.parse(readFileSync(RUN_JSON, 'utf8')) as RunState;
    if (s.state === 'running') {
      try {
        process.kill(s.pid, 0);
      } catch {
        return { state: 'done', command: s.command, started: s.started, exit: -1, seconds: 0 }; // the runner died
      }
    }
    return s;
  } catch {
    return { state: 'idle' };
  }
}

/** a run started by this process and not yet written to kit-run.json by the wrapper (closes the double-click gap) */
let starting = false;
let lastRefused: string | null = null;

function startRun(id: string, v: { n: number; time: string }): { ok: true; command: string } | { ok: false; status: number; error: string } {
  const b = BUTTONS[id];
  if (b === undefined) return { ok: false, status: 400, error: 'unknown command' };
  if (starting || runState().state === 'running') return { ok: false, status: 409, error: 'busy: another kit run is still going' };
  const args = b.args(v);
  starting = true;
  // setsid: the wrapper gets its own session, so the kit stopping this process's group (restart / fresh / setup) doesn't
  // stop the run; execFile, never a shell: every argument is fixed above
  lastRefused = null;
  const child = execFile('setsid', [KIT_RUN, ...args], { cwd: ROOT, shell: false }, (err) => {
    starting = false;
    // exit 75 = the wrapper found the lock held: show it on the page instead of the last finished run
    if (err !== null && (err as { code?: unknown }).code === 75) lastRefused = `busy: qa.sh ${args.join(' ')} did not run (the kit lock is held)`;
  });
  child.unref();
  // the wrapper writes kit-run.json at once; until then `starting` keeps a second click out
  setTimeout(() => {
    starting = false;
  }, 3_000).unref();
  return { ok: true, command: args.join(' ') };
}

// ------------------------------------------------------------------ slips (read-only)
const SLIP_FILE = /^\d{6}-\d{3,}-[A-Za-z0-9.+_-]+\.txt$/;
const SLIP_PARTS = /^(\d{2})(\d{2})(\d{2})-(\d{3,})-(.+?)(?:-((?:TABLE|TOKEN|token|PARKING|table|DR)-.+?))?(-USB)?(-not-printed|-printed-late)?\.txt$/;

function slipFiles(): string[] {
  if (!existsSync(SLIPS)) return [];
  return readdirSync(SLIPS)
    .filter((f) => SLIP_FILE.test(f))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
}

function jobsCheck(files: string[]): string {
  try {
    const db = hubSqlite();
    try {
      const r = db
        .prepare(`SELECT COUNT(*) AS jobs, SUM(acked_at IS NOT NULL) AS printed, SUM(acked_at IS NULL AND cancelled_at IS NULL) AS waiting FROM print_jobs`)
        .get() as { jobs: number; printed: number | null; waiting: number | null };
      const why = db.prepare(`SELECT last_error AS reason, COUNT(*) AS n FROM print_jobs WHERE cancelled_at IS NOT NULL GROUP BY last_error`).all() as Array<{ reason: string | null; n: number }>;
      const printed = r.printed ?? 0;
      const cancelled = why.reduce((s, x) => s + x.n, 0);
      const notPrinted = files.filter((f) => f.endsWith('-not-printed.txt')).length;
      const ok = files.length === printed + notPrinted;
      return `hub print jobs ${r.jobs}: printed ${printed} · not printed yet ${r.waiting ?? 0} · cancelled ${cancelled}${cancelled > 0 ? ` (${why.map((x) => `${x.reason ?? '?'} ${x.n}`).join(', ')})` : ''} · slip files ${files.length} — ${ok ? 'ok: every printed or tried job is a slip file' : 'CHECK: a slip may be missing'}`;
    } finally {
      db.close();
    }
  } catch (e) {
    return `hub print jobs: not readable (${(e as Error).message})`;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function slipsPage(n: number): string {
  const files = slipFiles();
  const rows = files.slice(0, n).map((f) => {
    const m = SLIP_PARTS.exec(f);
    const time = m === null ? '' : `${m[1]}:${m[2]}:${m[3]}`;
    const num = m?.[4] ?? '';
    const type = (m?.[5] ?? f).replace(/-/g, ' ');
    const bill = (m?.[6] ?? '').replace(/-/g, ' ');
    const flag = m?.[8] === '-not-printed' ? ' <b style="color:#b00">NOT PRINTED</b>' : m?.[8] === '-printed-late' ? ' <i>printed late</i>' : '';
    const text = readFileSync(join(SLIPS, f), 'utf8');
    return `<tr><td>#${esc(num)}</td><td>${time}</td><td>${esc(type)}${flag}</td><td>${esc(bill)}</td><td><a href="/kit/slips/${encodeURIComponent(f)}">open</a></td></tr><tr><td></td><td colspan="4"><pre>${esc(text)}</pre></td></tr>`;
  });
  return page(
    'Kit · slips',
    `<p><a href="/kit">← Kit</a> · newest ${Math.min(n, files.length)} of ${files.length} slips · <a href="/kit/slips?n=200">show 200</a>${KIT_ID === 'b' ? ' · <a href="/kit/ux-audit">UX audit gallery</a>' : ''}</p>
<p><b>${esc(jobsCheck(files))}</b></p>
<table cellpadding="4">${rows.join('')}</table>`,
  );
}

// UX audit (2026-12-14): the headless screenshots of tools/qa/ux-shots.cjs (qa-local/ux-audit/, captions in shots.json)
// and the UI contract they illustrate (docs/reviews/ux-contract-pass-manager.md), read-only
const UX = join(QA, 'ux-audit');
const UX_FILE = /^[a-z]+_\d{3,4}x\d{3,4}_(en|ur)_[a-z0-9-]+\.png$/;
const UX_DOC = join(ROOT, 'docs/reviews/ux-contract-pass-manager.md');
/** only the shots of the current run: a file must have its caption in shots.json (an older run's file is not listed) */
function uxFiles(): string[] {
  if (!existsSync(UX)) return [];
  let captioned: Record<string, string> = {};
  try {
    captioned = JSON.parse(readFileSync(join(UX, 'shots.json'), 'utf8')) as Record<string, string>;
  } catch {
    return [];
  }
  return readdirSync(UX).filter((f) => UX_FILE.test(f) && f in captioned).sort();
}
function uxPage(q: URLSearchParams): string {
  const captions = (() => {
    try {
      return JSON.parse(readFileSync(join(UX, 'shots.json'), 'utf8')) as Record<string, string>;
    } catch {
      return {} as Record<string, string>;
    }
  })();
  const want = { screen: q.get('screen') ?? '', size: q.get('size') ?? '', lang: q.get('lang') ?? '', state: q.get('state') ?? '' };
  const all = uxFiles().map((f) => {
    const [screen, size, lang, state] = f.replace(/\.png$/, '').split('_') as [string, string, string, string];
    return { f, screen, size, lang, state };
  });
  const pick = all.filter((x) => (!want.screen || x.screen === want.screen) && (!want.size || x.size === want.size) && (!want.lang || x.lang === want.lang) && (!want.state || x.state === want.state || x.state.startsWith(`${want.state}-`)));
  const chips = (key: 'screen' | 'size' | 'lang' | 'state') =>
    ['', ...new Set(all.map((x) => x[key]))]
      .map((v) => {
        const nq = new URLSearchParams({ ...want, [key]: v });
        for (const [k, val] of [...nq]) if (!val) nq.delete(k);
        return v === want[key] ? `<b>[${esc(v || 'all')}]</b>` : `<a href="/kit/ux-audit?${nq}">${esc(v || 'all')}</a>`;
      })
      .join(' ');
  const cells = pick
    .map((x) => `<figure><a href="/kit/ux-audit/${x.f}" target="_blank"><img src="/kit/ux-audit/${x.f}" loading="lazy" alt=""></a><figcaption><code>${esc(x.f)}</code><br>${esc(captions[x.f] ?? '')}</figcaption></figure>`)
    .join('');
  return page(
    'Kit · UX audit gallery',
    `<style>body{max-width:none}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}figure{margin:0;border:1px solid #ddd;padding:6px;background:#fafafa}img{width:100%;height:auto;display:block;background:#fff}figcaption{font-size:13px;margin-top:4px}</style>
<p><a href="/kit">← Kit</a> · <a href="/kit/ux-contract">the UI contract (docs/reviews/ux-contract-pass-manager.md)</a> · ${pick.length} of ${all.length} screenshots · headless Chromium at the real device sizes (tools/qa/ux-shots.cjs, audit devices only)</p>
<p>screen: ${chips('screen')}<br>size: ${chips('size')}<br>language: ${chips('lang')}<br>state: ${chips('state')}</p>
<div class="g">${cells || 'no screenshots yet: run node tools/qa/ux-shots.cjs after Seed rush'}</div>`,
  );
}

function page(title: string, body: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:15px system-ui;padding:20px;max-width:1100px}pre{background:#f6f6f6;padding:8px;font:13px ui-monospace,monospace;white-space:pre-wrap;margin:0}button{margin:3px;padding:6px 10px}td{vertical-align:top}</style><body><h2>${esc(title)} (demo)</h2>${body}`;
}

function kitPage(): string {
  const buttons = Object.entries(BUTTONS)
    .filter(([, b]) => b.reset !== true)
    .map(([id, b]) =>
      b.number === true
        ? `<span><button data-id="${id}">${esc(b.label)}</button> n <input id="n" type="number" min="1" max="200" value="20" style="width:5em"></span>`
        : b.time === true
          ? `<span><button data-id="${id}">${esc(b.label)}</button> <input id="time" placeholder="HH:MM" pattern="[0-2][0-9]:[0-5][0-9]" style="width:5em"></span>`
          : `<button data-id="${id}">${esc(b.label)}</button>`,
    )
    .join('');
  const resets = Object.entries(BUTTONS)
    .filter(([, b]) => b.reset === true)
    .map(([id, b]) => `<button data-id="${id}" data-reset="1">${esc(b.label)}</button>`)
    .join('');
  return page(
    'Kit',
    `<p><b>KIT ${KIT_ID.toUpperCase()}</b>${KIT_ID === 'b' ? ' (AUDIT, headless only)' : ''} · <a href="/">← devices</a> · <a href="/kit/slips">slips</a>${KIT_ID === 'b' ? ' · <a href="/kit/ux-audit">UX audit gallery</a> · <a href="/kit/ux-contract">UI contract</a>' : ''}</p>
<p>${KIT_LINE}</p>
<p><b>Build:</b> ${esc(buildInfo())}</p>
<h3>Run</h3><div>${buttons}</div>
<div style="margin-top:8px">Reset data: type <code>RESET</code> <input id="confirm" style="width:7em"> then ${resets}</div>
<p>Tablet screenshots (newest first): ${shotFiles().slice(0, 8).map((f) => `<a href="/kit/device/${f}" target="_blank">${f}</a>`).join(' · ') || 'none yet'}</p>
<p>Tablet logs: ${deviceLogs().map((f) => `<a href="/kit/device/${f}" target="_blank">${f}</a>`).join(' · ') || 'none yet'}</p>
<p id="status">…</p><pre id="out" style="max-height:420px;overflow:auto"></pre>
<h3>Ask the kit operator</h3>
<textarea id="q" rows="3" style="width:100%" maxlength="2000"></textarea><br><button id="ask">Save question</button> <span id="askmsg"></span>
<div id="qs"></div>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
document.querySelectorAll('button[data-id]').forEach((b) => b.onclick = async () => {
  const body = { id: b.dataset.id, n: Number($('#n').value), time: $('#time').value.trim(), confirm: $('#confirm').value };
  const r = await post('/kit/run', body);
  $('#status').textContent = r.status === 200 ? 'started: qa.sh ' + r.json.command : (r.json.error || ('refused ' + r.status));
  if (r.status === 200) $('#confirm').value = '';
  poll();
});
$('#ask').onclick = async () => {
  const r = await post('/kit/ask', { text: $('#q').value });
  $('#askmsg').textContent = r.status === 200 ? 'saved as Q' + r.json.n : (r.json.error || ('refused ' + r.status));
  if (r.status === 200) $('#q').value = '';
  questions();
};
async function poll() {
  try {
    const r = await fetch('/kit/run');
    const j = await r.json();
    const s = j.run;
    $('#status').textContent = s.state === 'idle' ? 'no run yet' : s.state === 'running'
      ? 'running: qa.sh ' + s.command + ' (since ' + s.started + ')'
      : 'done: qa.sh ' + s.command + ' · exit ' + s.exit + ' · ' + s.seconds + ' s (started ' + s.started + ')';
    const out = $('#out'); const atEnd = out.scrollTop + out.clientHeight >= out.scrollHeight - 20;
    out.textContent = j.output; if (atEnd) out.scrollTop = out.scrollHeight;
    if (j.refused) $('#status').textContent = j.refused;
    if (j.starting) $('#status').textContent = 'starting…';
    if (s.state === 'running' || j.starting) setTimeout(poll, 1000);
  } catch { $('#status').textContent = 'the control page is restarting (restart / fresh / setup): retrying…'; setTimeout(poll, 2000); }
}
async function questions() {
  try {
    const j = await (await fetch('/kit/questions')).json();
    $('#qs').innerHTML = j.questions.length === 0 ? '<p>No questions yet.</p>' : j.questions.slice().reverse().map((q) =>
      '<div style="border-top:1px solid #ddd;padding:6px 0"><b>Q' + q.n + '</b> · ' + esc(q.time) + '<pre>' + esc(q.text) + '</pre>' +
      (q.answer === null ? '<i>(waiting)</i>' : '<b>A:</b> <pre>' + esc(q.answer) + '</pre>') + '</div>').join('');
  } catch {}
}
poll(); questions(); setInterval(questions, 10000);
</script>`,
  );
}

/** one line on what the Kit tab can and can't do (the Control page header and the README say the same) */
/**
 * QA22: the build the devices get, so a tester can confirm it: the app commit the client was built from
 * (apps/client/dist/.qa-build, written by qa.sh ensure_build) and the staff / KDS bundle names (index-*.js in the
 * index.html the hub serves). Read at each request: a rebuild shows at once.
 */
export function buildInfo(): string {
  const dist = join(ROOT, 'apps', 'client', 'dist');
  const bundle = (app: string): string => {
    try {
      return /assets\/(index-[\w-]+\.js)/.exec(readFileSync(join(dist, app, 'index.html'), 'utf8'))?.[1] ?? '?';
    } catch {
      return 'not built';
    }
  };
  let made = 'commit ?';
  try {
    made = readFileSync(join(dist, '.qa-build'), 'utf8').split('\n')[1] ?? made;
  } catch {
    // built before QA22
  }
  return `${made} · staff ${bundle('staff')} · KDS ${bundle('kds')}`;
}

export const KIT_LINE =
  'Kit tab: fixed buttons only (health, slips, dump-slips, rush, dinein, printer unreachable / back, drawer limit, restart, hub clock forward, LAN access on / off, the real tablet: screenshot / Wi-Fi off 60 s / sleep / wake; fresh / setup need a typed RESET), one run at a time; read-only slips; questions to the kit operator. It can\'t run any other command, change app code, push, or reach anything but this laptop (localhost:3399 only).';

// ------------------------------------------------------------------ routing
function send(res: http.ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
  res.end(body);
}
const json = (res: http.ServerResponse, status: number, body: unknown) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(body));

function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 16_384) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as unknown;
        resolve(typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

/** handles /kit and /kit/*; false = not a kit path (the caller serves the devices page) */
export function handleKit(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  const url = new URL(req.url ?? '/', ORIGIN);
  if (url.pathname !== '/kit' && !url.pathname.startsWith('/kit/')) return false;
  // DNS-rebinding / cross-site guard: Host must be localhost:3399; a POST must come from this page's origin
  if (req.headers.host !== HOST) {
    json(res, 403, { error: `refused: open the Kit tab as ${ORIGIN}/kit` });
    return true;
  }
  if (req.method === 'POST' && req.headers.origin !== ORIGIN) {
    json(res, 403, { error: 'refused: cross-origin request' });
    return true;
  }
  void route(req, res, url).catch((e: Error) => json(res, 400, { error: e.message }));
  return true;
}

async function route(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const p = url.pathname;
  if (req.method === 'GET' && (p === '/kit' || p === '/kit/')) return send(res, 200, 'text/html; charset=utf-8', kitPage());
  if (req.method === 'GET' && p === '/kit/run') {
    const out = existsSync(RUN_OUT) ? readFileSync(RUN_OUT, 'utf8') : '';
    return json(res, 200, { run: runState(), starting, refused: lastRefused, output: out.length > 200_000 ? out.slice(-200_000) : out });
  }
  if (req.method === 'POST' && p === '/kit/run') {
    const body = await readBody(req);
    const id = typeof body['id'] === 'string' ? body['id'] : '';
    const b = BUTTONS[id];
    if (b === undefined) return json(res, 400, { error: 'unknown command' });
    let n = 20;
    if (b.number === true) {
      n = Number(body['n']);
      if (!Number.isInteger(n) || n < 1 || n > 200) return json(res, 400, { error: 'n must be a whole number 1–200' });
    }
    let time = '';
    if (b.time === true) {
      time = typeof body['time'] === 'string' ? body['time'] : '';
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return json(res, 400, { error: 'time must be HH:MM (00:00–23:59)' });
    }
    if (b.reset === true && body['confirm'] !== 'RESET') return json(res, 400, { error: `type RESET in the box to run ${id}: it resets the data` });
    const r = startRun(id, { n, time });
    return r.ok ? json(res, 200, { command: r.command }) : json(res, r.status, { error: r.error });
  }
  if (req.method === 'GET' && p.startsWith('/kit/device/')) {
    const name = p.slice('/kit/device/'.length);
    if (LOG_FILE.test(name)) {
      if (!deviceLogs().includes(name)) return json(res, 404, { error: 'no such log' });
      return send(res, 200, 'text/plain; charset=utf-8', readFileSync(join(SHOTS, name), 'utf8'));
    }
    if (!SHOT_FILE.test(name) || !shotFiles().includes(name)) return json(res, 404, { error: 'no such screenshot' });
    const png = readFileSync(join(SHOTS, name));
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return void res.end(png);
  }
  // the UX audit gallery and contract live on kit B's Kit tab only (localhost:3499)
  if (KIT_ID === 'b' && req.method === 'GET' && p === '/kit/ux-audit') return send(res, 200, 'text/html; charset=utf-8', uxPage(url.searchParams));
  if (KIT_ID === 'b' && req.method === 'GET' && p.startsWith('/kit/ux-audit/')) {
    const name = p.slice('/kit/ux-audit/'.length);
    if (!UX_FILE.test(name) || !uxFiles().includes(name)) return json(res, 404, { error: 'no such screenshot' });
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return void res.end(readFileSync(join(UX, name)));
  }
  if (KIT_ID === 'b' && req.method === 'GET' && p === '/kit/ux-contract') {
    if (!existsSync(UX_DOC)) return json(res, 404, { error: 'the contract is not written yet' });
    return send(res, 200, 'text/plain; charset=utf-8', readFileSync(UX_DOC, 'utf8'));
  }
  if (req.method === 'GET' && p === '/kit/questions') return json(res, 200, { questions: readInbox() });
  if (req.method === 'POST' && p === '/kit/ask') {
    const body = await readBody(req);
    const text = typeof body['text'] === 'string' ? body['text'] : '';
    const q = ask(text);
    return json(res, 200, { n: q.n });
  }
  if (req.method === 'GET' && p === '/kit/slips') {
    const n = Math.min(200, Math.max(1, Number(url.searchParams.get('n') ?? 30) || 30));
    return send(res, 200, 'text/html; charset=utf-8', slipsPage(n));
  }
  if (req.method === 'GET' && p.startsWith('/kit/slips/')) {
    const name = decodeURIComponent(p.slice('/kit/slips/'.length));
    if (name.includes('..') || name.includes('/') || name.includes('\\') || !SLIP_FILE.test(name) || !slipFiles().includes(name)) return json(res, 404, { error: 'no such slip' });
    return send(res, 200, 'text/html; charset=utf-8', page(`Slip ${name}`, `<p><a href="/kit/slips">← slips</a></p><pre>${esc(readFileSync(join(SLIPS, name), 'utf8'))}</pre>`));
  }
  json(res, 404, { error: 'not found' });
}
