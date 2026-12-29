/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, real ids, Node's own globals */
// The findings board: one JSON file, a few plain pages. QA writes a finding, the fixer answers under it, nobody carries messages.
import { execFileSync } from 'node:child_process';
import { at, AREAS, BOARD, DEVICES, DISH, EMULATOR_PORT, PEOPLE, readJson, REPO, RIDERS, writeSafe } from './lib.mjs';

const FILE = at('findings.json');
export const load = () => readJson(FILE, { findings: [], messages: [], results: [] });
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Karachi' }).slice(0, 16);
/** The parts a finding must have, or it is not finished (docs/plans/12r-prompt-qa.md, ON ANY BUG KEEP DIGGING). */
const PARTS = [
  ['did', 'What you did, tap by tap'],
  ['saw', 'What you saw (screenshot name, exact words, amounts)'],
  ['correct', 'What is CORRECT, with numbers and the rule (RC-8, §3.7a row 6 …)'],
  ['broken', 'The ONE broken piece, and what you changed to find it'],
  ['works', 'What you proved WORKING around it'],
  ['flows', 'Connected flows: board, settle, drawer, day close, audit, phone, ledger: which are wrong too, which are right'],
  ['next', 'What you expect to break next because of it, and whether it did'],
];
const STATES = { OPEN: 'new', FIXED: 'the fixer says so, with the commit', CLOSED: 'QA has seen it right on the screen', REOPENED: 'QA has seen it wrong again', 'FOR THE LEAD': 'reopened twice, or the spec is wrong', ANSWERED: 'a decision, in the owner\'s own words', LATER: 'the lead leaves it' };
const need = (x, what) => {
  const t = String(x ?? '').trim();
  if (t === '') throw new Error(`missing: ${what}`);
  return t;
};

/** One change of the file, in one write. Returns what to say. */
export function save(data, what, f) {
  let said;
  if (what === 'finding') {
    const kind = need(f.kind, 'A, B or C');
    if (!['A', 'B', 'C'].includes(kind)) throw new Error('A, B or C');
    if (kind === 'A') for (const [k, label] of PARTS) need(f[k], label);
    const id = `R-${String(data.findings.length + 1).padStart(2, '0')}`;
    data.findings.push({ id, kind, state: 'OPEN', title: need(f.title, 'a title'), severity: need(f.severity, 'blocker, major or minor'), phase: f.phase ?? '', where: f.where ?? '', commit: commit(), reopened: 0, ...Object.fromEntries(PARTS.map(([k]) => [k, (f[k] ?? '').trim()])), log: [{ at: now(), text: 'written down' }] });
    said = id;
  } else if (what === 'set') {
    const x = data.findings.find((y) => y.id === f.id);
    if (x === undefined) throw new Error(`no finding ${f.id}`);
    let state = need(f.state, 'a state');
    if (!(state in STATES)) throw new Error(`a state is one of: ${Object.keys(STATES).join(', ')}`);
    const text = (f.text ?? '').trim();
    if (['FIXED', 'ANSWERED', 'REOPENED'].includes(state)) need(text, state === 'FIXED' ? 'the commit and the cause' : state === 'ANSWERED' ? 'the owner\'s exact words' : 'what is still wrong');
    if (x.kind === 'B' && state === 'FIXED') throw new Error('a decision is ANSWERED, not fixed');
    if (state === 'REOPENED' && (x.reopened += 1) >= 2) state = 'FOR THE LEAD';
    x.state = state;
    x.log.push({ at: now(), text: `${state}${text === '' ? '' : `: ${text}`}` });
    said = `${x.id} is ${state}`;
  } else if (what === 'say') {
    data.messages.push({ at: now(), commit: commit(), text: need(f.text, 'a text') });
    said = 'said';
  } else if (what === 'result') {
    data.results.push({ at: now(), commit: commit(), scenario: need(f.scenario, 'the number of the scenario'), result: need(f.result, 'ok, or the number of the finding'), where: f.where ?? '' });
    said = 'saved';
  } else throw new Error('no such page');
  writeSafe(FILE, JSON.stringify(data, null, 1));
  return said;
}
let seen = null;
export const commit = () => (seen ??= execFileSync('git', ['-C', REPO, 'log', '-1', '--format=%h'], { encoding: 'utf8' }).trim());
const open = (x) => !['CLOSED', 'ANSWERED', 'LATER'].includes(x.state);
export function count(d = load()) {
  const n = (k, s) => d.findings.filter((x) => x.kind === k && open(x) && (s === undefined || x.severity === s)).length;
  return `open: A ${n('A')} (${n('A', 'blocker')} blocker, ${n('A', 'major')} major), B ${n('B')}, C ${n('C')}; ${d.findings.length} in all; ${d.results.length} results; last message: ${d.messages.at(-1)?.text ?? 'none'}`;
}
/** For the status file, by the fixer with every push. */
export function asText(d = load()) {
  return [`Kit at ${now()}, commit ${commit()}. ${count(d)}`, '', ...d.findings.map((x) => `- **${x.id}** ${x.kind} ${x.severity} · ${x.state} · ${x.title}${open(x) ? '' : ` (${x.log.at(-1).text})`}`)].join('\n');
}

// ---------------------------------------------------------------- the pages
const e = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const field = (n, label, big) => `<label>${e(label)}${big ? `<textarea name="${n}" rows="2"></textarea>` : `<input name="${n}">`}</label>`;
const choose = (n, xs) => `<select name="${n}">${xs.map((x) => `<option>${e(x)}</option>`).join('')}</select>`;
const form = (to, back, inner, button) => `<form method="post" action="${to}"><input type="hidden" name="back" value="${e(back)}">${inner}<button>${e(button)}</button></form>`;
const table = (head, rows) => `<table><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const link = (port, path = '/qa/device') => `<a href="http://localhost:${port}${path}" target="_blank">localhost:${port}${path}</a>`;

const PAGES = {
  '/': (d) => `<p class="big">${e(count(d))}</p>${table(['No.', 'Kind', 'Severity', 'State', 'Phase', 'What'], [...d.findings].reverse().sort((a, b) => Number(open(b)) - Number(open(a))).map((x) => [`<a href="/one?id=${x.id}">${x.id}</a>`, x.kind, e(x.severity), `<b class="${open(x) ? 'open' : ''}">${e(x.state)}</b>`, e(x.phase), e(x.title)]))}`,
  '/new': () => form('/finding', '/', `<p>A = the spec or a picture says X, the screen does Y. B = the owner decides. C = the kit itself. An A needs every part below; the kit refuses it without.</p><label>Kind ${choose('kind', ['A', 'B', 'C'])}</label><label>Severity ${choose('severity', ['blocker', 'major', 'minor'])}</label>${field('title', 'Title: the broken piece in one line')}${field('phase', 'Phase and scenario number')}${field('where', 'Device, size, language, person')}${PARTS.map(([k, l]) => field(k, l, true)).join('')}`, 'Write it down'),
  '/one': (d, url) => {
    const x = d.findings.find((y) => y.id === url.searchParams.get('id'));
    if (x === undefined) return '<p>no such finding</p>';
    return `<h2>${x.id} ${e(x.title)}</h2><p>${x.kind}, ${e(x.severity)}, <b>${e(x.state)}</b>, phase ${e(x.phase)}, ${e(x.where)}, commit ${e(x.commit)}</p>${PARTS.map(([k, l]) => (x[k] ? `<h3>${e(l)}</h3><pre>${e(x[k])}</pre>` : '')).join('')}<h3>What happened to it</h3><ul>${x.log.map((l) => `<li>${e(l.at)} ${e(l.text)}</li>`).join('')}</ul>${form('/set', `/one?id=${x.id}`, `<input type="hidden" name="id" value="${x.id}"><label>State ${choose('state', Object.keys(STATES))}</label>${field('text', 'Commit and cause, the owner\'s words, or what is still wrong', true)}`, 'Set')}${table(['State', 'Means'], Object.entries(STATES).map((r) => r.map(e)))}`;
  },
  '/messages': (d) => form('/say', '/messages', field('text', 'KIT READY, RESTART READY, QA CLEAN, or a question to the other session'), 'Say it') + table(['When', 'Commit', 'What'], [...d.messages].reverse().map((m) => [e(m.at), e(m.commit), e(m.text)])),
  '/checklist': (d) => form('/result', '/checklist', `${field('scenario', 'Scenario, e.g. 3.12')}${field('where', 'Size and language')}${field('result', 'ok, or the number of the finding')}`, 'Save') + table(['When', 'Commit', 'Scenario', 'Where', 'Result'], [...d.results].reverse().map((r) => [r.at, r.commit, r.scenario, r.where, r.result].map(e))),
  '/devices': (_d, _u, { doors }) =>
    `<p>Open a device's link once: this Chrome then is that device at that address. Opening it again makes it new. A rider's phone lives in its tab: a reload is the app killed and opened again, a closed tab is a phone that lost everything.</p>
${table(['Address', 'Device', 'What for'], [...DEVICES.map((x) => [link(x.port), e(x.name ?? 'Hub PC'), e(x.what)]), ...RIDERS.map((x) => [link(x.port), `${x.name}'s phone`, `rider; his screens: ${link(x.port, '/rider/')} (without the link above the phone is new and asks for the address: 127.0.0.1)`]), [`localhost:${EMULATOR_PORT}`, 'for the emulator', 'the app there: 10.0.2.2:3319']])}
<h3>Exact sizes</h3><p>A Chrome window stops at 500 px. These frames do not. Open the device's link in a normal tab first (not for a rider: his frame has a phone of its own).</p><p>${[...DEVICES.filter((x) => x.name !== null), ...RIDERS.map((r) => ({ port: r.port, name: r.name }))].map((x) => `${e(x.name)}: ${[[1280, 800], [800, 1280], [390, 844], [360, 640]].map(([w, h]) => `<a target="_blank" href="/size?port=${x.port}&w=${w}&h=${h}">${w}×${h}</a>`).join(' ')}`).join('<br>')}</p>
<h3>People (demo)</h3>${table(['Name', 'PIN', 'Who'], PEOPLE.map((p) => [e(p.name), p.pin, e(p.what)]))}<h3>Prices</h3>
${table(['', 'In cash (+16 %)', 'JazzCash, Easypaisa, card (+5 %)'], [1, 2, 3].map((n) => [`${n} ${DISH.name}`, `Rs ${(n * DISH.rupees * 1.16).toLocaleString('en')}`, `Rs ${(n * DISH.rupees * 1.05).toLocaleString('en')}`]))}<p>Delivery: ${AREAS.map((a) => `${a.name} Rs ${a.charge}`).join(', ')}. No tax on it.</p>
<p>${doors.filter((x) => x.rider !== null).map((x) => `${x.rider}: ${x.wifi ? 'signal' : '<b class="open">no signal</b>'}`).join(' · ')}</p>`,
  '/actions': (_d, _u, { doors, running }) =>
    `${doors.filter((x) => x.rider !== null).map((x) => form('/ask', '/actions', `<input type="hidden" name="what" value="wifi"><input type="hidden" name="name" value="${x.rider}"><input type="hidden" name="value" value="${x.wifi ? 'off' : 'on'}">`, `${x.rider}: ${x.wifi ? 'take the signal away' : 'give the signal back'}`)).join('')}
${doors.filter((x) => x.key !== null && x.key !== 'console').map((x) => form('/ask', '/actions', `<input type="hidden" name="what" value="lose"><input type="hidden" name="name" value="${e(x.key)}">`, `${x.name}: lose the next answer`)).join('')}<hr>
${['order 1', 'order 3 --foods 2', 'order 1 --paid', 'evening', 'move Owais 10', 'ledger', 'hub-stop', 'hub-start'].map((l) => form('/run', '/actions', `<input type="hidden" name="line" value="${l}">`, l)).join('')}
${form('/run', '/actions', field('line', 'order, evening, move, ledger, hub-stop or hub-start, with what follows'), 'Run')}<pre>${e(running)}</pre>`,
  '/size': (_d, url) => {
    const [port, w, h] = ['port', 'w', 'h'].map((k) => Number(url.searchParams.get(k)));
    if (![...DEVICES, ...RIDERS].some((x) => x.port === port) || !(w >= 300 && w <= 2000 && h >= 300 && h <= 2000)) return '<p>which device?</p>';
    const src = `http://localhost:${port}/${RIDERS.some((r) => r.port === port) ? 'qa/device' : 'staff/'}`;
    return `<p>${w} × ${h} <button onclick="const f=document.querySelector('iframe');[f.width,f.height]=[f.height,f.width]">turn</button></p><iframe src="${src}" width="${w}" height="${h}" style="border:2px solid #333"></iframe>`;
  },
};
export function board(url, live) {
  const page = PAGES[url.pathname] ?? PAGES['/'];
  return `<!doctype html><meta charset="utf-8"><title>Rider QA</title><style>body{font:16px system-ui;margin:16px;max-width:1500px}nav a{margin-right:18px;font-weight:600}table{border-collapse:collapse;margin:10px 0}td,th{border:1px solid #bbb;padding:5px 9px;text-align:left;vertical-align:top}label{display:block;margin:8px 0}input:not([type=hidden]),textarea{width:min(900px,95%);display:block;font:inherit;padding:5px}button{font:inherit;padding:7px 13px;margin:4px 6px 4px 0}form{display:inline-block;vertical-align:top;max-width:100%}pre{white-space:pre-wrap;background:#f4f4f4;padding:9px}.open{color:#b00}.big{font-size:19px}</style>
<nav><a href="/">Findings</a><a href="/new">New finding</a><a href="/messages">Messages</a><a href="/checklist">Checklist</a><a href="/devices">Devices, people, prices</a><a href="/actions">Actions</a> <small>commit ${e(commit())}, port ${BOARD}</small></nav><hr>${page(load(), url, live)}`;
}
