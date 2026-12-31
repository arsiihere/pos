import { Agent, request } from 'node:http';
import { toKebab } from '../../../apps/hub/src/commands/registry';
import type { StaffNumbers } from './measure';
import { BRANCH, ITEMS, rng, STAFF_TABLES, TENANT } from './restaurant';
import { count, newId, now, round, sleep, type Login, type Logins } from './util';

// 02q T-20: the staff's evening, the same in both halves: orders and closed bills at a steady pace, the kitchen's steps for
// whatever comes, and the open screens (their sockets, and the reads they make when something changes).

const agent = new Agent({ keepAlive: true, maxSockets: 32 });
interface Answer {
  data?: { result?: Record<string, unknown> } & Record<string, unknown>;
  error?: { code: string };
}

function call(port: number, who: Login, method: string, path: string, body?: unknown): Promise<{ status: number; body: Answer }> {
  return new Promise((ok, no) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const r = request({ host: '127.0.0.1', port, method, path, agent, timeout: 60_000, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.session, ...(text === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }) } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d)).on('error', no).on('end', () => {
        try {
          ok({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(parts).toString() || '{}') as Answer });
        } catch (e) {
          no(e as Error);
        }
      });
    });
    r.on('timeout', () => r.destroy(new Error('no answer in 60 s'))).on('error', no).end(text);
  });
}

interface Party {
  table_id: string;
  seating_id: string;
  order_id: string;
}

export class Staff {
  private n: StaffNumbers = { SubmitOrder: [], CloseSplit: [], other: [], errors: {} };
  protected readonly next = rng(7);
  private readonly free = [...STAFF_TABLES];
  private readonly parties: Party[] = [];
  protected stopped = false;
  protected running: Array<Promise<void>> = [];
  private readonly toServe = new Map<string, string[]>();
  private turn = 0;

  constructor(
    private readonly port: number,
    protected readonly logins: Logins,
    protected readonly orders_an_hour: number,
  ) {}

  take(): StaffNumbers {
    const n = this.n;
    this.n = { SubmitOrder: [], CloseSplit: [], other: [], errors: {} };
    return n;
  }

  /** null = refused, and counted */
  protected async run(who: Login, command_type: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const n = this.n;
    const at = now();
    try {
      const r = await call(this.port, who, 'POST', `/commands/${toKebab(command_type)}`, { command_id: newId(), tenant_id: TENANT, branch_id: BRANCH, command_type, payload, occurred_at: new Date().getTime(), actor_id: who.staff_id, device_id: who.device_id });
      (command_type === 'SubmitOrder' || command_type === 'CloseSplit' ? n[command_type] : n.other).push(round(now() - at));
      if (r.status === 200) return r.body.data?.result ?? {};
      count(n.errors, `${command_type} ${r.body.error?.code ?? r.status}`);
    } catch (e) {
      count(n.errors, `${command_type} ${(e as NodeJS.ErrnoException).code ?? 'NO_ANSWER'}`);
    }
    return null;
  }
  protected async read<T>(who: Login, path: string): Promise<T | null> {
    const n = this.n;
    try {
      const r = await call(this.port, who, 'GET', `/queries/${path}`);
      if (r.status === 200) return r.body.data as T;
      count(n.errors, `read ${path.split('?')[0]} ${r.body.error?.code ?? r.status}`);
    } catch {
      count(n.errors, `read ${path.split('?')[0]} NO_ANSWER`);
    }
    return null;
  }

  /** an open screen: its socket, and what it reads again (at most once a second) when something changed */
  protected screen(who: Login, frame: (f: { type: string } & Record<string, unknown>) => void, again?: string): Promise<void> {
    return new Promise((ok, no) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}/ws`);
      let due = false;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', device_token: who.token, session_token: who.session }));
      ws.onmessage = (m) => {
        const f = JSON.parse(String(m.data)) as { type: string } & Record<string, unknown>;
        if (f.type === 'catch_up') ok();
        frame(f);
        if (again === undefined || f.type !== 'event' || due) return;
        due = true;
        setTimeout(() => {
          due = false;
          if (!this.stopped) void this.read(who, again);
        }, 1000);
      };
      ws.onclose = (e) => {
        if (!this.stopped) count(this.n.errors, `socket closed ${e.code}`);
        no(new Error(`a staff screen could not connect (${e.code})`));
      };
    });
  }

  protected async station(who: Login & { station_id: string }): Promise<void> {
    const seen = new Map<string, 'new' | 'started' | 'done'>();
    const lines: Array<{ order_item_id: string; order_id: string }> = [];
    await this.screen(who, (f) => {
      if (f.type !== 'kds_lines') return;
      for (const l of f['lines'] as typeof lines) {
        if (seen.has(l.order_item_id)) continue;
        seen.set(l.order_item_id, 'new');
        lines.push(l);
      }
    });
    this.running.push(
      (async () => {
        while (!this.stopped) {
          await sleep(200);
          const l = lines.shift();
          if (l === undefined) continue;
          // one tap may start or finish a whole load
          if (seen.get(l.order_item_id) === 'new') {
            const r = await this.run(who, 'StartItem', { order_item_id: l.order_item_id, early: true });
            for (const id of (r?.['started'] ?? []) as string[]) seen.set(id, 'started');
          }
          if (seen.get(l.order_item_id) === 'started') {
            const r = await this.run(who, 'DoneItem', { order_item_id: l.order_item_id, confirm: true });
            for (const id of (r?.['done'] ?? []) as string[]) seen.set(id, 'done');
          }
          if (seen.get(l.order_item_id) === 'done') this.toServe.set(l.order_id, [...(this.toServe.get(l.order_id) ?? []), l.order_item_id]);
        }
      })(),
    );
  }

  private async serve(): Promise<void> {
    while (!this.stopped) {
      await sleep(2000);
      const ready = [...this.toServe].slice(0, 20);
      for (const [id] of ready) this.toServe.delete(id);
      if (ready.length > 0) await this.run(this.logins.pass, 'MarkServed', { lines: ready.map(([order_id, order_item_ids]) => ({ order_id, order_item_ids })) });
    }
  }

  private async order(): Promise<void> {
    const table_id = this.free.shift();
    if (table_id === undefined) return;
    const who = this.logins.waiters[this.turn++ % this.logins.waiters.length]!;
    const order_id = newId();
    const lines = Array.from({ length: 3 + Math.floor(this.next() * 4) }, () => ({ order_item_id: newId(), item_id: ITEMS[Math.floor(this.next() * ITEMS.length)]!.item_id, quantity: 1 + Math.floor(this.next() * 2) }));
    const r = await this.run(who, 'SubmitOrder', { order_id, order_type: 'dine_in', open_table: { table_id, party_size: 4 }, lines });
    if (r === null) return void this.free.push(table_id);
    this.parties.push({ table_id, seating_id: r['seating_id'] as string, order_id });
    await this.read(who, `seating-orders?seating_id=${r['seating_id'] as string}`);
  }

  private async bill(): Promise<void> {
    const p = this.parties.shift();
    if (p === undefined) return;
    const { cashier } = this.logins;
    const bill_ref = { seating_id: p.seating_id };
    const read = () => this.read<{ splits: Array<{ dues: { cash_due_minor: number }; totals: { as_paid: { total_minor: number } } }> }>(cashier, `bill?seating_id=${p.seating_id}`);
    const due = (await read())?.splits[0]?.dues.cash_due_minor;
    if (due === undefined) return;
    if ((await this.run(cashier, 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due })) === null) return;
    const total = (await read())?.splits[0]?.totals.as_paid.total_minor;
    if (total === undefined || (await this.run(cashier, 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total })) === null) return;
    if ((await this.run(this.logins.waiters[0]!, 'CleanTable', { table_id: p.table_id, seating_id: p.seating_id, unserved_ok: true })) !== null) this.free.push(p.table_id);
  }

  /** the day, the drawer and the open screens */
  protected async open(): Promise<void> {
    const { waiters, cashier, pass, stations } = this.logins;
    if ((await this.run(cashier, 'OpenBusinessDay', {})) === null || (await this.run(cashier, 'OpenShift', { float_minor: 500_000, as_drawer: true })) === null) throw new Error(`the day could not be opened: ${JSON.stringify(this.n.errors)}`);
    const quiet = (): void => undefined;
    await Promise.all([...waiters.map((w, i) => this.screen(w, quiet, `table-map?floor_id=F${(i % 4) + 1}`)), this.screen(cashier, quiet, 'open-bills'), this.screen(pass, quiet), ...stations.map((s) => this.station(s))]);
  }

  /** `f` every `gap` ms until `stop`, the first time after `first` ms */
  protected async pace(gap: number, first: number, f: () => Promise<void>): Promise<void> {
    const from = now() + first;
    for (let i = 0; !this.stopped; i += 1) {
      while (!this.stopped && now() < from + i * gap) await sleep(Math.min(250, Math.max(1, from + i * gap - now())));
      if (!this.stopped) await f();
    }
  }

  /** 18 tables that eat already; then the pace goes on until `stop` */
  async start(): Promise<void> {
    await this.open();
    this.running.push(this.serve());
    for (let i = 0; i < 18; i += 1) {
      await this.order();
      await sleep(250);
    }
    const gap = 3_600_000 / this.orders_an_hour;
    this.running.push(this.pace(gap, 0, () => this.order()), this.pace(gap, gap / 2, () => this.bill()));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await Promise.race([Promise.allSettled(this.running), sleep(5000)]);
  }
}
