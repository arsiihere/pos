import type { Clock } from '../lib/clock.js';
import type { CartLine } from './cart-lines.js';
import type { GuestCarts } from './cart.js';
import { NotSent, sendIdUsed, type GuestSend, type NotSentReason, type SentResult } from './submit.js';

// 02q §3.4 (2) – (4): the five seconds between Send and the kitchen. In memory: a hub that stops sends nothing, and the
// cart's own copy brings the lines back (C-1).

export const UNDO_MS = 5_000;
/** S-1: a late repeat never starts a new send */
const OUTCOMES_KEPT = 20;
/** the notices of ended visits that are kept for phones that come back */
const NOTICES_KEPT = 500;

export interface Notice {
  kind: 'not_sent';
  reason: NotSentReason;
  /** what was not there, by name */
  items: string[];
  at: number;
}
export type SendAnswer = { state: 'pending'; send_id: string; member_id: string; remaining_ms: number } | SentResult | { state: 'undone' } | { state: 'not_sent'; reason: NotSentReason };

/** §3.4 (4): the staff did this on purpose, for every table or for this one */
const SILENT: ReadonlySet<NotSentReason> = new Set(['off', 'day_closed', 'paused', 'restart']);

interface Waiting {
  send: GuestSend;
  ends_at: number;
  timer: NodeJS.Timeout;
}
interface Outcome {
  payload_hash: string;
  answer: Exclude<SendAnswer, { state: 'pending' }>;
}

export class PendingSends {
  private readonly waiting = new Map<string, Waiting>();
  private readonly outcomes = new Map<string, Map<string, Outcome>>();
  private readonly notices = new Map<string, Notice>();

  constructor(
    private readonly o: {
      clock: Clock;
      carts: GuestCarts;
      submit(send: GuestSend): SentResult;
      /** the round this send has made, if it has */
      sentBefore(send: GuestSend): SentResult | null;
      /** V-9a: the visits as the staff's commands have left them; may end this one */
      repair(): void;
      /** §6.3: tells the staff that these lines did not go */
      tellStaff(send: GuestSend): void;
      changed(visit_id: string): void;
      log: { error(obj: object, msg: string): void };
    },
  ) {}

  of(visit_id: string): (Extract<SendAnswer, { state: 'pending' }> & { lines: readonly CartLine[]; names: ReadonlyMap<string, string> }) | null {
    const w = this.waiting.get(visit_id);
    if (w === undefined) return null;
    return { state: 'pending', send_id: w.send.send_id, member_id: w.send.member_id, remaining_ms: Math.max(0, w.ends_at - this.o.clock.branchNow()), lines: w.send.lines, names: w.send.names };
  }

  /** What became of an earlier send; the same id with other contents → 400. */
  outcome(visit_id: string, send_id: string, payload_hash: string): Outcome['answer'] | null {
    const w = this.waiting.get(visit_id);
    if (w?.send.send_id === send_id && w.send.payload_hash !== payload_hash) throw sendIdUsed();
    const was = this.outcomes.get(visit_id)?.get(send_id);
    if (was === undefined) return null;
    if (was.payload_hash !== payload_hash) throw sendIdUsed();
    return was.answer;
  }

  notice(visit_id: string): Notice | null {
    if (this.o.carts.wasInterrupted(visit_id)) return { kind: 'not_sent', reason: 'restart', items: [], at: 0 };
    return this.notices.get(visit_id) ?? null;
  }

  start(send: Omit<GuestSend, 'lines'>): void {
    const { visit_id } = send;
    const lines = this.o.carts.hold(visit_id, send.send_id);
    this.notices.delete(visit_id);
    const timer = setTimeout(() => this.letGo(visit_id), UNDO_MS);
    timer.unref();
    this.waiting.set(visit_id, { send: { ...send, lines }, ends_at: this.o.clock.branchNow() + UNDO_MS, timer });
  }

  /** `sent` = too late; `not_sent`, `unknown` = nothing went by this id. */
  undo(visit_id: string, send_id: string): 'undone' | 'sent' | 'not_sent' | 'unknown' {
    const w = this.waiting.get(visit_id);
    if (w === undefined || w.send.send_id !== send_id) return this.outcomes.get(visit_id)?.get(send_id)?.answer.state ?? 'unknown';
    this.take(w);
    this.o.carts.release(visit_id);
    this.keep(w, { state: 'undone' });
    this.o.changed(visit_id);
    return 'undone';
  }

  /** The five seconds are over: the order goes, or its lines come back. Never throws. */
  letGo(visit_id: string): void {
    try {
      this.o.repair();
    } catch (err) {
      this.o.log.error({ err, visit_id }, 'guest door: the visits could not be repaired');
    }
    const w = this.waiting.get(visit_id);
    if (w === undefined) return;
    this.take(w);
    const went = (sent: SentResult): void => {
      this.o.carts.sent(visit_id);
      this.keep(w, sent);
    };
    try {
      went(this.o.submit(w.send));
    } catch (err) {
      // the writer runs its hooks after the commit: what broke there does not undo the order
      const saved = err instanceof NotSent ? null : this.saved(w.send);
      if (saved !== null) {
        this.o.log.error({ err, visit_id }, 'guest door: something failed after an order was saved');
        went(saved);
        return this.o.changed(visit_id);
      }
      if (!(err instanceof NotSent)) this.o.log.error({ err, visit_id }, 'guest door: an order did not go');
      const reason = err instanceof NotSent ? err.reason : 'failed';
      const refused = err instanceof NotSent ? err.refused : new Map();
      this.notSent(w, reason, w.send.lines.filter((l) => refused.has(l.line_id)).map((l) => w.send.names.get(l.line_id) ?? ''));
    }
    this.o.changed(visit_id);
  }

  /** V-10a: the staff ended the visit while its order waited. Its lines are back in the cart; a paid party's go with it. */
  visitEnded(visit_id: string, paid: boolean, day_closed: boolean): void {
    const w = this.waiting.get(visit_id);
    if (w !== undefined) {
      this.take(w);
      this.notSent(w, day_closed ? 'day_closed' : paid ? 'bill_paid' : 'ask_staff', []);
    }
    this.outcomes.delete(visit_id);
    while (this.notices.size > NOTICES_KEPT) this.notices.delete(this.notices.keys().next().value!);
  }

  /** In case the timer of a sleeping machine is late; the tests' clock goes this way too. */
  tick(): void {
    const now = this.o.clock.branchNow();
    for (const [visit_id, w] of [...this.waiting]) if (now >= w.ends_at) this.letGo(visit_id);
  }

  stop(): void {
    for (const w of this.waiting.values()) clearTimeout(w.timer);
    this.waiting.clear();
  }

  private saved(send: GuestSend): SentResult | null {
    try {
      return this.o.sentBefore(send);
    } catch {
      return null;
    }
  }

  private take(w: Waiting): void {
    clearTimeout(w.timer);
    this.waiting.delete(w.send.visit_id);
  }

  private notSent(w: Waiting, reason: NotSentReason, items: string[]): void {
    this.o.carts.release(w.send.visit_id);
    this.notices.set(w.send.visit_id, { kind: 'not_sent', reason, items, at: this.o.clock.branchNow() });
    this.keep(w, { state: 'not_sent', reason });
    if (SILENT.has(reason)) return;
    try {
      this.o.tellStaff(w.send);
    } catch (err) {
      this.o.log.error({ err, visit_id: w.send.visit_id }, 'guest door: the staff could not be told');
    }
  }

  private keep(w: Waiting, answer: Outcome['answer']): void {
    let of = this.outcomes.get(w.send.visit_id);
    if (of === undefined) this.outcomes.set(w.send.visit_id, (of = new Map()));
    of.set(w.send.send_id, { payload_hash: w.send.payload_hash, answer });
    if (of.size > OUTCOMES_KEPT) of.delete(of.keys().next().value!);
  }
}
