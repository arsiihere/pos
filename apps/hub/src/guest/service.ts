import { join } from 'node:path';
import { DomainError, GUEST_ACTOR_ID } from '@pos/domain';
import { openDayStartMs, type EngineState } from '@pos/engine';
import { BillPdfs } from './bill-pdf.js';
import { itemMinutes } from './item-time.js';
import { mostOrdered, specialsNow, unitsToday } from './today.js';
import { hasTypePrices, tableQrOf, type BranchConfig, type GuestsNow, type GuestBillAskedPayload, type PosEvent, type SnapshotTableQr } from '@pos/events';
import { hubBilling } from '../billing/defaults.js';
import type { CommandCtx } from '../commands/registry.js';
import { payloadHash } from '../lib/hash.js';
import { hubTime } from '../lib/hub-time.js';
import type { HubDeps } from '../server.js';
import { branchConfig, currentConfigEntry } from '../sync/branch-config-holder.js';
import { billRequestedDraft } from '../tables/commands/bill-clean.js';
import { seatingOf } from '../tables/reads.js';
import { calledAt, closeOver, dirtyDrafts, moveCalls, notSentDrafts, ring, shortcutCalls } from './alerts.js';
import { guestCallKind } from './kinds.js';
import { guestBills, paidTimes, type GuestBill } from './bill.js';
import { GuestCarts, type CartOp } from './cart.js';
import { checkFull, priceLine, type CartLine, type LineContext } from './cart-lines.js';
import { guestMenu, unavailableNow, type GuestMenu, type Why } from './menu.js';
import { shownName } from './names.js';
import { PendingSends, type Notice, type SendAnswer } from './pending.js';
import { GuestPhotos } from './photos.js';
import { quoteCart, type Quote } from './quote.js';
import { roundsOf, type GuestRoundView } from './rounds.js';
import { agreedOf, guestCtx, REFUSED_BY_STATE, sentBefore, submitGuestRound, type SubmitDeps } from './submit.js';
import { reconcileVisits, type VisitChange, type VisitFolds } from './visit-folds.js';
import { endVisit, membersOf, memberOfToken, partyBills, partyNoOf, partyNow, renameMember, scan, setPartySize, shownOf, visitAt, visitById, type EndReason, type MemberRow, type ScanInput, type Shown, type VisitRow } from './visits.js';

// 02q §3.2, §6.1, §6.2: everything behind the guest door that is not HTTP. One instance per hub. The visits are in SQLite,
// the carts and who has the page open in memory; a view is built once per change for all phones of a visit (§7.2).

const BILL_READABLE_MS = 2 * 3_600_000;
const MIN_MS = 60_000;
/** G-4 */
const SHOWN_MS = 10_000;
/** P-2 */
const ITEM_TIME_MS = 30_000;
/** §6.2: at most five views a second per visit, the last one always */
const VIEW_GAP_MS = 200;
const TICK_MS = 1_000;
const PING_MS = 20_000;
/** §7.1 */
const STREAMS_PER_MEMBER = 2;
/** §6.2: how long a phone reads that its call was seen to */
const DONE_SHOWN_MS = 10 * MIN_MS;

export interface GuestStream {
  send(event: 'view' | 'availability' | 'ended' | 'replaced' | 'ping', data: unknown): void;
  close(): void;
}

export interface Who {
  member: MemberRow;
  visit: VisitRow;
}

export interface GuestView {
  version: number;
  state: VisitRow['state'];
  shown: Shown;
  tables: string[];
  party_size: number | null;
  ask_party_size: boolean;
  /** V-9b: "Still choosing?" */
  still_choosing: boolean;
  me: { member_id: string; name: string };
  members: Array<{ member_id: string; name: string; here: boolean }>;
  cart: { lines: ViewLine[] };
  /** §3.4 (2): the order that waits for its five seconds */
  pending: { send_id: string; by: string; remaining_ms: number; lines: Array<{ name: string; quantity: number | null; wanted_g: number | null }> } | null;
  /** `status` null = the owner does not show it */
  rounds: Array<Omit<GuestRoundView, 'member_id' | 'lines' | 'ends'> & { by: string | null; lines: Array<Omit<GuestRoundView['lines'][number], 'status'> & { status: GuestRoundView['lines'][number]['status'] | null }> }>;
  /** PR-6: `served` = a person has seen all of it on the table; `over` = nothing is awaited, part of it by the counter or a guess */
  after_meal: 'served' | 'over' | null;
  /** B-1: the shortcuts that wait, and those done in the last minutes (R8-5) */
  calls: Array<{ shortcut_id: string; at: number; done: boolean }>;
  /** B-3: `mode_id` null = the staff asked for it */
  bill_asked: { mode_id: string | null; at: number } | null;
  notice: Notice | null;
  settings: { show_status: boolean; show_bill: boolean };
}
interface ViewLine {
  line_id: string;
  item_id: string | null;
  deal_id: string | null;
  name: string;
  options: string[];
  quantity: number | null;
  wanted_g: number | null;
  chips: string[];
  note: string | null;
  price_minor: number | null;
  added_by: string;
  last_change: { by: string; what: 'quantity' | 'note' | 'weight' } | null;
  blocked: Why | 'gone' | null;
}
/** §3.4 (1): what the popup shows, and with `confirm_popup` off the cart. */
export interface GuestQuote {
  quote_hash: string;
  /** `blocked` = why this one would be refused now; `left` = how many there still are, when some are */
  lines: Array<ViewLine & { left: number | null }>;
  /** M-1: one figure per payment mode that differs; an empty cart or a mode without a tax rate has none */
  totals: Array<{ total_minor: number; modes: string[] }>;
  /** the others who changed the cart in the last 20 s */
  choosing: string[];
  promise_ms: number | null;
}
export interface Ended {
  ended: true;
  reason: EndReason | null;
  bill_until: number | null;
  /** V-10a: an order was waiting when the visit ended */
  notice: Notice | null;
}

/** Who has the page of a visit open, and when somebody last touched it. Memory only (V-9b). */
interface Live {
  streams: Map<string, GuestStream[]>;
  version: number;
  last_open: number;
  last_touch: number;
  asked: boolean;
  timer: NodeJS.Timeout | null;
  sent_at: number;
}

export type GuestAction = 'cart' | 'name' | 'menu' | 'stream' | 'quote' | 'send' | 'call' | 'ask_bill' | 'bill';

type ServiceDeps = Pick<HubDeps, 'db' | 'writer' | 'clock' | 'ids' | 'secrets' | 'state' | 'config'>;

export class GuestService {
  readonly carts: GuestCarts;
  readonly sends: PendingSends;
  readonly photos: GuestPhotos;
  private photosAt = 0;
  private scanning = false;
  private readonly live = new Map<string, Live>();
  /** ended visits whose carts leave the memory at the next flush */
  private readonly over = new Set<string>();
  /** visit → shortcut → when the staff said Done; memory only: after a restart the phone just shows no call */
  private readonly done = new Map<string, Map<string, number>>();
  /** visit → its rounds, until the next commit */
  private readonly roundsNow = new Map<string, GuestRoundView[]>();
  /** B-4: once per visit */
  private readonly toldDirty = new Set<string>();
  private menuCache: { config: BranchConfig; date: string; etag: string; menu: GuestMenu } | null = null;
  private availability: { version: number; json: string; map: Map<string, Why>; day_open: boolean } | null = null;
  private stale = true;
  private timers: NodeJS.Timeout[] = [];
  private pinged = 0;
  /** what the hub knew before it started: every open visit counts as open from now on */
  private readonly started: number;

  constructor(
    private readonly deps: ServiceDeps,
    private readonly folds: VisitFolds,
    private readonly log: SubmitDeps['log'],
    private readonly directory: SubmitDeps['directory'],
    /** §5.4: a photo from the cloud, or null for now */
    fetchMedia: (sha256: string) => Promise<Buffer | null> = () => Promise.resolve(null),
  ) {
    this.carts = new GuestCarts(deps.db);
    this.photos = new GuestPhotos(join(deps.config.data_dir, 'media'), log, fetchMedia);
    this.sends = new PendingSends({
      clock: deps.clock,
      carts: this.carts,
      submit: (send) => deps.writer.run((tx) => submitGuestRound({ deps, directory, log }, tx, this.carts, send)).result,
      sentBefore: (send) => sentBefore(deps.db, send.send_id, send.payload_hash),
      repair: () => this.repair(),
      tellStaff: ({ visit_id, send_id, lines, names }) =>
        void deps.writer.run((tx) => {
          const table_id = visitById(tx.db, visit_id)!.table_id;
          tx.append(notSentDrafts(guestCtx({ deps, directory, log }, tx), this.config(), { visit_id, table_id, send_id, lines, names }));
        }),
      changed: (visit_id) => this.changed(visit_id),
      log,
    });
    this.started = deps.clock.branchNow();
    folds.onChanges((changes) => this.visitsEnded(changes));
    deps.writer.addAfterCommit((appended) => this.afterCommit(appended));
  }

  start(): void {
    if (this.timers.length > 0) return;
    void this.scanPhotos();
    this.timers.push(
      setInterval(() => {
        try {
          this.tick();
        } catch (err) {
          this.log.error({ err }, 'guest door: tick failed');
        }
      }, TICK_MS),
    );
    for (const t of this.timers) t.unref();
  }

  stop(): void {
    for (const t of this.timers.splice(0)) clearInterval(t);
    this.sends.stop();
    this.flushCarts();
    for (const live of this.live.values()) {
      if (live.timer !== null) clearTimeout(live.timer);
      for (const list of live.streams.values()) for (const s of list) s.close();
    }
    this.live.clear();
  }

  // ---------------------------------------------------------------------------------------------- reads

  private get now(): number {
    return this.deps.clock.branchNow();
  }
  private get state(): EngineState {
    return this.deps.state.get() as EngineState;
  }
  private config(): BranchConfig {
    const config = branchConfig();
    if (config === null) throw new DomainError('QR_NOT_ALLOWED', { reason: 'off' });
    return config;
  }
  settings(): SnapshotTableQr {
    return tableQrOf(branchConfig());
  }

  /** V-9a: at boot and after a failed fold, before anything a guest asks. */
  repair(): void {
    if (!this.folds.needsRepair()) return;
    const { result } = this.deps.writer.run((tx) => reconcileVisits(tx.db, tx.clock.branchNow()));
    this.folds.repaired();
    this.visitsEnded(result);
  }

  /** §6.1: token → member not removed. */
  who(token: string | undefined): Who {
    this.repair();
    const member = memberOfToken(this.deps.db, token);
    if (member === undefined) throw new DomainError('GUEST_TOKEN_INVALID');
    return { member, visit: visitById(this.deps.db, member.visit_id)! };
  }

  /** §6.1 "Allowed by state", for what this phase has. */
  allow(visit: VisitRow, action: GuestAction): void {
    const shown = shownOf(this.deps.db, visit);
    const no = (reason: string): never => {
      throw new DomainError('QR_NOT_ALLOWED', { reason });
    };
    const orders = action === 'quote' || action === 'send';
    if ((action === 'cart' || orders) && !this.settings().enabled) no('off');
    if (action === 'bill') {
      if (!this.settings().show_bill) no('off');
      if (shown === 'ended' && (this.endedOf(visit).bill_until ?? 0) <= this.now) no('ended');
      if (shown === 'being_cleaned') no(REFUSED_BY_STATE[shown]);
      return;
    }
    if (shown === 'ended') no('ended');
    if (action === 'cart' && (shown === 'paid' || shown === 'paused')) no(REFUSED_BY_STATE[shown]);
    if (action === 'ask_bill') {
      // §6.1: a party with an order at an open (or paused) table; else only for a bill of its own that is still open
      const bill_open = visit.seating_id !== null && visit.party_no !== null && partyBills(this.deps.db, visit.seating_id, visit.party_no).open > 0;
      if (shown !== 'open' && shown !== 'paused' && !(shown === 'ask_staff' && bill_open)) no(REFUSED_BY_STATE[shown]);
    }
    if (!orders) return;
    if (shown !== 'open') no(REFUSED_BY_STATE[shown]);
    if (openDayStartMs(this.state) === null) no('day_closed');
  }

  private lineContext(visit: VisitRow): LineContext {
    return { config: this.config(), state: this.state, table_id: visit.table_id };
  }

  /** V-6, V-8b: the seating whose orders are this party's and have no bill of their own yet; also after a join of tables. */
  private unbilledOf(visit: VisitRow): string | null {
    if (visit.seating_id === null || visit.party_no === null || (visit.state === 'ENDED' && visit.end_reason !== 'merged')) return null;
    const { db } = this.deps;
    const at = partyNow(db, visit.seating_id, visit.party_no);
    // the open bill of the seating is this party's only while the table says so (K-7)
    const state = db.prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(at.seating_id) as string | undefined;
    if (state === undefined || ['SEATED', 'NEEDS_CLEANING', 'CLOSED'].includes(state) || partyNoOf(db, at.seating_id) !== at.party_no) return null;
    return partyBills(db, at.seating_id, at.party_no).bills === 0 ? at.seating_id : null;
  }

  private billUntil(visit: VisitRow): number | null {
    if (visit.seating_id === null || visit.party_no === null) return null;
    const own = partyBills(this.deps.db, visit.seating_id, visit.party_no);
    const at = visit.end_reason === 'merged' ? partyNow(this.deps.db, visit.seating_id, visit.party_no) : null;
    const now = at === null ? null : partyBills(this.deps.db, at.seating_id, at.party_no);
    // V-6: the joined table still eats; asked again at every read
    if ((now?.open ?? 0) > 0 || (now !== null && this.unbilledOf(visit) !== null)) return this.now + BILL_READABLE_MS;
    // K-8: a bill closed as empty was never paid: there is nothing to read
    const closed = [own, now].flatMap((b) => (b === null || b.paid === 0 || b.last_closed_at === null ? [] : [b.last_closed_at]));
    return closed.length === 0 ? null : Math.max(...closed) + BILL_READABLE_MS;
  }

  endedOf(visit: VisitRow): Ended {
    return { ended: true, reason: visit.end_reason, bill_until: this.billUntil(visit), notice: this.sends.notice(visit.visit_id) };
  }

  // ---------------------------------------------------------------------------------------------- commands

  /** §6.1 (3): V-1. The table of a right code, for the limiter; undefined for a wrong one. */
  tableOfCode(code: string): string | undefined {
    return this.deps.db.prepare('SELECT table_id FROM table_qr_codes WHERE code = ?').pluck().get(code.toUpperCase()) as string | undefined;
  }

  nameOfTable(table_id: string): string {
    return (branchConfig()?.floors ?? []).flatMap((f) => f.tables).find((t) => t.table_id === table_id)?.name ?? table_id;
  }

  /** Is this phone at this table already? Then its scan makes nobody new (R1-5). */
  isHere(token: string | undefined, table_id: string): boolean {
    const member = memberOfToken(this.deps.db, token);
    const visit = member === undefined ? undefined : visitById(this.deps.db, member.visit_id);
    if (visit === undefined || visit.state === 'ENDED') return false;
    return visit.table_id === table_id || (visit.seating_id !== null && seatingOf(this.deps.db, table_id)?.seating_id === visit.seating_id);
  }

  join(input: ScanInput): { ask: { visit_id: string; name: string; items: number } } | { token: string; member_id: string; view: GuestView } {
    this.repair();
    const off = !this.settings().enabled;
    const { result: r } = this.deps.writer.run((tx) => scan({ ...tx, secrets: this.deps.secrets }, input, { unitsOf: (v) => this.carts.unitsOf(v), locked: (v) => this.carts.locked(v), off }));
    if (r.ask !== undefined) return { ask: r.ask };
    const visit = visitById(this.deps.db, r.visit_id)!;
    if (r.brings !== null) {
      this.carts.bring(r.brings, { visit_id: r.visit_id, member_id: r.member_id }, this.lineContext(visit));
      this.changed(r.brings.visit_id);
    }
    if (r.ended !== null) this.visitsEnded([{ visit_id: r.ended, reason: 'not_together' }]);
    this.touch(r.visit_id);
    if (shownOf(this.deps.db, visit) === 'being_cleaned') this.tellDirty(visit);
    this.changed(r.visit_id);
    const member = membersOf(this.deps.db, r.visit_id).find((m) => m.member_id === r.member_id)!;
    return { token: r.token ?? input.token!, member_id: r.member_id, view: this.view(visit, member) };
  }

  patchMe({ member, visit }: Who, patch: { name?: string | undefined; party_size?: number | undefined }): GuestView {
    this.deps.writer.run((tx) => {
      if (patch.name !== undefined) renameMember(tx.db, member, patch.name);
      setPartySize(tx.db, visit.visit_id, member.member_id, patch.party_size);
    });
    this.touch(visit.visit_id);
    this.changed(visit.visit_id);
    const again = visitById(this.deps.db, visit.visit_id)!;
    return this.view(again, membersOf(this.deps.db, visit.visit_id).find((m) => m.member_id === member.member_id)!);
  }

  cartOp({ member, visit }: Who, op_id: string, op: CartOp): { version: number; lines: ViewLine[] } {
    if (this.carts.apply(visit.visit_id, member.member_id, op_id, op, this.lineContext(visit), this.deps.ids, this.now)) {
      this.touch(visit.visit_id);
      this.changed(visit.visit_id);
    }
    return { version: this.live.get(visit.visit_id)?.version ?? 0, lines: this.viewLines(visit, membersOf(this.deps.db, visit.visit_id)) };
  }

  // ---------------------------------------------------------------------------------------------- the order (§3.4)

  private quoteOf(visit: VisitRow, serve?: 'sync' | 'immediate'): Quote {
    const { now_ms, utc_offset_ms } = hubTime(this.deps.clock);
    const config = this.config();
    return quoteCart(
      { db: this.deps.db, config, state: this.state, table_id: visit.table_id, now: now_ms, utc_offset_ms },
      { lines: this.carts.linesOf(visit.visit_id), seating_id: visit.seating_id, business_date: this.state.business_day!.business_date, config_hash: currentConfigEntry()!.snapshotHash, serve },
    );
  }

  /** §3.4 (1). `drop_refused`: "send the rest" takes the refused lines out of the cart first. */
  quote({ member, visit }: Who, o: { drop_refused?: boolean | undefined; for?: 'popup' | undefined; serve?: 'sync' | 'immediate' | undefined }): GuestQuote {
    if (this.carts.locked(visit.visit_id)) throw new DomainError('QR_NOT_ALLOWED', { reason: 'cart_locked' });
    let q = this.quoteOf(visit, o.serve);
    if (o.drop_refused === true && q.refused.size > 0) {
      this.carts.remove(visit.visit_id, member.member_id, new Set(q.refused.keys()), this.now);
      this.touch(visit.visit_id);
      this.changed(visit.visit_id);
      q = this.quoteOf(visit, o.serve);
    }
    return this.quoteView(visit, member, q, o.for === 'popup' && this.settings().show_promise);
  }

  private quoteView(visit: VisitRow, me: MemberRow, q: Quote, promise: boolean): GuestQuote {
    const members = membersOf(this.deps.db, visit.visit_id);
    const totals = new Map<number, string[]>();
    // nothing but dishes that are priced after weighing: no figure, not "0" (M-3)
    // whole rupees, as every screen says a total (05 R5-17, QA P5-37); the hash keeps the exact ones
    const unit = 10 ** hubBilling(this.config()).jurisdiction.currency_exponent;
    if (q.items.some((a) => a.line_total_minor !== null)) {
      for (const t of q.totals) {
        if (t.total_minor === null) continue;
        const shown = Math.round(t.total_minor / unit) * unit;
        totals.set(shown, [...(totals.get(shown) ?? []), t.name]);
      }
    }
    const choosing = new Set(this.carts.stillChoosing(visit.visit_id, me.member_id, this.now));
    return {
      quote_hash: q.quote_hash,
      lines: this.viewLines(visit, members).map((l) => ({ ...l, blocked: q.refused.get(l.line_id)?.why ?? null, left: q.refused.get(l.line_id)?.left ?? null })),
      totals: [...totals].map(([total_minor, modes]) => ({ total_minor, modes })),
      choosing: members.filter((m) => choosing.has(m.member_id)).map(shownName),
      promise_ms: promise ? q.promise() : null,
    };
  }

  /** §3.4 (2), S-1: `send_id` first, so that a repeat of a lost answer always hears what became of it. */
  send({ member, visit }: Who, o: { send_id: string; quote_hash: string; serve: 'sync' | 'immediate' }): Exclude<SendAnswer, { state: 'pending' }> | { state: 'pending'; send_id: string; by: string; remaining_ms: number } {
    const { visit_id } = visit;
    const payload_hash = payloadHash({ quote_hash: o.quote_hash, serve: o.serve });
    const known = sentBefore(this.deps.db, o.send_id, payload_hash) ?? this.sends.outcome(visit_id, o.send_id, payload_hash);
    if (known !== null) return known;
    if (this.sends.of(visit_id) === null) {
      this.allow(visit, 'send');
      if (this.carts.linesOf(visit_id).length === 0) throw new DomainError('QR_NOT_ALLOWED', { reason: 'empty' });
      const q = this.quoteOf(visit);
      if (q.quote_hash !== o.quote_hash) throw new DomainError('QR_QUOTE_CHANGED', { quote: this.quoteView(visit, member, q, false) });
      if (q.refused.size > 0) throw new DomainError('QR_ITEMS_REFUSED', { lines: [...q.refused].map(([line_id, r]) => ({ line_id, ...r })) });
      checkFull(this.lineContext(visit), this.carts.linesOf(visit_id)); // C-3
      this.sends.start({ send_id: o.send_id, visit_id, member_id: member.member_id, serve: o.serve, payload_hash, names: new Map(this.carts.linesOf(visit_id).map((l) => [l.line_id, this.nameOfLine(l)])), agreed: agreedOf(q) });
      try {
        this.flushCarts(); // C-1: on the disk before the phone hears "pending"
      } catch (err) {
        this.sends.undo(visit_id, o.send_id);
        throw err;
      }
      this.touch(visit_id);
      this.changed(visit_id);
    }
    const p = this.sends.of(visit_id)!;
    return { state: 'pending', send_id: p.send_id, by: this.nameOfFormer(p.member_id), remaining_ms: p.remaining_ms };
  }

  undo({ visit }: Who, send_id: string): { undone: boolean; state: ReturnType<PendingSends['undo']> } {
    const state = this.sends.undo(visit.visit_id, send_id);
    return { undone: state === 'undone', state };
  }

  // ---------------------------------------------------------------------------------------------- calls and the bill (§3.11)

  private asGuest<R>(run: (ctx: CommandCtx) => R): R {
    return this.deps.writer.run((tx) => run(guestCtx({ deps: this.deps, directory: this.directory, log: this.log }, tx))).result;
  }

  /** G-4: counted per day and pair, written every 10 seconds with one statement each; only pairs the owner has made */
  suggestionShown({ from_item_id, item_id }: { from_item_id: string; item_id: string }): void {
    if (this.config().items.find((i) => i.item_id === from_item_id)?.companions?.some((c) => c.item_id === item_id) !== true) return;
    const key = JSON.stringify([this.state.business_day?.business_date ?? localDate(this.deps.clock), from_item_id, item_id]);
    this.shown.set(key, (this.shown.get(key) ?? 0) + 1);
  }
  private readonly shown = new Map<string, number>();
  private shownAt = 0;
  private flushShown(): void {
    if (this.shown.size === 0 || this.now - this.shownAt < SHOWN_MS) return;
    this.shownAt = this.now;
    const rows = [...this.shown];
    this.deps.writer.run((tx) => {
      const add = tx.db.prepare('INSERT INTO qr_suggestion_shown (business_date, from_item_id, item_id, shown) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET shown = shown + excluded.shown');
      for (const [key, n] of rows) add.run(...(JSON.parse(key) as [string, string, string]), n);
    });
    this.shown.clear();
  }

  /** B-1 */
  call({ visit }: Who, shortcut_id: string): { first_at: number; repeated: boolean } {
    const shortcut = this.settings().shortcuts.find((s) => s.shortcut_id === shortcut_id && s.kind === 'call');
    if (shortcut === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'shortcut_id', message: 'unknown shortcut' }] });
    // the owner's two words: the staff's screens know neither the shortcut nor which language he reads
    const word = shortcut.name_en === shortcut.name_ur ? shortcut.name_en : `${shortcut.name_en} · ${shortcut.name_ur}`;
    const r = this.asGuest((ctx) => ring(ctx, this.config(), { visit_id: visit.visit_id, table_id: visit.table_id, reason: 'shortcut', shortcut_id, word }));
    this.done.get(visit.visit_id)?.delete(shortcut_id);
    this.touch(visit.visit_id);
    this.changed(visit.visit_id);
    return r;
  }

  /** B-3: the desk hears it as from RequestBill; the mode is what the last tap said. No payment. */
  askBill({ visit }: Who, mode_id: string): { first_at: number; repeated: boolean } {
    const mode = hubBilling(this.config()).settings.payment_modes.find((m) => m.mode_id === mode_id && m.is_active);
    if (mode === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'mode_id', message: 'unknown payment mode' }] });
    const { visit_id, table_id } = visit;
    const r = this.asGuest((ctx) => {
      const seating = visit.seating_id === null ? null : seatingOf(ctx.tx.db, table_id);
      if (seating === null || seating.seating_id !== visit.seating_id || seating.state === 'SEATED') throw new DomainError('TABLE_NO_ORDERS', { table_id });
      if (seating.state === 'ORDERED' || seating.state === 'FOOD_ON_TABLE') ctx.tx.append([billRequestedDraft(ctx, seating)]);
      const rung = ring(ctx, this.config(), { visit_id, table_id, reason: 'bill', mode_id, word: mode.name });
      if (!rung.repeated) {
        ctx.tx.db.prepare('UPDATE qr_visits SET bill_mode_id = ? WHERE visit_id = ?').run(mode_id, visit_id);
        const payload: GuestBillAskedPayload = { table_id: seating.primary_table_id, seating_id: seating.seating_id, visit_id, mode_id };
        ctx.tx.append([{ stream_type: 'table', stream_id: seating.primary_table_id, event_type: 'GuestBillAsked', schema_version: 1, payload, occurred_at: this.now, actor_id: GUEST_ACTOR_ID, device_id: GUEST_ACTOR_ID }]);
      }
      return rung;
    });
    this.touch(visit_id);
    this.changed(visit_id);
    return r;
  }

  /** M-4. Read when somebody opens the page, never pushed: the view says when to read again (`version`). */
  bill({ visit }: Who): { bills: GuestBill[]; prices: { currency: string; exponent: number } } {
    const { db } = this.deps;
    const config = this.config();
    const shown = shownOf(db, visit);
    const projected = shown === 'open' || shown === 'paused' || shown === 'ended' ? this.unbilledOf(visit) : null;
    const bills = guestBills({ db, config, directory: this.directory(), openDay: this.state.business_day?.business_date ?? null, now: this.now }, visit, { projected, nameOf: (id) => this.nameOfFormer(id) });
    const { currency, exponent } = this.menu().menu.prices;
    return { bills, prices: { currency, exponent } };
  }

  private readonly pdfs = new BillPdfs();
  /** §3.12: a page for each of the party's bills; null = there is none yet */
  billPdf(w: Who): Promise<Buffer> | null {
    const { bills, prices } = this.bill(w);
    if (bills.length === 0) return null;
    const { receipt } = hubBilling(this.config()).settings;
    const { utc_offset_ms } = hubTime(this.deps.clock);
    const said = (at: number) => new Date(at + utc_offset_ms).toISOString().slice(0, 16).replace('T', ' ');
    return this.pdfs.of(bills, {
      name: (this.deps.config.provisioned?.branch_name ?? '').trim(),
      lines: [receipt.address, receipt.phone].flatMap((x) => (x == null || x.trim() === '' ? [] : [x.trim()])),
      table: `Table ${this.nameOfTable(w.visit.table_id)}`,
      at: said(this.now),
      ...prices,
    }, paidTimes(this.deps.db, bills).map((at) => (at === null ? null : said(at))));
  }

  /** B-4. A scan never fails because of it. */
  private tellDirty({ visit_id, table_id }: VisitRow): void {
    if (this.toldDirty.has(visit_id)) return;
    this.toldDirty.add(visit_id);
    try {
      this.asGuest((ctx) => ctx.tx.append(dirtyDrafts(ctx, this.config(), { visit_id, table_id })));
    } catch (err) {
      this.log.error({ err, visit_id }, 'guest door: "clean it" failed');
    }
  }

  private callsOf(visit: VisitRow): GuestView['calls'] {
    const waiting: GuestView['calls'] = [];
    // both parties of joined tables may have asked for water: one line on the phone, the first one's time
    for (const a of shortcutCalls(this.deps.db, visit)) if (!waiting.some((c) => c.shortcut_id === a.values['shortcut_id'])) waiting.push({ shortcut_id: a.values['shortcut_id'] as string, at: calledAt(a), done: false });
    const seen = [...(this.done.get(visit.visit_id) ?? [])].filter(([id, at]) => this.now - at < DONE_SHOWN_MS && !waiting.some((c) => c.shortcut_id === id));
    return [...waiting, ...seen.map(([shortcut_id, at]) => ({ shortcut_id, at, done: true }))];
  }

  /** V-9b: a touch or a scroll, at most once a minute from the page. */
  touch(visit_id: string): void {
    const live = this.liveOf(visit_id);
    live.last_touch = this.now;
    live.last_open = this.now;
    if (live.asked) {
      live.asked = false;
      this.changed(visit_id);
    }
  }

  // ---------------------------------------------------------------------------------------------- views

  menu(): { etag: string; menu: GuestMenu } {
    const config = this.config();
    // tax rules go by the business day; without one, by today
    const date = this.state.business_day?.business_date ?? localDate(this.deps.clock);
    if (this.menuCache === null || this.menuCache.config !== config || this.menuCache.date !== date) {
      // 20 §4 "An old hub": a hub that did not know the prices by type kept them under the same hash
      const typed = hasTypePrices(config, 'dine_in') ? '-t' : '';
      this.menuCache = { config, date, etag: `"${currentConfigEntry()?.snapshotHash.slice(0, 32) ?? 'none'}-${date}-${this.photos.version}${typed}"`, menu: guestMenu(config, date, { photo: (id) => this.photos.of(id), video: (id) => this.photos.video(id) }) };
    }
    return { etag: this.menuCache.etag, menu: this.menuCache.menu };
  }

  view(visit: VisitRow, me: MemberRow): GuestView {
    return this.personal(this.shared(visit), me);
  }

  private personal(shared: Omit<GuestView, 'me'> & { first: string | null }, me: MemberRow): GuestView {
    const { first, ...view } = shared;
    return { ...view, ask_party_size: view.ask_party_size && first === me.member_id, me: { member_id: me.member_id, name: shownName(me) } };
  }

  /** §3.2, and "off" (§5.3) for a phone that could choose now: on the phone it is the same as a paused table (V-12). */
  private shownNow(visit: VisitRow): Shown {
    const shown = shownOf(this.deps.db, visit);
    return this.settings().enabled || shown === 'paid' || shown === 'ended' ? shown : 'paused';
  }

  /** What every phone of the visit sees, but `me`. */
  private shared(visit: VisitRow): Omit<GuestView, 'me'> & { first: string | null } {
    const { db } = this.deps;
    const members = membersOf(db, visit.visit_id);
    const live = this.live.get(visit.visit_id);
    const qr = this.settings();
    const seating = visit.seating_id === null ? null : (db.prepare('SELECT party_size, bill_requested_at FROM seatings WHERE seating_id = ?').get(visit.seating_id) as { party_size: number | null; bill_requested_at: number | null } | undefined);
    const table_ids = visit.state === 'SEATED' ? (db.prepare('SELECT table_id FROM seating_tables WHERE seating_id = ? ORDER BY joined_at, table_id').pluck().all(visit.seating_id) as string[]) : [visit.table_id];
    const names = new Map((branchConfig()?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
    const party_size = seating?.party_size ?? visit.party_size;
    const shown = this.shownNow(visit);
    return {
      version: live?.version ?? 0,
      state: visit.state,
      shown,
      tables: table_ids.map((id) => names.get(id) ?? id),
      party_size,
      ask_party_size: party_size === null,
      still_choosing: live?.asked ?? false,
      members: members.map((m) => ({ member_id: m.member_id, name: shownName(m), here: (live?.streams.get(m.member_id)?.length ?? 0) > 0 })),
      // §3.2: "no cart"; the lines stay in the memory for when the table goes on
      cart: { lines: shown === 'paid' || shown === 'paused' ? [] : this.viewLines(visit, members) },
      pending: this.pendingView(visit.visit_id),
      ...this.rounds(visit, qr),
      calls: this.callsOf(visit),
      bill_asked: seating?.bill_requested_at == null ? null : { mode_id: visit.bill_mode_id, at: seating.bill_requested_at },
      notice: this.sends.notice(visit.visit_id),
      settings: { show_status: qr.show_status, show_bill: qr.show_bill },
      first: members[0]?.member_id ?? null,
    };
  }

  /** §6.2: kept between the commits of the staff and the kitchen, so that a cart tap reads nothing */
  private rounds(visit: VisitRow, qr: SnapshotTableQr): Pick<GuestView, 'rounds' | 'after_meal'> {
    let all = this.roundsNow.get(visit.visit_id);
    if (all === undefined) {
      const config = branchConfig();
      all = config === null ? [] : roundsOf({ db: this.deps.db, config, state: this.state, now: this.now }, visit);
      this.roundsNow.set(visit.visit_id, all);
    }
    const ends = new Set(all.flatMap((r) => r.ends));
    const over = ends.has('tap') && !ends.has('waiting') && this.sends.of(visit.visit_id) === null;
    const rounds = all.map(({ order_id, source, placed_at, member_id, promise_ms, lines }) => ({
      order_id,
      source,
      placed_at,
      by: member_id === null ? null : this.nameOfFormer(member_id),
      promise_ms: qr.show_promise ? promise_ms : null,
      // the owner may keep the progress to himself; that a dish was taken off is always said (R11-8)
      lines: lines.map((l) => ({ ...l, status: qr.show_status || l.status === 'removed' ? l.status : null })),
    }));
    return { rounds, after_meal: !over ? null : ends.has('other') || !qr.show_status ? 'over' : 'served' };
  }

  private pendingView(visit_id: string): GuestView['pending'] {
    const p = this.sends.of(visit_id);
    if (p === null) return null;
    return { send_id: p.send_id, by: this.nameOfFormer(p.member_id), remaining_ms: p.remaining_ms, lines: p.lines.map((l) => ({ name: p.names.get(l.line_id) ?? '', quantity: l.quantity, wanted_g: l.wanted_g })) };
  }

  /** QA P5-19: what the dishes in the carts were called when they were last on the menu */
  private readonly names = new Map<string, string>();
  private nameOfLine(l: CartLine): string {
    const id = l.item_id ?? l.deal_id!;
    const config = branchConfig();
    const now = config?.items.find((i) => i.item_id === id)?.name ?? config?.deals.find((d) => d.deal_id === id)?.name;
    if (now !== undefined) this.names.set(id, now);
    return now ?? this.names.get(id) ?? '';
  }

  private viewLines(visit: VisitRow, members: readonly MemberRow[]): ViewLine[] {
    const lines = this.carts.linesOf(visit.visit_id);
    if (lines.length === 0) return [];
    const ctx = this.lineContext(visit);
    const names = new Map(members.map((m) => [m.member_id, shownName(m)]));
    const nameOf = (id: string) => names.get(id) ?? this.nameOfFormer(id);
    const why = this.currentAvailability().map;
    for (const l of lines) this.nameOfLine(l);
    return lines.map((l) => ({
      line_id: l.line_id,
      item_id: l.item_id ?? null,
      deal_id: l.deal_id ?? null,
      ...this.priced(ctx, l, why),
      quantity: l.quantity,
      wanted_g: l.wanted_g,
      chips: l.chips,
      note: l.note === '' ? null : l.note,
      added_by: nameOf(l.by),
      last_change: l.last === null ? null : { by: nameOf(l.last.by), what: l.last.what },
    }));
  }

  /** C-5. A menu change may leave a line that can no longer be made: it stays, marked, until somebody removes it. */
  private priced(ctx: LineContext, l: CartLine, why: ReadonlyMap<string, Why>): Pick<ViewLine, 'name' | 'options' | 'price_minor' | 'blocked'> {
    try {
      const p = priceLine(ctx, l);
      const parts = [l.item_id ?? l.deal_id!, ...l.deal_choices.map((c) => c.item_id)];
      return { ...p, blocked: parts.map((id) => why.get(id)).find((w) => w !== undefined) ?? null };
    } catch (err) {
      if (!(err instanceof DomainError)) throw err;
      return { name: this.nameOfLine(l), options: [], price_minor: null, blocked: 'gone' };
    }
  }

  private nameOfFormer(member_id: string): string {
    const row = this.deps.db.prepare('SELECT name, n FROM qr_members WHERE member_id = ?').get(member_id) as { name: string | null; n: number } | undefined;
    return row === undefined ? '' : shownName(row);
  }

  // ---------------------------------------------------------------------------------------------- streams (§6.2)

  private liveOf(visit_id: string): Live {
    let live = this.live.get(visit_id);
    if (live === undefined) {
      live = { streams: new Map(), version: 1, last_open: this.now, last_touch: this.now, asked: false, timer: null, sent_at: 0 };
      this.live.set(visit_id, live);
    }
    return live;
  }

  /** Connect: the view and the availability at once, the whole of both. Returns what to call when the socket closes. */
  open({ member, visit }: Who, stream: GuestStream): () => void {
    const live = this.liveOf(visit.visit_id);
    const list = live.streams.get(member.member_id) ?? [];
    list.push(stream);
    live.streams.set(member.member_id, list);
    while (list.length > STREAMS_PER_MEMBER) {
      const oldest = list.shift()!;
      oldest.send('replaced', {});
      oldest.close();
    }
    live.last_open = this.now;
    stream.send('view', this.view(visit, member));
    stream.send('availability', JSON.parse(this.currentAvailability().json));
    this.changed(visit.visit_id); // the others see "here"
    return () => {
      const at = list.indexOf(stream);
      if (at < 0) return;
      list.splice(at, 1);
      if (list.length === 0) live.streams.delete(member.member_id);
      live.last_open = this.now;
      this.changed(visit.visit_id);
    };
  }

  /** §6.4: for the staff's list of the phones at a table */
  phonesOf(visit_id: string): Array<{ member_id: string; name: string; here: boolean }> {
    return membersOf(this.deps.db, visit_id).map((m) => ({ member_id: m.member_id, name: shownName(m), here: (this.live.get(visit_id)?.streams.get(m.member_id)?.length ?? 0) > 0 }));
  }

  /** C-6, S-1a: the free tables where phones choose, and every table whose order waits for its five seconds */
  floor(): GuestsNow {
    if (!this.settings().enabled) return [];
    const rows = this.deps.db
      .prepare(
        `SELECT v.visit_id, v.table_id, v.seating_id, (SELECT COUNT(*) FROM qr_members m WHERE m.visit_id = v.visit_id AND m.left_at IS NULL AND m.removed_at IS NULL) AS phones
           FROM qr_visits v WHERE v.state <> 'ENDED' ORDER BY v.table_id, v.visit_id`,
      )
      .all() as Array<{ visit_id: string; table_id: string; seating_id: string | null; phones: number }>;
    return rows
      .map(({ visit_id, ...r }) => ({ ...r, sending: this.sends.of(visit_id) !== null }))
      .filter((r) => r.sending || (r.seating_id === null && r.phones > 0));
  }

  /** Once a second is soon enough: a send waits for five. */
  onFloor(tell: (tables: GuestsNow) => void): void {
    this.tellFloor = tell;
  }
  private tellFloor: (tables: GuestsNow) => void = () => undefined;
  private floorTold = '[]';
  private pushFloor(): void {
    const tables = this.floor();
    const json = JSON.stringify(tables);
    if (json === this.floorTold) return;
    this.floorTold = json;
    this.tellFloor(tables);
  }

  streams(): number {
    let n = 0;
    for (const live of this.live.values()) for (const list of live.streams.values()) n += list.length;
    return n;
  }

  /** A visit changed: its phones get the new view, at most five times a second, the last one always. */
  changed(visit_id: string): void {
    const live = this.live.get(visit_id);
    if (live === undefined) return;
    live.version += 1;
    if (live.streams.size === 0 || live.timer !== null) return;
    const wait = Math.max(0, live.sent_at + VIEW_GAP_MS - this.now);
    live.timer = setTimeout(() => {
      live.timer = null;
      live.sent_at = this.now;
      try {
        this.push(visit_id, live);
      } catch (err) {
        this.log.error({ err, visit_id }, 'guest door: view failed');
      }
    }, Math.min(wait, VIEW_GAP_MS));
    live.timer.unref();
  }

  private push(visit_id: string, live: Live): void {
    const visit = visitById(this.deps.db, visit_id);
    if (visit === undefined || visit.state === 'ENDED') return;
    const shared = this.shared(visit);
    const members = new Map(membersOf(this.deps.db, visit_id).map((m) => [m.member_id, m]));
    for (const [member_id, list] of live.streams) {
      const member = members.get(member_id);
      if (member === undefined) {
        for (const s of [...list]) s.close(); // left or removed
        continue;
      }
      const view = this.personal(shared, member);
      for (const s of list) s.send('view', view);
    }
  }

  /** The staff ended visits, or the timeout did: their phones read why, and the stream closes. */
  private visitsEnded(changes: readonly VisitChange[]): void {
    this.callsOver(changes);
    for (const { visit_id } of changes) {
      const visit = visitById(this.deps.db, visit_id);
      if (visit === undefined) continue;
      this.over.add(visit_id);
      this.done.delete(visit_id);
      this.toldDirty.delete(visit_id);
      // a joined table's bill is readable but not paid: the cart goes with the guests (V-1b)
      const paid = visit.seating_id !== null && visit.party_no !== null && partyBills(this.deps.db, visit.seating_id, visit.party_no).paid > 0;
      this.sends.visitEnded(visit_id, paid, visit.end_reason === 'day_closed');
      const ended = this.endedOf(visit);
      if (paid) this.carts.drop(visit_id); // V-10a: paid → dropped; unpaid → kept for V-1b
      const live = this.live.get(visit_id);
      if (live === undefined) continue;
      if (live.timer !== null) clearTimeout(live.timer);
      this.live.delete(visit_id);
      for (const list of live.streams.values())
        for (const s of [...list]) {
          s.send('ended', ended);
          s.close();
        }
    }
  }

  /** B-3b. What guests asked for never stands in the way of what the staff did: a failure is logged. */
  private callsOver(changes: readonly VisitChange[]): void {
    if (changes.length === 0) return;
    try {
      this.asGuest((ctx) => ctx.tx.append(closeOver(ctx, new Map(changes.map((c) => [c.visit_id, c.reason])))));
    } catch (err) {
      this.log.error({ err }, 'guest door: closing the calls failed');
    }
  }

  private callsMoved(appended: readonly PosEvent[]): void {
    for (const e of appended) {
      // B-3c: whoever claims nobody's table has its sheet open
      if (e.event_type !== 'TableMoved' && !(e.event_type === 'TableHolderChanged' && (e.payload as { reason: string }).reason !== 'claimed')) continue;
      const moved = e.payload as { seating_id: string; to_table_id?: string };
      setImmediate(() => {
        try {
          this.asGuest((ctx) => moveCalls(ctx, this.config(), moved));
        } catch (err) {
          this.log.error({ err }, 'guest door: moving the calls failed');
        }
      });
    }
  }

  // ---------------------------------------------------------------------------------------------- what the staff do

  /** Only notes; a throw here would skip the later hooks and the publish of a saved command (V-9a). */
  private afterCommit(appended: readonly PosEvent[]): void {
    if (appended.length === 0) return;
    this.stale = true;
    this.roundsNow.clear();
    this.callsMoved(appended);
    if (this.live.size === 0) return;
    setImmediate(() => {
      try {
        this.callsClosed(appended);
        for (const visit_id of this.visitsOf(appended)) this.changed(visit_id);
      } catch (err) {
        this.log.error({ err }, 'guest door: after commit failed');
      }
    });
  }

  /** R8-5: the phones read that somebody has seen to it, or that it is over. */
  private callsClosed(appended: readonly PosEvent[]): void {
    for (const e of appended) {
      if (e.event_type !== 'AlertClosed') continue;
      const { alert_id, reason } = e.payload as { alert_id: string; reason: string };
      const json = this.deps.db.prepare('SELECT values_json FROM alerts WHERE alert_id = ? AND kind = ?').pluck().get(alert_id, guestCallKind.kind) as string | undefined;
      if (json === undefined) continue;
      const { table_id, shortcut_id, ...rang } = JSON.parse(json) as { visit_id: string; table_id: string; shortcut_id?: string };
      // a call from before two tables were joined is answered to the guests who sit there now
      const visit_id = visitById(this.deps.db, rang.visit_id)?.end_reason === 'merged' ? visitAt(this.deps.db, table_id)?.visit_id : rang.visit_id;
      if (visit_id === undefined) continue;
      if (reason === 'done' && shortcut_id !== undefined && this.live.has(visit_id)) this.done.set(visit_id, (this.done.get(visit_id) ?? new Map<string, number>()).set(shortcut_id, e.recorded_at));
      this.changed(visit_id);
    }
  }

  /** The visits an event may have changed, by table or seating; bills by their seating. */
  private visitsOf(appended: readonly PosEvent[]): Set<string> {
    const keys = new Set<string>();
    for (const e of appended) {
      if (!['table', 'order', 'bill'].includes(e.stream_type)) continue;
      const p = e.payload as Record<string, unknown>;
      for (const k of ['table_id', 'seating_id', 'into_seating_id', 'from_seating_id', 'new_seating_id', 'to_table_id', 'from_table_id', 'into_table_id']) if (typeof p[k] === 'string') keys.add(p[k]);
      // the kitchen's steps name the line only; the stream is the round
      if (e.stream_type === 'order') {
        const seating = this.deps.db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck().get(e.stream_id) as string | undefined;
        if (seating !== undefined) keys.add(seating);
      }
      if (typeof p['table_key'] === 'string') keys.add(p['table_key'].replace(/^dine_in:/, ''));
      for (const id of Array.isArray(p['table_ids']) ? (p['table_ids'] as string[]) : []) keys.add(id);
      if (typeof p['bill_id'] === 'string') {
        const seating = this.deps.db.prepare('SELECT seating_id FROM bills WHERE bill_id = ?').pluck().get(p['bill_id']) as string | null | undefined;
        if (typeof seating === 'string') keys.add(seating);
      }
    }
    const out = new Set<string>();
    if (keys.size === 0) return out;
    const rows = this.deps.db.prepare(`SELECT visit_id, table_id, seating_id FROM qr_visits WHERE state <> 'ENDED'`).all() as Array<{ visit_id: string; table_id: string; seating_id: string | null }>;
    for (const r of rows) if (keys.has(r.table_id) || (r.seating_id !== null && keys.has(r.seating_id))) out.add(r.visit_id);
    return out;
  }

  // ---------------------------------------------------------------------------------------------- once a second

  tick(): void {
    // one that fails must not stop the others: without the ping every phone would drop
    for (const step of [() => this.sends.tick(), () => this.flushCarts(), () => this.flushShown(), () => this.pushAvailability(), () => this.endIdle(), () => this.pushFloor(), () => void (this.now - this.photosAt >= MIN_MS && void this.scanPhotos())]) {
      try {
        step();
      } catch (err) {
        this.log.error({ err }, 'guest door: a step of the tick failed');
      }
    }
    const now = this.now;
    if (now - this.pinged >= PING_MS) {
      this.pinged = now;
      for (const live of this.live.values()) for (const list of live.streams.values()) for (const s of list) s.send('ping', {});
    }
  }

  /** C-1: all changed carts in one transaction. */
  flushCarts(): void {
    if (this.carts.hasChanges()) this.carts.saved(this.deps.writer.run((tx) => this.carts.flush(tx.db, tx.clock.branchNow())).result);
    for (const visit_id of this.over) this.carts.forget(visit_id);
    this.over.clear();
  }

  private currentAvailability(): NonNullable<GuestService['availability']> {
    const { now_ms, utc_offset_ms } = hubTime(this.deps.clock);
    // hours change without an event: looked at again every minute
    const minute = Math.floor(now_ms / MIN_MS);
    const timed = this.settings().show_item_time;
    const due = timed && now_ms - this.timesAt >= ITEM_TIME_MS;
    if (this.availability !== null && !this.stale && !due && this.availabilityMinute === minute) return this.availability;
    this.stale = false;
    this.availabilityMinute = minute;
    const map = unavailableNow(this.deps.db, this.state, this.config(), now_ms, utc_offset_ms);
    const day_open = openDayStartMs(this.state) !== null;
    if (due) {
      this.timesAt = now_ms;
      this.times = itemMinutes(this.state, this.config(), now_ms);
    }
    const body = { menu: this.menu().etag, day_open, unavailable: [...map].map(([item_id, why]) => ({ item_id, why })), ...(timed && day_open ? { minutes: this.times } : {}), special: specialsNow(this.settings(), map, now_ms, utc_offset_ms), most_ordered: this.most(map, minute) };
    const same = this.availability !== null && JSON.stringify({ ...JSON.parse(this.availability.json), version: undefined }) === JSON.stringify(body);
    if (same) return this.availability!;
    const version = (this.availability?.version ?? 0) + 1;
    this.availability = { version, json: JSON.stringify({ version, ...body }), map, day_open };
    return this.availability;
  }
  /** B-13: a photo put into the folder is on the phones within a minute */
  async scanPhotos(): Promise<void> {
    this.photosAt = this.now;
    if (this.scanning) return; // the first look at a full menu may take longer than a minute
    this.scanning = true;
    try {
      if (!(await this.photos.scan(this.settings().media, this.now))) return;
      this.menuCache = null;
      this.stale = true;
    } catch (err) {
      this.log.error({ err }, 'guest door: photos could not be read');
    } finally {
      this.scanning = false;
    }
  }
  /** PR-4: counted once a minute, and only while a phone looks; what is sold out loses the tag at once */
  private most(why: ReadonlyMap<string, Why>, minute: number): string | null {
    const day = this.state.business_day;
    if (day === null || day.closed_at !== null) return null; // a closed day stays here until the next one is started (QA P7-11)
    const id = `${minute} ${currentConfigEntry()?.snapshotHash}`;
    if (this.sales.id !== id) this.sales = { id, units: unitsToday(this.deps.db, this.config(), this.settings(), day.business_date) };
    return mostOrdered(this.config(), this.sales.units, why);
  }
  private sales: { id: string; units: ReadonlyMap<string, number> } = { id: '', units: new Map() };
  /** P-2: read at most every 30 seconds, and only while a phone looks */
  private times: Record<string, number> = {};
  private timesAt = -Infinity;
  private availabilityMinute = -1;
  private pushed = 0;
  private pushedSettings: string | null = null;

  private pushAvailability(): void {
    if (this.streams() === 0) return;
    const a = this.currentAvailability();
    // every switch of the owner's shows in the view, also of a phone without a dish in the cart (QA P5-36)
    const settings = JSON.stringify(this.settings());
    const switched = this.pushedSettings !== null && this.pushedSettings !== settings;
    this.pushedSettings = settings;
    if (a.version === this.pushed && !switched) return;
    this.pushed = a.version;
    for (const [visit_id, live] of this.live) {
      for (const list of live.streams.values()) for (const s of list) s.send('availability', JSON.parse(a.json));
      if (switched || this.carts.linesOf(visit_id).length > 0) this.changed(visit_id); // its lines may be marked now (C-5)
    }
  }

  /** V-9b: a CHOOSING visit nobody looks at for N minutes, or nobody touches for 2 N. */
  private endIdle(): void {
    const now = this.now;
    const n = this.settings().choosing_timeout_min * MIN_MS;
    const rows = this.deps.db.prepare(`SELECT visit_id FROM qr_visits WHERE state = 'CHOOSING'`).pluck().all() as string[];
    const over: string[] = [];
    for (const visit_id of rows) {
      if (this.carts.locked(visit_id)) continue; // a pending send is let go first
      const live = this.live.get(visit_id);
      const open = live !== undefined && live.streams.size > 0;
      const last_open = live?.last_open ?? this.started;
      const last_touch = live?.last_touch ?? this.started;
      if ((!open && now - last_open >= n) || (open && now - last_touch >= 2 * n)) over.push(visit_id);
      else if (open && !live.asked && now - last_touch >= 2 * n - 2 * MIN_MS) {
        live.asked = true;
        this.changed(visit_id);
      }
    }
    if (over.length === 0) return;
    this.deps.writer.run((tx) => {
      for (const visit_id of over) endVisit(tx.db, visit_id, 'timeout', now);
    });
    this.visitsEnded(over.map((visit_id) => ({ visit_id, reason: 'timeout' as const })));
  }
}

function localDate(clock: HubDeps['clock']): string {
  const { now_ms, utc_offset_ms } = hubTime(clock);
  return new Date(now_ms + utc_offset_ms).toISOString().slice(0, 10);
}
