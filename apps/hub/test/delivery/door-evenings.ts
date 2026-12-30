// 12r v0.10 §10.1 R8b, R15 (12r-plan 4.7): the random evenings of docs/plans/12r-pseudocode/door-money.mjs on the REAL hub commands.
// The model plays an evening with its own generator; every call it makes on its hub is written down, and is then made here on
// a real hub over HTTP: the rider's phone, two cashiers, the manager with his PIN. After each call the hub must have answered
// as the model did (accepted or refused, and the same rupees). At the end the hub's own tables are checked against the truth:
// who paid what at the doors comes from the generator, every rupee handed over after that from the hub's replies and events,
// counted here (`Ledger`), never from the model's books. `play` throws nothing on a wrong evening: it returns what is wrong.
import { SHIFTS_TABLES } from '../../src/billing/projections/shifts';
import { deliveryReport } from '../../src/billing/queries/delivery-report';
import { afterCloseOfShift, deskReport, notReceivedOfShift } from '../../src/billing/queries/desk-money';
import { branchConfig } from '../../src/sync/branch-config-holder';
import { numberCountsAt, numbersThatCount } from '../../src/billing/number-counts';
import { DELIVERY_TABLES } from '../../src/delivery/projection';
import type { Reply, Who } from '../customers/fixtures';
import { sendQueued } from '../helpers/rider-device';
import { FX } from '../orders/fixtures';
import { ALI, BILAL, CARD, JC, MANAGER, OWAIS, SANA, startDoor, ulid as newId, type DoorHub } from './door-fixtures';
// @ts-expect-error the model is plain JavaScript
import * as model from '../../../../docs/plans/12r-pseudocode/door-money.mjs';

type Args = Record<string, unknown>;
interface Call {
  m: string;
  args: unknown[];
  /** the model refused it with this code */
  code?: string;
  res?: unknown;
  /** the model's events of this call: they name its ids */
  events: Array<Args & { t: string }>;
}
interface Money {
  n: string;
  amt: number;
  mode: 'jc' | 'card';
  trip_id: string;
  /** paid once more on a trip whose payment counts or is closed (QA R-29) */
  again?: boolean;
}
export interface Door {
  id: string;
  due: { cash: number; jc: number; card: number };
  ate: boolean;
  paid: number;
  cashTo: Array<{ rider: string; trip_id: string }>;
  real: Money[];
  /** the manager carries it with a note: the money cannot be right for everybody */
  known?: boolean;
}
const Model = model as unknown as { Hub: { prototype: Record<string, (...a: unknown[]) => unknown> & { log: string[] } }; evening(seed: number): { bad: string[]; orders: Door[] } };
const METHODS = ['append', 'markDelivered', 'markCameBack', 'confirmBag', 'recordDoorPayment', 'settle', 'askReturn', 'closeRequest', 'approve', 'resolve', 'verify'] as const;

/** One evening of the model: what it asked of its hub, in order, and the truth at the doors. */
export function script(seed: number): { calls: Call[]; orders: Door[]; bad: string[] } {
  const calls: Call[] = [];
  let depth = 0;
  const proto = Model.Hub.prototype;
  const own = METHODS.map((m) => [m, proto[m]!] as const);
  for (const [m, f] of own) {
    proto[m] = function (this: { log: string[] }, ...args: unknown[]) {
      if (depth > 0) return f.apply(this, args);
      const call: Call = { m, args: structuredClone(args), events: [] };
      const from = this.log.length;
      calls.push(call);
      depth += 1;
      try {
        const res = f.apply(this, args);
        call.res = structuredClone(res);
        call.events = this.log.slice(from).map((l) => JSON.parse(l) as Args & { t: string });
        return res;
      } catch (e) {
        call.code = (e as { code?: string }).code ?? 'CRASH';
        throw e;
      } finally {
        depth -= 1;
      }
    };
  }
  try {
    const { bad, orders } = Model.evening(seed);
    return { calls, orders, bad };
  } finally {
    for (const [m, f] of own) proto[m] = f;
  }
}

/** The model counts rupees, the hub paisa. */
const P = 100;
const RIDER: Record<string, string> = { Owais: OWAIS, Bilal: BILAL };
const CASHIER: Record<string, string> = { Sana: SANA, Ali: ALI };
const MODE: Record<string, string> = { jc: JC, card: CARD, cash: 'cash' };
/** N12 → N00012: fits the pattern of a card code too */
const refOf = (n: string) => `${n[0]}${n.slice(1).padStart(5, '0')}`;
/** a drawer that never runs empty */
const FLOAT = 5_000_000;
const OPEN = { price_minor: 100 * P, charge_minor: 0, more_grants: ['apply-discount', 'remove-comp', 'remove-service-charge'] };

export interface Played {
  seed: number;
  /** empty = right */
  bad: string[];
  calls: number;
  /** the story up to the first wrong answer, one line a call */
  story: string[];
  /** where both refused, with which codes: "model → hub" */
  refusals: string[];
}
/** the model's amount in the hub's money; a word stays a word, nothing is 0 */
const minor = (x: unknown) => (typeof x === 'number' ? x * P : (x ?? 0));
/** the model's field, the hub's */
const AMOUNTS: Record<string, Array<[string, string]>> = {
  RiderSettled: [['should', 'should_minor'], ['given', 'given_minor'], ['short', 'short_minor'], ['extra', 'extra_minor'], ['drawer_delta', 'drawer_delta_minor']],
  RiderShortBooked: [['amount', 'amount_minor']],
  DoorPaymentChargedToRider: [['amount', 'amount_minor']],
  DoorPaymentChargeLifted: [],
  DoorPaymentReturned: [['to', 'to'], ['cash', 'cash_minor'], ['seen', 'seen_minor'], ['short_used', 'short_used_minor'], ['covered', 'covered_minor'], ['state_after', 'state_after'], ['owed_after', 'owed_after_minor']],
  PaymentVerified: [['door_owed', 'door_owed_minor']],
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Plays one evening on a hub of its own. */
export async function play(seed: number): Promise<Played | null> {
  const s = script(seed);
  if (s.bad.length > 0) return null; // the model's own wrong evenings say nothing about the hub
  const d = await startDoor(OPEN);
  try {
    return await new Evening(d, seed, s.calls, s.orders).run();
  } finally {
    await d.stop();
  }
}

class Evening {
  /** the model's ids → the hub's */
  private readonly ids = new Map<string, string>();
  private readonly lines = new Map<string, string>();
  private readonly tripAt = new Map<string, number>();
  private readonly shiftOf = new Map<string, string>();
  /** every shift of a cashier (a closed one cannot take money again: the model's one shift is several here) */
  private readonly shifts = new Map<string, string[]>([[SANA, []], [ALI, []]]);
  private readonly alerts = new Map<string, string>();
  /** rupees in a hand or a drawer, from what the hub said happened */
  private readonly pocket = new Map<string, number>([[OWAIS, 0], [BILAL, 0]]);
  private readonly drawer = new Map<string, number>([[SANA, 0], [ALI, 0]]);
  private readonly bad: string[] = [];
  private readonly story: string[] = [];
  private readonly refusals: string[] = [];

  constructor(private readonly d: DoorHub, private readonly seed: number, private readonly calls: readonly Call[], private readonly orders: readonly Door[]) {}

  private id(x: unknown): string {
    const k = x as string;
    let v = this.ids.get(k);
    if (v === undefined) this.ids.set(k, (v = newId()));
    return v;
  }
  private move(m: Map<string, number>, who: string, minor: number): void {
    m.set(who, m.get(who)! + minor);
  }
  private now(): number {
    return this.d.h.hub.clock.branchNow();
  }
  private get db() {
    return this.d.db();
  }
  private call(who: Who, type: string, payload: Args): Promise<Reply> {
    return this.d.h.call(who, type, payload);
  }
  private async must(what: string, r: Promise<Reply>): Promise<Reply> {
    const x = await r;
    if (x.status !== 200) throw new Error(`${what}: ${x.error?.code} ${JSON.stringify(x.error?.details)}`);
    return x;
  }
  /** her open drawer shift; a new one after she closed the last */
  private async onShift(staff: string): Promise<Who> {
    const who = this.d.counter(staff);
    if (!this.shiftOf.has(staff)) {
      const r = await this.must('OpenShift', this.call(who, 'OpenShift', { float_minor: FLOAT, as_drawer: true }));
      const id = r.result!['shift_id'] as string;
      this.shiftOf.set(staff, id);
      this.shifts.get(staff)!.push(id);
    }
    return who;
  }
  private approve(alert_id: string, decision_values?: Args): Promise<Reply> {
    return this.call(this.d.h.who(MANAGER), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: this.d.pin, ...(decision_values === undefined ? {} : { decision_values }) });
  }

  async run(): Promise<Played> {
    let i = 0;
    try {
      this.d.h.who(MANAGER);
      this.d.cardAtDoor(true);
      for (; i < this.calls.length && this.bad.length === 0; i++) {
        this.d.h.hub.clock.advance(20_000);
        const c = this.calls[i]!;
        const line = `${i} ${c.m} ${JSON.stringify(c.args)}`;
        const r = await this.step(c, i);
        const hub = r === null ? 'ok' : r.status === 200 ? `ok ${JSON.stringify(r.result)}` : `REFUSED ${r.error?.code} ${JSON.stringify(r.error?.details)}`;
        this.story.push(`${line}\n      model: ${c.code === undefined ? `ok ${JSON.stringify(c.res) ?? ''}` : `REFUSED ${c.code}`}\n      hub:   ${hub}`);
        if (r !== null) this.compare(c, r, i);
        await this.meddle(i);
      }
      if (this.bad.length === 0) await this.atTheEnd();
    } catch (e) {
      this.bad.push(`call ${i} ${this.calls[i]?.m}: ${(e as Error).message}`);
      if (i < this.calls.length) this.story.push(`${i} ${this.calls[i]!.m} ${JSON.stringify(this.calls[i]!.args)}\n      ${(e as Error).message}`);
    }
    return { seed: this.seed, bad: this.bad, calls: this.calls.length, story: this.story, refusals: this.refusals };
  }

  /**
   * 12 v1.11 CH-5, second round (QA R-55): while a bag waits, someone at the counter tries to change what the order costs, another
   * way each time. Refused, and nothing is written: the model knows nothing of it, so the evening must end the same.
   */
  private async meddle(i: number): Promise<void> {
    const bags = this.db.prepare("SELECT root_order_id AS id, charge_line_id AS charge FROM delivery_keys WHERE state = 'came_back' AND bag = 'waiting' ORDER BY root_order_id").all() as Array<{ id: string; charge: string }>;
    if (bags.length === 0) return;
    const at = (this.seed * 7919 + i * 104_729) >>> 0;
    const { id: order_id, charge } = bags[at % bags.length]!;
    const line = this.db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ? AND order_item_id <> ? LIMIT 1').pluck().get(order_id, charge) as string;
    const bill_ref = { order_id };
    const ways: Array<[string, Args]> = [
      ['CompLine', { order_item_id: line, units: 1, reason_code: 'quality' }],
      ['SetDeliveryCharge', { order_id, note_id: newId(), amount_minor: 5_000, reason: 'Far' }],
      ['SetDeliveryAddress', { order_id, area_id: 'A2', address_text: 'House 9' }],
      ['ApplyDiscount', { bill_ref, kind: 'percent', value: 1_000, reason_code: 'regular_customer' }],
      ['AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000, expected_due_minor: 1_000 }],
      ['SubmitOrder', { order_id: newId(), order_type: 'delivery', adds_to_order_id: order_id, lines: [{ order_item_id: `ADD_${newId()}`, item_id: FX.naan, quantity: 1 }] }],
      ['VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: line, disposition: 'wastage' }] }],
      ['RemoveItems', { order_id, lines: [{ order_item_id: line }] }],
      ['CloseSplit', { bill_ref, split_no: 1, expected_total_minor: 0 }],
    ];
    const [type, payload] = ways[Math.floor(at / 64) % ways.length]!;
    const seq = () => this.db.prepare('SELECT MAX(seq) FROM events').pluck().get();
    const before = seq();
    const r = await this.call(this.d.counter(), type, payload);
    if (r.error?.code !== 'DELIVERY_BILL_FROZEN' || seq() !== before) this.bad.push(`call ${i}: ${type} while the bag waits: ${r.error?.code ?? 'it went through'}`);
    this.refusals.push(`a bag waits: ${type} → ${r.error?.code ?? 'ok'}`);
  }

  private compare(c: Call, r: Reply, i: number): void {
    const wrong = (what: string) => this.bad.push(`call ${i} ${c.m}: ${what}`);
    const refused = r.status !== 200;
    if (refused !== (c.code !== undefined)) return void wrong(refused ? `the hub refuses, ${r.error?.code} ${JSON.stringify(r.error?.details)}` : `the hub accepts, the model says ${c.code}`);
    if (refused) return void this.refusals.push(`${c.m}: ${c.code} → ${[r.error!.code, r.error!.details['blocker'], r.error!.details['reason']].filter((x) => x !== undefined).join(' ')}`);
    const m = (c.res ?? {}) as Args;
    if (m['changed'] === false && r.result?.['changed'] !== false) wrong('the model changed nothing, the hub did');
    if (r.result?.['changed'] === false && m['changed'] !== false) wrong('the hub changed nothing, the model did');
    if (c.m === 'settle') {
      const got = [r.result!['short_minor'], r.result!['extra_minor']];
      const want = [(m['short'] as number) * P, (m['extra'] as number) * P];
      if (!same(got, want)) wrong(`short, extra: hub ${got}, model ${want}`);
    }
    if (c.m === 'askReturn' && m['pending'] !== undefined) {
      const s = (m['pending'] as { shown: { to: string | null; cash: number; ask?: boolean } }).shown;
      const got = [r.result!['to'] ?? null, r.result!['ask_whose'] === true, r.result!['ask_whose'] === true ? null : r.result!['cash_minor']];
      const want = [s.to, s.ask === true, s.ask === true ? null : s.cash * P];
      if (!same(got, want)) wrong(`to, asks, cash: hub ${JSON.stringify(got)}, model ${JSON.stringify(want)}`);
    }
    // every amount the call wrote, event by event
    for (const [type, fields] of Object.entries(AMOUNTS)) {
      const mine = c.events.filter((e) => e.t === type);
      const hub = r.events.filter((e) => e.event_type === type);
      if (mine.length !== hub.length) wrong(`${type}: hub ${hub.length}, model ${mine.length}`);
      else
        mine.forEach((e, k) => {
          const h = hub[k]!.payload;
          for (const [theirs, ours] of fields) if (!same(h[ours] ?? 0, minor(e[theirs]))) wrong(`${type}.${ours}: hub ${JSON.stringify(h[ours])}, model ${JSON.stringify(minor(e[theirs]))}`);
        });
    }
  }

  // ------------------------------------------------------------------------------------------------ one call
  private async step(c: Call, i: number): Promise<Reply | null> {
    const a = c.args[0] as Args;
    switch (c.m) {
      case 'append':
        for (const e of a as unknown as Array<Args & { t: string }>) await this.event(e);
        return null;
      case 'markDelivered':
      case 'markCameBack': {
        const at = { order_id: this.id(a['order_id']), trip_id: this.id(a['trip_id']) };
        const [path, type] = c.m === 'markDelivered' ? ['mark-delivery-delivered', 'MarkDeliveryDelivered'] : ['mark-delivery-came-back', 'MarkDeliveryCameBack'];
        const p = { ...at, ...(c.m === 'markCameBack' ? { came_back_id: newId(), reason: 'refused' } : {}), ...(a['rider_said'] === undefined ? {} : { rider_said: a['rider_said'] }), ...(a['after_came_back'] === true ? { after_came_back: true } : {}) };
        return a['by'] === 'rider' ? this.tap(a, path!, type!, p) : this.call(this.d.counter(), type!, p);
      }
      case 'recordDoorPayment':
        return this.tap(a, 'record-door-payment', 'RecordDoorPayment', {
          door_payment_id: this.id(a['door_payment_id']),
          order_id: this.id(a['order_id']),
          trip_id: this.id(a['trip_id']),
          mode_id: MODE[a['mode'] as string],
          shown_minor: (a['shown'] as number) * P,
          ...(a['ref'] === undefined ? {} : { reference: refOf(a['ref'] as string) }),
        });
      case 'confirmBag':
        return this.call(this.d.h.who(MANAGER), 'ConfirmBag', { order_id: this.id(a['order_id']), trip_id: this.id(a['trip_id']), here: a['here'], ...(a['here'] === true ? {} : { note: 'He says it was delivered' }) }).then((r) => this.asManager(r, a));
      case 'settle':
        return this.settle(c, a);
      case 'askReturn':
        return this.ask(a, i);
      case 'approve':
        return this.approved(c, a);
      case 'closeRequest': {
        const alert_id = this.alerts.get(c.args[0] as string);
        if (alert_id === undefined) return null;
        return this.call(this.d.h.who(MANAGER), 'AnswerRequest', { alert_id, decision: 'reject', method: 'pin', pin: this.d.pin });
      }
      case 'resolve':
        return this.call(this.d.h.who(MANAGER), 'ResolveDoorPayment', { door_payment_id: this.id(a['door_payment_id']), note: 'Carried by the restaurant' });
      case 'verify': {
        const f = a['found'] as Args | undefined;
        const r = await this.call(this.d.h.who(MANAGER), 'VerifyPayment', {
          payment_id: this.id(a['payment_id']),
          ...(a['outcome'] === 'received' ? { outcome: 'verified' } : { outcome: 'not_received', reason_code: 'not_in_account', charge: a['charge'] }),
          ...(f === undefined ? {} : { found: { reference: refOf(f['ref'] as string), seen_minor: (f['seen'] as number) * P, ...(f['door_payment_id'] === undefined ? {} : { door_payment_id: this.id(f['door_payment_id']) }), rider_took_cash: f['rider_took_cash'] } }),
        });
        this.name(c, r, 'DoorPaymentChargedToRider');
        this.notReceivedBooked();
        return r;
      }
    }
    throw new Error(`no such call: ${c.m}`);
  }
  /** (a manager's device may hold `dispatch-delivery` or not: "Here" is then the counter's answer) */
  private asManager(r: Reply, a: Args): Promise<Reply> | Reply {
    if (r.error?.code !== 'PERMISSION_DENIED' || a['here'] !== true) return r;
    return this.call(this.d.counter(), 'ConfirmBag', { order_id: this.id(a['order_id']), trip_id: this.id(a['trip_id']), here: true });
  }
  /** from the rider's phone, with the time of the visit, however late it arrives */
  private async tap(a: Args, path: string, type: string, payload: Args): Promise<Reply> {
    const r = await sendQueued(this.d.h.hub, this.d.phone(RIDER[a['rider'] as string]!), path, type, payload, this.tripAt.get(a['trip_id'] as string)! + 10_000, `tap-${newId()}`);
    return { ...r, events: [] };
  }
  /** the ids the hub gave to what the model named */
  private name(c: Call, r: Reply, type: string): void {
    const mine = c.events.filter((e) => e.t === type);
    const hub = r.events.filter((e) => e.event_type === type);
    mine.forEach((e, k) => hub[k] !== undefined && this.ids.set(e['receivable_id'] as string, hub[k].payload['receivable_id'] as string));
  }

  private async settle(c: Call, a: Args): Promise<Reply> {
    const staff = CASHIER[a['shift_id'] as string]!;
    const who = await this.onShift(staff);
    const rider = RIDER[a['rider'] as string]!;
    const settlement_id = newId();
    const given_minor = (a['given'] as number) * P;
    const payload = {
      settlement_id,
      attempt_id: newId(),
      rider_staff_id: rider,
      order_ids: (a['order_ids'] as string[]).map((o) => this.id(o)),
      trip_ids: [],
      given_minor,
      mode_id: 'cash',
      short_reason_code: 'change_given',
      door_paid: (a['ticks'] as Args[]).map((t) => ({ order_id: this.id(t['order_id']), door_payment_id: this.id(t['door_payment_id']), mode_id: MODE[t['mode'] as string], reference: refOf(t['ref'] as string), seen_minor: (t['seen'] as number) * P, ...(t['rider_took_cash'] === undefined ? {} : { rider_took_cash: t['rider_took_cash'] }) })),
      door_payments_seen: (a['seen_ids'] as string[]).map((x) => this.id(x)),
      extra_for: (a['extra_for'] as Args[]).map((x) => ({ order_id: this.id(x['order_id']), amount_minor: (x['amount'] as number) * P })),
    };
    let r = await this.call(who, 'SettleRider', payload);
    const pending = r.result?.['pending'] as { alert_id: string } | undefined;
    if (pending !== undefined) {
      await this.must('the short', this.approve(pending.alert_id, { book_as_owed: a['short'] === 'owed' }));
      r = await this.call(who, 'SettleRider', { ...payload, short_approval_alert_id: pending.alert_id });
    }
    if (r.status === 200) {
      this.move(this.pocket, rider, -given_minor);
      this.move(this.drawer, staff, given_minor);
      const s = c.events.find((e) => e.t === 'RiderSettled');
      if (s !== undefined) this.ids.set(s['settlement_id'] as string, settlement_id);
      this.name(c, r, 'RiderShortBooked');
      for (const p of c.events.filter((e) => e.t === 'PaymentAdded')) this.ids.set(p['payment_id'] as string, this.paymentOf(this.id(p['order_id'])));
    }
    return r;
  }
  private paymentOf(order_id: string): string {
    return this.db.prepare('SELECT p.payment_id FROM delivery_bills b JOIN bill_payments p ON p.bill_id = b.bill_id WHERE b.bill_key = ? AND p.removed_at IS NULL').pluck().get(`delivery:${order_id}`) as string;
  }

  private async ask(a: Args, i: number): Promise<Reply> {
    // the cashier who asks gives the cash: the model names her at the approval
    const next = this.calls.slice(i + 1).find((x) => x.m === 'approve' || x.m === 'askReturn' || x.m === 'closeRequest');
    const staff = CASHIER[next?.m === 'approve' ? (next.args[1] as string) : 'Sana']!;
    const who = await this.onShift(staff);
    const target =
      a['receivable_id'] !== undefined
        ? { receivable_id: this.id(a['receivable_id']) }
        : a['extra_settlement_id'] !== undefined
          ? { extra_settlement_id: this.id(a['extra_settlement_id']), order_id: this.id(a['order_id']) }
          : { door_payment_id: this.id(a['door_payment_id']), ...(a['trip_id'] === undefined ? {} : { order_id: this.id(a['order_id']), trip_id: this.id(a['trip_id']) }) };
    const found = { ...(a['mode'] === undefined ? {} : { mode_id: MODE[a['mode'] as string] }), ...(a['ref'] === undefined ? {} : { reference: refOf(a['ref'] as string) }), ...(a['seen'] === undefined ? {} : { seen_minor: (a['seen'] as number) * P }) };
    const r = await this.call(who, 'CloseDoorPayment', { target, ...found });
    const mine = (this.calls[i]!.res as { pending?: { alert_id: string } } | undefined)?.pending?.alert_id;
    const hub = (r.result?.['pending'] as { alert_id: string } | undefined)?.alert_id;
    if (mine !== undefined && hub !== undefined) this.alerts.set(mine, hub);
    return r;
  }
  private async approved(c: Call, a: Args): Promise<Reply> {
    const whose = c.args[2] as string | undefined;
    const r = await this.approve(this.alerts.get(a['alert_id'] as string)!, whose === undefined ? undefined : { cash_whose: whose });
    const e = r.events.find((x) => x.event_type === 'DoorPaymentReturned')?.payload;
    if (e !== undefined) {
      this.move(this.drawer, CASHIER[c.args[1] as string]!, -(e['cash_minor'] as number));
      if (e['to'] === 'rider') this.move(this.pocket, e['rider_staff_id'] as string, e['cash_minor'] as number);
    }
    return r;
  }

  // ------------------------------------------------------------------------------------------------ what the model writes itself
  private async event(e: Args & { t: string }): Promise<void> {
    switch (e.t) {
      case 'ShiftOpened':
        await this.onShift(CASHIER[e['shift_id'] as string]!);
        return;
      case 'ShiftClosed': {
        const staff = CASHIER[e['shift_id'] as string]!;
        const shift_id = this.shiftOf.get(staff);
        if (shift_id === undefined) return;
        const counted_minor = this.db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;
        await this.must('CountShift', this.call(this.d.counter(staff), 'CountShift', { shift_id, counted_minor: counted_minor }));
        if (this.db.prepare('SELECT closed_at FROM shifts WHERE shift_id = ?').pluck().get(shift_id) === null) await this.must('CloseShift', this.call(this.d.counter(staff), 'CloseShift', { shift_id }));
        this.shiftOf.delete(staff);
        return;
      }
      case 'DeliveryDetailsSet': {
        const o = this.orders.find((x) => x.id === e['order_id'])!;
        const p = await this.d.placed({ quantity: o.due.jc / 105 });
        this.ids.set(o.id, p.order_id);
        this.lines.set(o.id, p.line);
        this.d.ready(p.order_id);
        const [cash, jc] = [this.d.price(p.order_id, 'cash'), this.d.price(p.order_id, JC)];
        if (cash !== o.due.cash * P || jc !== o.due.jc * P) throw new Error(`prices: hub ${cash} ${jc}, model ${o.due.cash * P} ${o.due.jc * P}`);
        return;
      }
      case 'TripDispatched': {
        const rider = RIDER[e['rider'] as string]!;
        this.ids.set(e['trip_id'] as string, await this.d.go((e['order_ids'] as string[]).map((o) => this.id(o)), rider));
        this.tripAt.set(e['trip_id'] as string, this.now());
        return;
      }
      case 'OrderCancelled': {
        // never sent out: the kitchen's lines are removed; came back: they are voided by the manager
        const order_id = this.id(e['order_id']);
        const lines = this.db.prepare('SELECT order_item_id, item_id FROM order_lines WHERE order_id = ?').all(order_id) as Array<{ order_item_id: string; item_id: string }>;
        const removed = await this.call(this.d.counter(), 'RemoveItems', { order_id, reason: { reason_code: 'customer_changed_mind' }, lines: lines.map((l) => ({ order_item_id: l.order_item_id })) });
        if (removed.status !== 200) await this.must('VoidItems', this.call(this.d.h.who(MANAGER), 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: lines.map((l) => ({ order_item_id: l.order_item_id, disposition: l.item_id === 'IT_DELIVERY' ? 'none' : 'wastage' })) }));
        const state = this.d.key(this.id(e['order_id']))['state'];
        if (state !== 'cancelled') throw new Error(`cancelled, but the delivery is ${state as string}`);
        return;
      }
      case 'PaymentRemoved': {
        const payment_id = this.id(e['payment_id']);
        const bill_id = this.db.prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
        await this.must('ReopenBill', this.call(this.d.h.who(MANAGER), 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' }));
        const r = await this.call(this.d.counter(), 'RemovePayment', { payment_id, reason_code: 'wrong_mode' });
        if (r.status !== 200) throw new Error(`RemovePayment: ${r.error?.code} ${JSON.stringify(r.error?.details)}`);
        const alert_id = (r.result?.['pending'] as { alert_id: string } | undefined)?.alert_id;
        if (alert_id !== undefined) await this.must('RemovePayment, approved', this.approve(alert_id));
        return;
      }
      case 'PaymentAdded': {
        // the model's `reopen`: the rider of the settle brings the cash to the counter, and the bill is closed again
        const order_id = this.id(e['order_id']);
        const staff = CASHIER[e['shift_id'] as string]!;
        const amount_minor = (e['amount'] as number) * P;
        const bill_ref = { bill_id: this.db.prepare('SELECT bill_id FROM delivery_bills WHERE bill_key = ? ORDER BY rowid DESC').pluck().get(`delivery:${order_id}`) as string };
        const who = await this.onShift(staff);
        await this.must('AddPayment', this.call(who, 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor, expected_due_minor: amount_minor }));
        await this.must('CloseSplit', this.call(who, 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: amount_minor }));
        this.ids.set(e['payment_id'] as string, this.paymentOf(order_id));
        const rider = this.db.prepare('SELECT s.rider_staff_id FROM delivery_settled_orders o JOIN rider_settlements s ON s.settlement_id = o.settlement_id WHERE o.root_order_id = ? ORDER BY o.rowid DESC LIMIT 1').pluck().get(order_id) as string;
        this.move(this.pocket, rider, -amount_minor);
        this.move(this.drawer, staff, amount_minor);
        return;
      }
      case 'RiderShortRepaid': {
        const staff = CASHIER[e['shift_id'] as string]!;
        const amount_minor = (e['amount'] as number) * P;
        const receivable_id = this.id(e['receivable_id']);
        await this.must('RepayRiderShort', this.call(await this.onShift(staff), 'RepayRiderShort', { repayment_id: newId(), receivable_id, amount_minor, mode_id: 'cash' }));
        this.move(this.pocket, this.db.prepare('SELECT rider_staff_id FROM rider_receivables WHERE receivable_id = ?').pluck().get(receivable_id) as string, -amount_minor);
        this.move(this.drawer, staff, amount_minor);
        return;
      }
      case 'RiderShortWrittenOff':
        await this.must('WriteOffRiderShort', this.call(this.d.h.who(MANAGER), 'WriteOffRiderShort', { write_off_id: newId(), receivable_id: this.id(e['receivable_id']), amount_minor: (e['amount'] as number) * P, reason_code: 'unrecoverable' }));
        return;
    }
    throw new Error(`the model wrote ${e.t}`);
  }

  /** 12-Q70: a payment that never came is booked with all that is gone, on the shift of the cashier who carries it and in the day.
   *  After every answer: a real payment said to be missing is corrected before the evening ends. */
  private notReceivedBooked(): void {
    const db = this.db;
    const bad = (s: string) => this.bad.push(s);
    const all = <T>(sql: string) => db.prepare(sql).all() as T[];
    let [hers, whole] = [0, 0];
    for (const p of all<{ payment_id: string; amount_minor: number; charge: string; seq: number; door_payment_id: string }>(`SELECT p.payment_id, p.amount_minor, v.charge, d.door_payment_id,
         (SELECT MAX(e.seq) FROM events e WHERE e.event_type = 'PaymentVerified' AND json_extract(e.payload, '$.payment_id') = p.payment_id) AS seq
       FROM bill_payments p JOIN payment_verifications v ON v.payment_id = p.payment_id JOIN delivery_door_payments d ON d.payment_id = p.payment_id WHERE p.removed_at IS NULL AND v.outcome = 'not_received'`)) {
      const back = db.prepare("SELECT COALESCE(SUM(json_extract(payload, '$.cash_minor')), 0) FROM events WHERE event_type = 'DoorPaymentReturned' AND seq < ? AND json_extract(payload, '$.door_payment_id') = ? AND json_extract(payload, '$.to') = 'customer'").pluck().get(p.seq, p.door_payment_id) as number;
      whole += p.amount_minor + back;
      if (p.charge === 'cashier') hers += p.amount_minor + back;
    }
    const onShifts = all<{ n: number; after: string }>(`SELECT ${notReceivedOfShift('s.shift_id')} AS n, ${afterCloseOfShift('s.shift_id')} AS after FROM shifts s`).reduce((a, s) => a + s.n + (JSON.parse(s.after) as Array<{ amount_minor: number }>).reduce((x, y) => x + y.amount_minor, 0), 0);
    if (onShifts !== hers) bad(`the shifts carry ${onShifts} not received, the answers say ${hers}`);
    const { business_date, opened_at } = this.d.h.hub.deps.state.get().business_day!;
    const day = deskReport(db, branchConfig()!, { day: business_date, opened_at }).not_received.amount_minor;
    if (day !== whole) bad(`the day says ${day} not received, the answers say ${whole}`);
    // QA R-74: each rider's lines on the day report end at what he owes
    const report = deliveryReport(db, branchConfig()!, { business_date, opened_at, issued_at: Number.MAX_SAFE_INTEGER }).delivery;
    for (const r of report?.riders ?? []) {
      const lines = r.short_owed_minor + (r.owed_charged?.amount_minor ?? 0) - r.owed_repaid_minor - r.owed_written_off_minor - (r.owed_covered_minor ?? 0) - (r.owed_lifted_minor ?? 0);
      const owes = report!.open.receivables.reduce((a, x) => a + (x.rider_staff_id === r.rider_staff_id ? x.amount_minor : 0), 0);
      if (lines !== owes) bad(`${r.rider_staff_id}'s lines end at ${lines}, he owes ${owes}`);
    }
  }

  // ------------------------------------------------------------------------------------------------ what must be true
  private async atTheEnd(): Promise<void> {
    const db = this.db;
    const bad = (s: string) => this.bad.push(s);
    const all = <T>(sql: string, ...a: unknown[]) => db.prepare(sql).all(...a) as T[];
    const returned = all<{ payload: string }>("SELECT payload FROM events WHERE event_type = 'DoorPaymentReturned' ORDER BY seq").map((e) => JSON.parse(e.payload) as { order_id: string; to: string; cash_minor: number; rider_staff_id?: string; door_payment_id?: string });
    // the customers
    const low = new Map<string, number>([[OWAIS, 0], [BILAL, 0]]);
    for (const o of this.orders) {
      const id = this.id(o.id);
      const state = this.d.key(id)['state'] as string;
      if (state !== 'settled' && state !== 'cancelled') bad(`${o.id} is still ${state}`);
      for (const c of o.cashTo) this.move(this.pocket, RIDER[c.rider]!, o.due.cash * P);
      const back = returned.filter((r) => r.order_id === id && r.to === 'customer').reduce((a, r) => a + r.cash_minor, 0);
      const net = o.paid * P - back;
      for (const w of o.real.filter((x) => x.again !== true)) {
        const row = all<{ door_payment_id: string }>('SELECT door_payment_id FROM delivery_door_payments WHERE root_order_id = ? AND trip_id = ? ORDER BY rowid', id, this.id(w.trip_id))[0];
        const r = row === undefined ? undefined : returned.find((x) => x.door_payment_id === row.door_payment_id && x.to === 'rider');
        // 12-Q68: what the customer sent too little is the rider's loss, not a debt in the books
        if (r !== undefined && w.amt < o.due[w.mode] && o.ate) this.move(low, r.rider_staff_id!, (o.due[w.mode] - w.amt) * P);
      }
      if (o.known === true) continue;
      const first = o.real[0];
      const fair = !o.ate ? [0] : first === undefined ? [o.due.cash * P] : [Math.min(first.amt, o.due[first.mode]) * P, o.due.cash * P];
      if (!fair.includes(net)) bad(`customer ${o.id} ${o.ate ? 'ate' : 'did not eat'} and is out ${net}, fair ${fair.join(' or ')}`);
      const day = this.d.h.hub.deps.state.get().business_day!;
      for (const w of o.real) {
        const book = numbersThatCount(db, { mode_ids: [MODE[w.mode]!], business_date: day.business_date, opened_at: day.opened_at, scope: 'door' });
        if (numberCountsAt(book, MODE[w.mode]!, refOf(w.n)) === null) bad(`the real number ${w.n} counts nowhere`);
      }
    }
    // the riders: what is left in the pocket is what the books say he owes
    for (const rider of [OWAIS, BILAL]) {
      const one = (sql: string) => (db.prepare(sql).pluck().get(rider) as number | null) ?? 0;
      const short = one("SELECT SUM(s.short_minor - s.short_used_minor - COALESCE(v.repaid_minor, 0)) FROM rider_settlements s LEFT JOIN rider_receivables v ON v.settlement_id = s.settlement_id AND v.kind = 'short' WHERE s.rider_staff_id = ?");
      const charge = one("SELECT SUM(amount_minor - repaid_minor - covered_minor) FROM rider_receivables WHERE kind = 'door_payment' AND lifted_at IS NULL AND rider_staff_id = ?");
      const holds = this.pocket.get(rider)! + low.get(rider)!;
      if (holds !== short + charge) bad(`${rider} holds ${this.pocket.get(rider)} (sent too little: ${low.get(rider)}), the books say short ${short} + charge ${charge}`);
    }
    for (const x of all<{ open_minor: number; unpaid: number }>("SELECT v.amount_minor - v.repaid_minor - v.written_off_minor - v.covered_minor AS open_minor, s.short_minor - s.short_used_minor - v.repaid_minor AS unpaid FROM rider_settlements s JOIN rider_receivables v ON v.settlement_id = s.settlement_id AND v.kind = 'short' WHERE v.written_off_minor = 0")) if (x.open_minor !== x.unpaid) bad(`a debt shows ${x.open_minor} open, ${x.unpaid} is owed`);
    // the drawers
    for (const staff of [SANA, ALI]) {
      const expected = this.shifts.get(staff)!.reduce((a, id) => a + (db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(id) as number) - FLOAT, 0);
      if (expected !== this.drawer.get(staff)) bad(`${staff}'s drawer has ${this.drawer.get(staff)}, expected ${expected}`);
    }
    this.notReceivedBooked();
    if (all("SELECT 1 FROM delivery_door_payments WHERE state = 'live'").length > 0) bad('a live door payment is left');
    if (all("SELECT 1 FROM alerts WHERE state = 'open' AND kind IN ('door_payment_return', 'rider_short')").length > 0) bad('a request is left open');
    this.bad.push(...rebuildDiffers(this.d));
  }
}

const MONEY_TABLES = [...new Set([...DELIVERY_TABLES, ...SHIFTS_TABLES, 'bills', 'bill_payments', 'payment_verifications'])];
/** R15: the money tables folded again from the events alone = live; the names of the tables that differ. */
export function rebuildDiffers(d: Pick<DoorHub, 'db' | 'h'>): string[] {
  const dump = () => MONEY_TABLES.map((t) => JSON.stringify(d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()));
  const live = dump();
  d.db().prepare("DELETE FROM projection_checkpoints WHERE projection IN ('delivery', 'billing', 'shifts')").run();
  d.h.hub.deps.projections.catchUp(d.db(), 'branch-1');
  const again = dump();
  return MONEY_TABLES.filter((_, i) => live[i] !== again[i]).map((t) => `a rebuild from the events differs in ${t}`);
}
