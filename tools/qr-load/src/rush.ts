import { p95, type HubNumbers, type StaffNumbers } from './measure';
import { ITEMS, TABLES } from './restaurant';
import { Staff } from './staff';
import { newId, now, sleep, type Login } from './util';

// 02q T-20 (owner, 31 Dec 2026): a rush without phones, to see what the hub does on a real evening. No verdict.
//   - 260 orders an hour, a third of them takeaway: the dinner peak and the mix of 03a §10.6;
//   - the floor is full: a free table gets the next party, else a party that sits orders once more (after about half an hour);
//   - a party stays 55 to 75 minutes; each order has 3 to 6 dishes and four naan (our own guesses);
//   - the kitchen cooks in real time: a dish is started 5 to 40 s after it fired, is done after its own cooking time (85 to
//     105 %), and is served 30 s to 2 minutes later (a takeaway is collected 2 to 6 minutes later).

export const RUSH_ORDERS = 260;
const MIN = 60_000;
const NAAN = ITEMS.filter((i) => i.category === 6);
const DISHES = ITEMS.filter((i) => i.category !== 6);

interface Party {
  table_id: string;
  seating_id: string;
  since: number;
  leaves: number;
  rounds: number;
}
interface Dish {
  order_item_id: string;
  order_id: string;
  order_type: string;
  cook_ms: number;
}

export class Rush extends Staff {
  private readonly tables = [...TABLES];
  private readonly sitting: Party[] = [];
  private readonly due: Array<{ at: number; order_id: string; order_item_id: string }> = [];
  private n_orders = 0;

  private between(from: number, to: number): number {
    return from + this.next() * (to - from);
  }
  private later(ms: number, f: () => Promise<void>): void {
    setTimeout(() => {
      if (!this.stopped) void f();
    }, ms);
  }

  protected override async station(who: Login & { station_id: string }): Promise<void> {
    const dishes = new Map<string, Dish>();
    const fired = new Set<string>();
    const cook = (d: Dish): void =>
      this.later(this.between(5_000, 40_000), async () => {
        if ((await this.run(who, 'StartItem', { order_item_id: d.order_item_id })) === null) return;
        this.later(d.cook_ms * this.between(0.85, 1.05), async () => {
          if ((await this.run(who, 'DoneItem', { order_item_id: d.order_item_id, confirm: true })) === null) return;
          this.due.push({ at: now() + (d.order_type === 'takeaway' ? this.between(2 * MIN, 6 * MIN) : this.between(30_000, 2 * MIN)), order_id: d.order_id, order_item_id: d.order_item_id });
        });
      });
    // a line's details and its fire come in two frames, in either order
    const both = (id: string): void => {
      const d = dishes.get(id);
      if (d === undefined || !fired.has(id)) return;
      dishes.delete(id);
      fired.delete(id);
      cook(d);
    };
    await this.screen(who, (f) => {
      if (f.type === 'kds_lines') {
        for (const d of f['lines'] as Dish[]) {
          dishes.set(d.order_item_id, d);
          both(d.order_item_id);
        }
        return;
      }
      const e = f['event'] as { event_type: string; payload: { order_item_ids?: string[] } } | undefined;
      if (e?.event_type !== 'FireDispatched') return;
      for (const id of e.payload.order_item_ids ?? []) {
        fired.add(id);
        both(id);
      }
    });
  }

  private async serveDue(): Promise<void> {
    while (!this.stopped) {
      await sleep(3000);
      const orders = new Map<string, string[]>();
      for (let i = 0; i < this.due.length; ) {
        const d = this.due[i]!;
        if (d.at > now() || (orders.size === 20 && !orders.has(d.order_id))) i += 1;
        else {
          orders.set(d.order_id, [...(orders.get(d.order_id) ?? []), d.order_item_id]);
          this.due.splice(i, 1);
        }
      }
      if (orders.size > 0) await this.run(this.logins.pass, 'MarkServed', { lines: [...orders].map(([order_id, order_item_ids]) => ({ order_id, order_item_ids })) });
    }
  }

  private lines(): Array<{ order_item_id: string; item_id: string; quantity: number }> {
    const one = (from: typeof ITEMS, quantity: number) => ({ order_item_id: newId(), item_id: from[Math.floor(this.next() * from.length)]!.item_id, quantity });
    return [...Array.from({ length: 3 + Math.floor(this.next() * 4) }, () => one(DISHES, 1)), one(NAAN, 4)];
  }

  private async pay(bill_ref: Record<string, string>, query: string): Promise<boolean> {
    const { cashier } = this.logins;
    const read = () => this.read<{ splits: Array<{ dues: { cash_due_minor: number }; totals: { as_paid: { total_minor: number } } }> }>(cashier, `bill?${query}`);
    const due = (await read())?.splits[0]?.dues.cash_due_minor;
    if (due === undefined || (await this.run(cashier, 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due })) === null) return false;
    const total = (await read())?.splits[0]?.totals.as_paid.total_minor;
    return total !== undefined && (await this.run(cashier, 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: total })) !== null;
  }

  private async nextOrder(): Promise<void> {
    const n = this.n_orders++;
    const order_id = newId();
    if (n % 3 === 2) {
      if ((await this.run(this.logins.cashier, 'SubmitOrder', { order_id, order_type: 'takeaway', lines: this.lines() })) !== null) await this.pay({ order_id }, `order_id=${order_id}`);
      return;
    }
    const who = this.logins.waiters[n % this.logins.waiters.length]!;
    const table_id = this.tables.shift();
    if (table_id !== undefined) {
      const r = await this.run(who, 'SubmitOrder', { order_id, order_type: 'dine_in', open_table: { table_id, party_size: 4 }, lines: this.lines() });
      if (r === null) return void this.tables.push(table_id);
      this.sitting.push({ table_id, seating_id: r['seating_id'] as string, since: now(), leaves: now() + this.between(55 * MIN, 75 * MIN), rounds: 1 });
      return;
    }
    // the full floor: the party with the fewest rounds, of those the one that sits longest, and not one about to leave
    const p = this.sitting.filter((x) => x.leaves - now() > 25 * MIN).sort((a, b) => a.rounds - b.rounds || a.since - b.since)[0];
    if (p === undefined) return;
    p.rounds += 1;
    await this.run(who, 'SubmitOrder', { order_id, order_type: 'dine_in', table_id: p.table_id, seating_id: p.seating_id, lines: this.lines() });
  }

  private async nextBill(): Promise<void> {
    const i = this.sitting.findIndex((p) => p.leaves <= now());
    if (i < 0) return;
    const [p] = this.sitting.splice(i, 1);
    if (!(await this.pay({ seating_id: p!.seating_id }, `seating_id=${p!.seating_id}`))) return;
    if ((await this.run(this.logins.waiters[0]!, 'CleanTable', { table_id: p!.table_id, seating_id: p!.seating_id, unserved_ok: true })) !== null) this.tables.push(p!.table_id);
  }

  override async start(): Promise<void> {
    await this.open();
    this.running.push(this.serveDue(), this.pace(3_600_000 / this.orders_an_hour, 0, () => this.nextOrder()), this.pace(10_000, 5_000, () => this.nextBill()));
  }
}

export interface Slice {
  /** minutes since the start, at its end */
  minute: number;
  hub: HubNumbers;
  staff: StaffNumbers;
}

const middle = (xs: readonly number[]): number | null => (xs.length === 0 ? null : [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1]!);
const ms = (x: number | null): string => (x === null ? '-' : x.toFixed(0));

/** by three minutes, and the whole: p50 / p95 with how often */
export function rushText(slices: readonly Slice[], build: string, orders: number): string {
  const row = (name: string, of: readonly Slice[]): string => {
    const all = (c: 'SubmitOrder' | 'CloseSplit' | 'other'): number[] => of.flatMap((s) => s.staff[c]);
    const cell = (c: 'SubmitOrder' | 'CloseSplit' | 'other'): string => `${ms(middle(all(c)))} / ${ms(p95(all(c)))} (${all(c).length})`;
    return `| ${name} | ${cell('SubmitOrder')} | ${cell('CloseSplit')} | ${cell('other')} | ${Math.max(0, ...of.map((s) => s.hub.longest_pause_ms)).toFixed(0)} | ${of.at(-1)?.hub.dishes_held ?? 0} | ${(of.reduce((n, s) => n + s.hub.hub_cpu_pct, 0) / Math.max(1, of.length)).toFixed(1)} |`;
  };
  const errors: Record<string, number> = {};
  for (const s of slices) for (const [k, n] of Object.entries(s.staff.errors)) errors[k] = (errors[k] ?? 0) + n;
  return [
    `A rush without phones: ${orders} orders an hour, build ${build}. Times in ms: p50 / p95 (how often).`,
    '',
    '| Minutes | SubmitOrder | CloseSplit | Other staff commands | Longest pause | Dishes held at the end | Hub, % of one processor |',
    '|---|---|---|---|---|---|---|',
    ...slices.map((s, i) => row(`${slices[i - 1]?.minute ?? 0}-${s.minute}`, [s])),
    row('all', slices),
    '',
    `Staff errors: ${Object.keys(errors).length === 0 ? 'none' : Object.entries(errors).map(([k, n]) => `${k}: ${n}`).join(', ')}`,
    '',
  ].join('\n');
}
