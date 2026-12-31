import { Agent, request, type IncomingMessage, type RequestOptions } from 'node:http';
import { connect, type Socket } from 'node:net';
import { bigsDue, type Bigs, type PhoneNumbers } from './measure';
import { BIG_CART, CODES, DEAL_ID, ITEMS, PHONE_TABLES, rng } from './restaurant';
import { count, every, newId, now, round, sleep } from './util';

// 02q T-20: 200 phones (or as many as --phones says), over HTTP as the page speaks. Every phone has an address of its own, so the limits of §7.1 stand as on
// a real evening: on the same PC 127.1.x.y; from a second computer through the test's relay, which gives the address.

/** the hub takes 2400 sockets, six a phone */
export const MOST_PHONES = 400;
const SCANS = 60;
const TAPS_A_SECOND = 5;
const SENDS_A_MINUTE = 20;
/** the last two tables have one phone each: they fill and send the largest cart */
const BIG_TABLES = PHONE_TABLES.slice(50);
const next = rng(99);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
export const addressOf = (i: number): string => `127.1.${Math.floor(i / 200) + 1}.${(i % 200) + 10}`;

export interface Way {
  /** `<address>:<port>` of the door, the only Host it answers to */
  door: { host: string; port: number };
  relay: { host: string; port: number } | null;
}
class PhoneAgent extends Agent {
  constructor(
    private readonly i: number,
    private readonly way: Way,
  ) {
    // as a browser: six to one place, the stream is one of them
    super({ keepAlive: true, maxSockets: 6 });
  }
  override createConnection(): Socket {
    const { relay, door } = this.way;
    if (relay === null) return connect({ ...door, localAddress: addressOf(this.i) });
    const s = connect(relay);
    s.write(`PHONE ${this.i}\n`);
    return s;
  }
}

interface Line {
  line_id: string;
  quantity: number | null;
}
interface View {
  cart: { lines: Line[] };
  pending: unknown;
  rounds: unknown[];
}
interface Table {
  id: string;
  phones: Phone[];
  lines: Line[];
  rounds: number;
  busy: boolean;
  /** a dish is on its way into the largest cart; how full it is, the cart itself says (an answer may get lost) */
  adding: boolean;
}
interface Reply {
  status: number;
  code: string | null;
  data: Record<string, unknown> | null;
  bytes: number;
}

class Phone {
  readonly agent: Agent;
  token = '';
  open = false;
  photos: string[] = [];
  videos: string[] = [];
  constructor(
    readonly i: number,
    readonly table: Table,
    private readonly way: Way,
    private readonly n: PhoneNumbers,
  ) {
    this.agent = new PhoneAgent(i, way);
  }

  private raw(o: RequestOptions, body?: string): Promise<IncomingMessage> {
    const headers = { host: `${this.way.door.host}:${this.way.door.port}`, 'accept-encoding': 'gzip', ...(this.token === '' ? {} : { authorization: `Bearer ${this.token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }), ...o.headers };
    return new Promise((ok, no) => {
      const r = request({ ...o, headers, agent: this.agent }, ok);
      // the hub closed an idle connection just now: a phone's browser asks again on a new one, and so do we
      r.on('error', (e: NodeJS.ErrnoException) => (r.reusedSocket && e.code === 'ECONNRESET' ? this.raw(o, body).then(ok, no) : no(e))).end(body);
    });
  }

  async call(name: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    try {
      const work = (async (): Promise<Reply> => {
        const res = await this.raw({ method, path, headers }, body === undefined ? undefined : JSON.stringify(body));
        const parts: Buffer[] = [];
        for await (const d of res) parts.push(d as Buffer);
        const all = Buffer.concat(parts);
        const json = String(res.headers['content-type'] ?? '').includes('json') && res.headers['content-encoding'] === undefined ? (JSON.parse(all.toString() || '{}') as { data?: Record<string, unknown>; error?: { code: string } }) : {};
        return { status: res.statusCode ?? 0, code: json.error?.code ?? null, data: json.data ?? null, bytes: all.length };
      })();
      const r = await Promise.race([work, sleep(30_000).then(() => null)]);
      if (r === null) throw new Error('no answer in 30 s');
      if (r.status >= 500) count(this.n.broken, `${name} ${r.code ?? r.status}`);
      else if (r.status >= 400) count(this.n.refused, `${name} ${r.code ?? r.status}`);
      return r;
    } catch (e) {
      count(this.n.broken, `${name} ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
      return { status: 0, code: null, data: null, bytes: 0 };
    }
  }

  /** the scan: the page and its files, the table, the menu, the stream, the photos of the first screens */
  async scan(): Promise<boolean> {
    const code = CODES[this.table.id]!;
    const page = await this.raw({ path: `/q/${code}` }).catch(() => null);
    if (page === null) return false;
    let html = '';
    for await (const d of page) html += String(d);
    await Promise.all([...new Set([...html.matchAll(/\/g\/assets\/[^"']+/g)].map((m) => m[0]))].map((path) => this.call('page file', 'GET', path)));
    let joined = await this.call('join', 'POST', '/g/v1/join', { code });
    // "together?" is answered; while the table's order waits its five seconds the guest taps again
    for (let i = 0; i < 6 && typeof joined.data?.['token'] !== 'string'; i += 1) {
      const ask = joined.data?.['ask'] as { visit_id: string } | undefined;
      if (ask === undefined) await sleep(3000);
      joined = await this.call('join', 'POST', '/g/v1/join', ask === undefined ? { code } : { code, together: true, asked: ask.visit_id });
    }
    if (typeof joined.data?.['token'] !== 'string') return false;
    this.token = joined.data['token'];
    // as text: the page reads it, and so do we
    const menu = await this.call('menu', 'GET', '/g/v1/menu', undefined, { 'accept-encoding': 'identity' });
    if (menu.data === null || !(await this.stream())) return false;
    this.photos = (menu.data['items'] as Array<{ photo: string | null }>).flatMap((x) => x.photo ?? []);
    this.videos = (menu.data['videos'] as Array<{ sha256: string }>).map((v) => v.sha256);
    const first = this.photos.slice(0, 30);
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (let sha = first.shift(); sha !== undefined; sha = first.shift()) await this.call('photo', 'GET', `/g/v1/media/${sha}`);
    }));
    return true;
  }

  private async stream(): Promise<boolean> {
    const res = await this.raw({ path: '/g/v1/stream', headers: { 'accept-encoding': 'identity' } }).catch(() => null);
    if (res?.statusCode !== 200) return false;
    this.open = true;
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (d: string) => {
      text += d;
      for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
        const m = /^event: view\ndata: (.*)$/s.exec(text.slice(0, end));
        text = text.slice(end + 2);
        if (m === null) continue;
        const v = JSON.parse(m[1]!) as View;
        this.table.lines = v.cart.lines;
        this.table.rounds = Math.max(this.table.rounds, v.rounds.length);
        if (v.pending === null) this.table.busy = false;
      }
    });
    const gone = (): void => {
      if (!this.open) return;
      this.open = false;
      this.n.streams_lost += 1;
    };
    res.on('close', gone).on('error', gone);
    return true;
  }

  /** as a player asks for it: two bytes, then the rest */
  async video(): Promise<boolean> {
    const path = `/g/v1/media/${pick(this.videos)}`;
    await this.call('video', 'GET', path, undefined, { range: 'bytes=0-1' });
    return (await this.call('video', 'GET', path, undefined, { range: 'bytes=0-' })).bytes === 1536 * 1024;
  }
  async more(): Promise<void> {
    await this.call('photo', 'GET', `/g/v1/media/${pick(this.photos)}`);
  }
}

export interface Control {
  waitFor(phase: 'join' | 'measure'): Promise<void>;
  joined(): Promise<void>;
  numbers(n: PhoneNumbers): Promise<void>;
}

export async function runPhones(way: Way, many: number, minutes: number, bigs_wanted: Bigs, control: Control, say: (s: string) => void): Promise<void> {
  const n: PhoneNumbers = {
    where: way.relay === null ? 'this PC' : 'a second computer', wanted: many, joined: 0, streams_open_min: many, streams_lost: 0, scans: 0, videos: 0, big_sends: 0, wanted_bigs: bigs_wanted === 'three' ? 3 : null, cart: [], quote: [], send: [],
    wanted_taps: minutes * 60 * TAPS_A_SECOND, wanted_sends: minutes * SENDS_A_MINUTE, taps: 0, sends: 0, sent_ok: 0, calls: 0, bills: 0, refused: {}, broken: {},
  };
  const tables: Table[] = PHONE_TABLES.map((id) => ({ id, phones: [], lines: [], rounds: 0, busy: false, adding: false }));
  const all = Array.from({ length: many }, (_, i) => {
    // the last 60 scan while it is measured; the two big tables are there from the start
    const t = i < BIG_TABLES.length ? tables[50 + i]! : tables[i % 50]!;
    return new Phone(i, t, way, n);
  });
  const enter = async (p: Phone): Promise<boolean> => {
    if (!(await p.scan())) return false;
    p.table.phones.push(p);
    n.joined += 1;
    return true;
  };

  await control.waitFor('join');
  say(`${many - SCANS} phones sit down ...`);
  const early = all.slice(0, many - SCANS);
  const waiting: Array<Promise<unknown>> = [];
  await every(300, early.length * 300, (at) => void waiting.push(enter(early[at / 300]!)));
  await Promise.all(waiting);
  Object.assign(n, { refused: {}, broken: {} });
  await control.joined();
  await control.waitFor('measure');

  const parties = tables.slice(0, 50);
  const bigs = tables.slice(50);
  const timed = async (into: number[], f: () => Promise<Reply>): Promise<Reply> => {
    const at = now();
    const r = await f();
    into.push(round(now() - at));
    return r;
  };
  const quote = (p: Phone, serve?: string) => timed(n.quote, () => p.call('quote', 'POST', '/g/v1/quote', serve === undefined ? {} : { serve }));
  /** the big table whose turn it is */
  let turn = 0;
  const tap = async (k: number): Promise<void> => {
    const big = bigs[turn % bigs.length]!;
    let t: Table;
    let op: Record<string, unknown>;
    if (k % 6 === 0 && !big.busy && !big.adding && big.lines.length < BIG_CART.length) {
      t = big;
      op = { kind: 'add', ...BIG_CART[big.lines.length]! };
      big.adding = true;
    } else {
      const open = parties.filter((x) => !x.busy && x.phones.length > 0);
      if (open.length === 0) return;
      t = pick(open);
      const line = t.lines.length === 0 ? null : pick(t.lines);
      const dice = next();
      if (line === null || (dice < 0.4 && t.lines.length < 12)) op = dice < 0.03 ? { kind: 'add', deal_id: DEAL_ID, deal_choices: ['D5', 'D7', 'D10'].map((item_id, i) => ({ deal_part_id: `LP${i}`, item_id })) } : { kind: 'add', item_id: pick(ITEMS).item_id };
      else if (dice < 0.6) op = { kind: 'step', line_id: line.line_id, by: 1 };
      else if (dice < 0.85) op = { kind: 'step', line_id: line.line_id, by: -1 };
      else if (dice < 0.93) op = { kind: 'set_note', line_id: line.line_id, chips: ['mild'], note: '' };
      else op = { kind: 'remove', line_id: line.line_id };
    }
    const p = pick(t.phones);
    const r = await timed(n.cart, () => p.call('cart', 'POST', '/g/v1/cart', { op_id: newId(), op }));
    if (t === big) big.adding = false;
    if (r.status !== 200) return;
    n.taps += 1;
    t.lines = (r.data!['cart'] as { lines: Line[] }).lines;
    await quote(p);
  };
  const send = async (t: Table): Promise<boolean> => {
    t.busy = true;
    const p = pick(t.phones);
    let q = await quote(p, 'sync');
    for (let i = 0; i < 3 && q.status === 200; i += 1) {
      const send_id = newId();
      const r = await timed(n.send, () => p.call('send', 'POST', '/g/v1/send', { send_id, quote_hash: q.data!['quote_hash'], serve: 'sync' }));
      if (r.status === 200) {
        n.sends += 1;
        return true;
      }
      // somebody else touched the cart in between: the page shows the new sum and asks again
      if (r.code !== 'QR_QUOTE_CHANGED') break;
      q = await quote(p, 'sync');
    }
    t.busy = false;
    return false;
  };
  const sendOne = async (at: number): Promise<void> => {
    const big = bigs[turn % bigs.length]!;
    if (big.lines.length === BIG_CART.length && !big.busy && !big.adding && n.big_sends < bigsDue(bigs_wanted, at, minutes * 60_000)) {
      turn += 1;
      if (await send(big)) {
        n.big_sends += 1;
        return;
      }
    }
    const ready = parties.filter((x) => !x.busy && x.lines.length > 0 && x.phones.length > 0).sort((a, b) => a.rounds - b.rounds);
    if (ready[0] !== undefined) await send(ready[0]);
  };
  const seated = () => parties.filter((t) => t.rounds > 0 && !t.busy && t.phones.length > 0);

  const forMs = minutes * 60_000;
  const before = tables.reduce((a, t) => a + t.rounds, 0);
  const work: Array<Promise<unknown>> = [];
  const go = (p: Promise<unknown>): void => void work.push(p);
  const late = all.slice(many - SCANS);
  let k = 0;
  let films = 0;
  await every(100, forMs, (at) => {
    if (at % (1000 / TAPS_A_SECOND) === 0) go(tap(k++));
    // the first after 3 s, so that there is something in the carts; the last one as long before the end
    if (at % (60_000 / SENDS_A_MINUTE) === 0) go(sendOne(at));
    // the first minute: 60 scans; the second: 60 videos, by the same phones
    if (at < 60_000 && at % 1000 === 0) go(enter(late[at / 1000]!).then((ok) => void (n.scans += Number(ok))));
    if (at >= 60_000 && at < 120_000 && at % 1000 === 0) {
      const p = late[films++]!;
      if (p.open) go(p.video().then((ok) => void (n.videos += Number(ok))));
    }
    if (at % 1000 === 500) {
      // somebody scrolls on; and from the second minute every phone is there
      const here = all.filter((p) => p.open);
      go(pick(here)?.more() ?? Promise.resolve());
      if (at > 65_000) n.streams_open_min = Math.min(n.streams_open_min, here.length);
    }
    if (at % 12_000 === 7000 && seated().length > 0) go(pick(pick(seated()).phones).call('call', 'POST', '/g/v1/call', { shortcut_id: pick(['water', 'spoon']) }).then((r) => void (n.calls += Number(r.status === 200))));
    if (at % 6000 === 4000 && seated().length > 0) go(pick(pick(seated()).phones).call('bill', 'GET', '/g/v1/bill').then((r) => void (n.bills += Number(r.status === 200))));
    if (at % 60_000 === 50_000 && seated().length > 0) go(pick(pick(seated()).phones).call('bill.pdf', 'GET', '/g/v1/bill.pdf'));
    // near the end, or the table's phones could order no more
    if (at === forMs - 5000 && seated().length > 0) go(pick(pick(seated()).phones).call('ask-bill', 'POST', '/g/v1/ask-bill', { mode_id: 'cash' }));
  });
  await Promise.all(work);
  await sleep(7000); // the last order waits its five seconds
  n.sent_ok = Math.min(n.sends, tables.reduce((a, t) => a + t.rounds, 0) - before);
  await control.numbers(n);
}
