import type { BranchConfig, InventoryDayResponse, InventoryReplacement, ReceiveGoodsRequest, RecordCountRequest, RecordWasteRequest } from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { shortDate } from '../../i18n/token-label';
import { newUlid } from '../../app/ulid';
import { timeText } from '../alerts/labels';
import { Ico } from '../alerts/ui';
import { parseRupees } from '../owner/money';
import { createDayWatch } from '../staff/orders/order-screen/day-open';
import { START_DAY_HREF } from '../staff/orders/order-screen/DayNotStarted';
import { useShell } from '../staff/shell/hooks';
import { inventoryApi, type InventoryApi } from './api';
import { bare, draftKey, EMPTY_DRAFT, keptKey, lastUnit, loadDraft, loadPending, rememberUnit, saveDraft, savePending, type CountDraft, type Draft, type Line, type MoveForm, type OpenForm, type UndoForm } from './draft';
import { Field, Fields, FormDialog, HubAway, Info, ItemPicker, LargeDialog, Page, ReasonChips, SendButton, StateLine, Summary, Toggle, keepFocus, useCanSend, useClearOfBar, type PickItem } from './parts';
import { brokenPieces, costLabel, costValue, entryParts, errorText, fillLine, firstUnit, parseQty, qtyText, unitLabel } from './qty';
import { CloseSection, type ClosePage } from './close/CloseSection';
import { DRAFT_CHANGED, useStoredDraft } from './use-stored-draft';

// 08 v1.4 Part D §8.1 (device screen "Inventory", 05a screen key `inventory`, D-1; works in the 05b staff tablet), S9,
// S10, S11, S14, S18, S19, §6.1–§6.6 with the v1.0.1 patch: Dp-4 / §6.3 (only the Close screen sends `business_day_id`
// on a cooked waste and pairs it with a recount; here a waste is one RecordWaste on the open day), Dp-6 / Dp-21 (count
// help texts), Dp-12 (a count always sends `business_day_id`). §6 command_id idempotency: one command_id per sent
// payload, kept on the device until a definite answer, so a retry after a lost reply is the same command. Owner
// rulings G-6 / G-7 / G-10: every number and cost is the hub's (§6.6), never summed or converted here; the screen
// refuses nothing the hub allows — actions are only hidden per permission (S15), and the hub answers the rest.
// ⚠️ 08 v1.4.4 §8.3 (08e S-1a): the design, in the Pulse staff kit (S1a-1 – S1a-14); requests and rules unchanged.
// Commands are not queueable (§6): typed, unsent values stay in a local draft per (branch, business_day_id, staff).

type AItem = InventoryDayResponse['a_items'][number];
type CookedItem = InventoryDayResponse['cooked_items'][number];
/** `at`: the box the line is about (its `name`), or the reason (S1a-8) */
type Built<T> = { ok: true; payload: T } | { ok: false; error: string; at: string };
/** the line beside the pressed button; with `at`, only while that box still holds `was` (S1a-8, QA P1-06) */
type FormMsg = { text: string; at: string | null; was: string | null };
type Large = { stock_item_id: string; qty_stock_units: number; max_seen: number; retry: () => void };

const EMPTY_LINE: Line = { stock_item_id: '', unit: '', qty: '', pieces: '', price: '' };
const CHUNK = 20; // §3.3: 1 … 20 entries per command

function newMove(kind: MoveForm['kind']): MoveForm {
  if (kind === 'receive') return { kind, supplier: '', lines: [EMPTY_LINE] };
  if (kind === 'transfer') return { kind, from: '', lines: [EMPTY_LINE] };
  return { kind, stage: 'raw', line: EMPTY_LINE, reason: null, note: '' };
}

/**
 * S8 (packets only come by transfer): the items the branch config snapshot the shell already holds names as not a
 * packet (01a A-3 `inventory.items[].kind`). No kinds in the snapshot (none read yet, an older cloud) → an empty set:
 * every A-item is listed and the hub answers `not_packet`.
 */
function notPackets(snapshot: BranchConfig | null): ReadonlySet<string> {
  const inv = snapshot?.inventory;
  const items = inv !== null && typeof inv === 'object' ? (inv as { items?: unknown }).items : undefined;
  const out = new Set<string>();
  if (!Array.isArray(items)) return out;
  for (const x of items as unknown[]) {
    if (x === null || typeof x !== 'object') continue;
    const { stock_item_id: id, kind } = x as { stock_item_id?: unknown; kind?: unknown };
    if (typeof id === 'string' && typeof kind === 'string' && kind !== 'packet') out.add(id);
  }
  return out;
}

const MOVE_OF_ENTRY: Record<string, MoveForm['kind']> = { GoodsReceived: 'receive', StockTransferReceived: 'transfer', WasteRecorded: 'waste' };

/** S1a-3 / S1a-7: the hub holds a number for the item (0 is counted; "not counted" is not) */
const isCounted = (x: { count: AItem['count'] }): boolean => x.count !== null && x.count.qty_stock_units !== null;

const ENTRY_LABEL: Record<string, MessageKey> = { GoodsReceived: 'inventory.received', StockTransferReceived: 'inventory.transfer_in', WasteRecorded: 'inventory.waste', CountRecorded: 'inventory.count' };
/** the form that records an entry of this type */
const MOVE_OF: Record<string, MoveForm['kind']> = { GoodsReceived: 'receive', StockTransferReceived: 'transfer', WasteRecorded: 'waste' };
/** S1a-3: the entries shown before "Show all" */
const ENTRIES_FIRST = 3;

/** S1a-4: nothing typed or picked on this row (text typed in its search is not nothing) */
const isBlank = (l: Line): boolean => l.stock_item_id === '' && l.qty.trim() === '' && l.pieces.trim() === '' && l.price.trim() === '' && (l.search ?? '').trim() === '';

/** what the box named `at` holds now, with its row's item (a row moved by a removed one is not the same box) */
function valueAt(f: MoveForm | UndoForm | null, at: string): string | null {
  if (f === null) return null;
  if (f.kind === 'undo') return at === 'undo-note' ? f.note : valueAt(f.correct, at);
  if (at === 'reason') return f.kind === 'waste' ? f.reason : null;
  if (at === 'note') return f.kind === 'waste' ? `${f.reason} ${f.note}` : null;
  const [box, i] = at.split('.');
  const l = f.kind === 'waste' ? f.line : f.lines[Number(i)];
  if (l === undefined) return null;
  return `${l.stock_item_id} ${box === 'search' ? (l.search ?? '') : box === 'price' ? l.price : box === 'pieces' ? l.pieces : l.qty}`;
}

/** S3 lines from the form, as typed; `confirm` = the items the person confirmed as a large quantity (S19). */
function buildLines(lines: readonly Line[], view: InventoryDayResponse, withReceiveFields: boolean, confirm: ReadonlySet<string>): Built<ReceiveGoodsRequest['lines']> {
  const out: ReceiveGoodsRequest['lines'] = [];
  const none = lines.every(isBlank);
  for (const [i, l] of lines.entries()) {
    if (!none && isBlank(l)) continue;
    const q = parseQty(l.qty);
    const of = [...view.a_items, ...view.cooked_items].find((x) => x.stock_item_id === l.stock_item_id);
    const name = of?.name ?? '';
    // S1a-8: a bad number marks its own box and names the item
    const bad = (box: 'qty' | 'price' | 'pieces', key: MessageKey) => ({ ok: false, error: fillLine(t(key), { name }), at: `${box}.${i}` }) as const;
    if (l.stock_item_id === '' && (l.search ?? '').trim() !== '') return { ok: false, error: t('inventory.f.unpicked'), at: `search.${i}` };
    if (l.stock_item_id === '' || l.unit === '') return { ok: false, error: t('inventory.err.validation'), at: `search.${i}` };
    if (q === null) return bad('qty', 'inventory.count.bad_number');
    if (q.qty_num === 0) return bad('qty', 'inventory.f.qty_zero');
    if (brokenPieces(q, of, l.unit)) return bad('qty', 'inventory.f.whole_pieces');
    const line: ReceiveGoodsRequest['lines'][number] = { stock_item_id: l.stock_item_id, unit_name: l.unit, qty_num: q.qty_num, qty_den: q.qty_den };
    if (withReceiveFields) {
      const item = view.a_items.find((a) => a.stock_item_id === l.stock_item_id);
      if (item?.track_piece_count === true) {
        // S4: `piece_count` 1 … 100 000 required on a piece-tracked line
        if (l.pieces.trim() === '') return bad('pieces', 'inventory.err.pieces_required');
        const pieces = parseQty(l.pieces);
        if (pieces === null || pieces.qty_den !== 1 || pieces.qty_num < 1 || pieces.qty_num > 100_000) return bad('pieces', 'inventory.count.bad_number');
        line.piece_count = pieces.qty_num;
      }
      if (l.price.trim() !== '') {
        const price = parseRupees(l.price);
        if (!price.ok) return bad('price', 'inventory.count.bad_number');
        if (price.value === 0) return bad('price', 'inventory.f.price_zero');
        line.price_total_minor = String(price.value);
      }
    }
    if (confirm.has(l.stock_item_id)) line.confirm_large = true;
    out.push(line);
  }
  return { ok: true, payload: out };
}

type WasteFields = Omit<RecordWasteRequest, 'business_day_id'>;

function buildWaste(f: Extract<MoveForm, { kind: 'waste' }>, view: InventoryDayResponse, confirm: ReadonlySet<string>): Built<WasteFields> {
  const built = buildLines([f.line], view, false, confirm);
  if (!built.ok) return built;
  if (f.reason === null) return { ok: false, error: t('inventory.f.reason_missing'), at: 'reason' };
  // S1a-15 D-3: "Other" says nothing without its note
  if (f.reason === 'other' && f.note.trim() === '') return { ok: false, error: t('inventory.undo.note_missing'), at: 'note' };
  const l = built.payload[0]!;
  const p: WasteFields = { stage: f.stage, stock_item_id: l.stock_item_id, unit_name: l.unit_name, qty_num: l.qty_num, qty_den: l.qty_den ?? 1, reason: f.reason };
  if (f.note !== '') p.note = f.note;
  if (l.confirm_large === true) p.confirm_large = true;
  return { ok: true, payload: p };
}

/** S19 replacement: the reversed command's payload without command fields (a waste takes the reversed event's day). */
function buildReplacement(f: MoveForm, view: InventoryDayResponse, confirm: ReadonlySet<string>): Built<InventoryReplacement> {
  if (f.kind === 'waste') return buildWaste(f, view, confirm) as Built<InventoryReplacement>;
  const lines = buildLines(f.lines, view, f.kind === 'receive', confirm);
  if (!lines.ok) return lines;
  if (f.kind === 'transfer') return { ok: true, payload: { from_label: f.from, lines: lines.payload } as InventoryReplacement };
  return { ok: true, payload: (f.supplier.trim() === '' ? { lines: lines.payload } : { supplier_name_freetext: f.supplier, lines: lines.payload }) as InventoryReplacement };
}

type FormItem = PickItem & { units: readonly string[]; track_piece_count: boolean };

/** One item of a form: the search, or the picked item with its quantity, unit and (Receive) price, S1a-4 / S1a-5. */
function LineRow({ i, line, bad, items, pieces, price, onChange, defaultUnit, onRemove }: { i: number; line: Line; bad: string | null; items: readonly FormItem[]; pieces: boolean; price: boolean; onChange: (l: Line) => void; defaultUnit: (id: string) => string; onRemove?: (() => void) | undefined }) {
  const item = items.find((x) => x.stock_item_id === line.stock_item_id);
  const qty = useRef<HTMLInputElement>(null);
  const justPicked = useRef(false);
  useEffect(() => {
    if (item === undefined || !justPicked.current) return;
    justPicked.current = false;
    qty.current?.focus();
  }, [item]);
  return (
    <div className={`inv-rr${price ? ' has-price' : ''}${item === undefined ? ' is-new' : ''}`} data-line={i}>
      <ItemPicker
        i={i}
        items={items}
        value={line.stock_item_id}
        search={line.search ?? ''}
        bad={bad === `search.${i}`}
        onSearch={(search) => onChange({ ...line, search })}
        onPick={(id) => {
          justPicked.current = id !== '';
          onChange({ ...line, stock_item_id: id, unit: id === '' ? '' : defaultUnit(id), search: '' });
        }}
      />
      {item !== undefined && (
        <>
          <Field label={t('inventory.f.qty')}>
            <input ref={qty} className="inp" name={`qty.${i}`} aria-invalid={bad === `qty.${i}` || undefined} inputMode="decimal" autoComplete="off" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} />
          </Field>
          <Field label={t('inventory.f.unit')}>
            <select className="inp" name={`unit.${i}`} value={line.unit} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
              {item.units.map((u) => (
                <option key={u} value={u}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </Field>
          {price && (
            <Field label={t('inventory.f.price')}>
              <input className="inp" name={`price.${i}`} aria-invalid={bad === `price.${i}` || undefined} inputMode="decimal" autoComplete="off" placeholder={t('inventory.f.no_price')} value={line.price} onChange={(e) => onChange({ ...line, price: e.target.value })} />
            </Field>
          )}
          {pieces && item.track_piece_count && (
            <Field label={t('inventory.f.pieces')} className="inv-rr__pcs">
              <input className="inp" name={`pieces.${i}`} aria-invalid={bad === `pieces.${i}` || undefined} inputMode="numeric" autoComplete="off" value={line.pieces} onChange={(e) => onChange({ ...line, pieces: e.target.value })} />
            </Field>
          )}
        </>
      )}
      {onRemove !== undefined && (
        <button type="button" className="inv-rr__x" aria-label={`${t('inventory.f.remove_line')}${item === undefined ? '' : `: ${item.name}`}`} onClick={onRemove}>
          <Ico name="x" />
        </button>
      )}
    </div>
  );
}

interface MoveFieldsProps {
  form: MoveForm;
  /** the box to mark (S1a-8) */
  bad: string | null;
  view: InventoryDayResponse;
  notPacket: ReadonlySet<string>;
  onChange: (f: MoveForm) => void;
  defaultUnit: (id: string) => string;
}

function MoveFields({ form, bad, view, notPacket, onChange, defaultUnit }: MoveFieldsProps) {
  const aItems: FormItem[] = view.a_items.map((a) => ({ stock_item_id: a.stock_item_id, name: a.name, code: a.code, units: a.units.map((u) => u.unit_name), track_piece_count: a.track_piece_count }));
  if (form.kind === 'waste') {
    const items: FormItem[] = form.stage === 'cooked' ? view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, code: null, units: [c.stock_unit], track_piece_count: false })) : aItems;
    return (
      <>
        <div className="seg seg--fill inv-seg" role="group" aria-label={t('inventory.f.stage')}>
          {(['raw', 'cooked'] as const).map((stage) => (
            <button key={stage} type="button" aria-pressed={form.stage === stage} onClick={() => form.stage !== stage && onChange({ ...form, stage, line: EMPTY_LINE })}>
              {t(`inventory.stage.${stage}`)}
            </button>
          ))}
        </div>
        <LineRow i={0} line={form.line} bad={bad} items={items} pieces={false} price={false} defaultUnit={defaultUnit} onChange={(line) => onChange({ ...form, line })} />
        <ReasonChips value={form.reason} bad={bad === 'reason'} onPick={(reason) => onChange({ ...form, reason })} />
        <Field label={t('inventory.f.note')}>
          <input className="inp" name="note" aria-invalid={bad === 'note' || undefined} maxLength={200} value={form.note} onChange={(e) => onChange({ ...form, note: e.target.value })} />
        </Field>
      </>
    );
  }
  const receive = form.kind === 'receive';
  const lineItems = receive ? aItems : aItems.filter((a) => !notPacket.has(a.stock_item_id));
  // the search row stays last: picking an item there opens the next one, up to 20 (§3.3)
  const setLine = (i: number, l: Line) => {
    const lines = form.lines.map((x, j) => (j === i ? l : x));
    const last = lines[lines.length - 1]!;
    onChange({ ...form, lines: last.stock_item_id !== '' && lines.length < CHUNK ? [...lines, EMPTY_LINE] : lines });
  };
  return (
    <>
      {form.kind === 'receive' ? (
        <Field label={t('inventory.f.supplier')} className="inv-sup">
          <input className="inp" name="supplier" maxLength={60} value={form.supplier} onChange={(e) => onChange({ ...form, supplier: e.target.value })} />
        </Field>
      ) : (
        <Field label={t('inventory.f.from')} className="inv-sup">
          <input className="inp" name="from" maxLength={40} value={form.from} onChange={(e) => onChange({ ...form, from: e.target.value })} />
        </Field>
      )}
      <div className="inv-rl">
        <div className={`inv-rh${receive ? ' has-price' : ''}`} aria-hidden="true">
          <span>{t('inventory.f.item')}</span>
          <span>{t('inventory.f.qty')}</span>
          <span>{t('inventory.f.unit')}</span>
          {receive && <span>{t('inventory.f.price')}</span>}
        </div>
        {form.lines.map((l, i) => {
          // S1a-5: an item on another line of this form is not listed (the hub refuses a repeated item)
          const taken = new Set(form.lines.filter((_, j) => j !== i).map((x) => x.stock_item_id));
          const last = i === form.lines.length - 1;
          return (
            <LineRow
              key={i}
              i={i}
              line={l}
              bad={bad}
              items={lineItems.filter((x) => !taken.has(x.stock_item_id))}
              pieces={receive}
              price={receive}
              defaultUnit={defaultUnit}
              onChange={(x) => setLine(i, x)}
              onRemove={
                last && l.stock_item_id === ''
                  ? undefined
                  : () => {
                      const rest = form.lines.filter((_, j) => j !== i);
                      onChange({ ...form, lines: rest.length === 0 || rest[rest.length - 1]!.stock_item_id !== '' ? [...rest, EMPTY_LINE] : rest });
                    }
              }
            />
          );
        })}
      </div>
      {form.lines.length >= CHUNK && form.lines[CHUNK - 1]!.stock_item_id !== '' && <p className="inv-hint inv__max">{t('inventory.f.max_lines')}</p>}
    </>
  );
}

type Load = { status: 'loading' } | { status: 'error'; error: HubError } | { status: 'ready'; view: InventoryDayResponse };

export function InventoryScreen({ api: given }: { api?: InventoryApi }) {
  const shell = useShell();
  const api = useMemo(() => given ?? inventoryApi(shell.api), [given, shell.api]);
  const perm = shell.permissions;
  const canReceive = perm.allowed('receive-stock');
  const canWaste = perm.allowed('record-waste');
  const mayCount = perm.allowed('count-inventory');
  const staffId = shell.me?.staff_id ?? '';
  const offset = shell.clock.utcOffsetMs;

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const dayId = useRef<string | null>(null);
  const alive = useRef(true);
  const readNo = useRef(0);
  /** reads the shown day, or the day `id` (null = the hub's default); false = not read (`keep`: the shown day stays) */
  const read = useCallback(
    async (id: string | null = dayId.current, keep = false): Promise<boolean> => {
      const mine = (readNo.current += 1);
      const r = await api.day(id);
      // a later read answers for this one
      if (!alive.current || mine !== readNo.current) return r.ok;
      if (r.ok) {
        dayId.current = r.data.business_day_id;
        setLoad({ status: 'ready', view: r.data });
      } else if (id === null && r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_FOUND') {
        // S1a-3 (QA P1-34): the hub has no day to show, so none is shown ("Start the day first")
        dayId.current = null;
        setLoad({ status: 'error', error: r.error });
      } else if (!keep && !(r.error.kind === 'network' && r.error.aborted === true)) setLoad((prev) => (prev.status === 'ready' && r.error.kind === 'network' ? prev : { status: 'error', error: r.error }));
      return r.ok;
    },
    [api],
  );
  useEffect(() => {
    alive.current = true;
    void read();
    // §6: the screen refetches inventory-day on focus (no WS message)
    const again = () => void read();
    window.addEventListener('focus', again);
    window.addEventListener(DRAFT_CHANGED, again);
    return () => {
      alive.current = false;
      window.removeEventListener('focus', again);
      window.removeEventListener(DRAFT_CHANGED, again);
    };
  }, [read]);
  // S1a-9: the hub is back (00 CR-6) → the day is read again by itself
  const live = shell.live as typeof shell.live | undefined;
  useEffect(() => live?.subscribe((m) => m.kind === 'reconnect' && void read()), [live, read]);
  // S1a-9 (QA P1-26): no day to show and one opens, here or on another device → it is read once
  const noDay = load.status !== 'ready';
  useEffect(() => (noDay ? live?.subscribe((m) => m.kind === 'event' && m.event.event_type === 'BusinessDayOpened' && void read(null)) : undefined), [live, read, noDay]);

  // S1a-3 (QA P1-33): is a day open, from what the staff socket carries (no read): then a closed day has its way back
  const [dayOpen, setDayOpen] = useState(false);
  useEffect(() => {
    if (live === undefined) return;
    const watch = createDayWatch(live);
    const now = () => setDayOpen(watch.state() === 'open');
    now();
    const off = watch.subscribe(now);
    return () => {
      off();
      watch.dispose();
    };
  }, [live]);

  const view = load.status === 'ready' ? load.view : null;
  const key = view === null ? null : draftKey(shell.meta.branchId, view.business_day_id, staffId);
  const [draft, setDraft] = useStoredDraft<Draft>(key, EMPTY_DRAFT, loadDraft, saveDraft);

  const [msg, setMsg] = useState<{ text: string; error: boolean; at: 'top' | 'count' } | null>(null);
  const [formMsgNow, setFormMsg] = useState<FormMsg | null>(null);
  const [large, setLarge] = useState<Large | null>(null);
  // S1a-8: which button is sending ("Saving…"); every send button is off meanwhile
  const [busyAt, setBusyAt] = useState<'form' | 'count' | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  const busy = busyAt !== null || closeBusy;
  const canSendNow = useCanSend();
  // S1a-7: the item whose typed number is not one; the items whose other figures are open
  const [badRow, setBadRow] = useState<string | null>(null);
  const [figsOf, setFigsOf] = useState<ReadonlySet<string>>(new Set());
  const [closePage, setClosePage] = useState<ClosePage>(null);
  // S1a-3: an earlier day opened from the open one: its head has "‹ Back to today"
  const [away, setAway] = useState(false);
  const [scroller, clearOfBar] = useClearOfBar();
  const [focusItem, setFocusItem] = useState<string | null>(null);
  useEffect(() => {
    if (focusItem === null || closePage !== null) return;
    setFocusItem(null);
    const el = document.getElementsByName(`count.${focusItem}`)[0];
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus();
  }, [focusItem, closePage]);
  // S1a-8 (QA P1-19): "Saved" is seen: a line at the page's top comes into view when it is said
  const topText = msg !== null && msg.at === 'top' ? msg : null;
  useEffect(() => {
    if (topText !== null) document.querySelector('.inv .inv__top')?.scrollIntoView?.({ block: 'center' });
  }, [topText]);
  // S1a-8 (QA P1-15, P1-17): the box a refused Save marked comes into view, clear of the buttons (its scroll margin: the CSS)
  const refusedAt = formMsgNow !== null && formMsgNow.at !== null ? formMsgNow : null;
  // QA P1-35: each refusal of the count is a new line, so the same row comes into view again
  const refusedCount = badRow !== null && msg !== null && msg.at === 'count' && msg.error ? msg : null;
  useEffect(() => {
    if (refusedAt !== null || refusedCount !== null) document.querySelector(':is(.inv-dlg, .inv) :is([aria-invalid="true"], .inv-chips.is-bad)')?.scrollIntoView?.({ block: 'start' });
  }, [refusedAt, refusedCount]);

  /**
   * G-18 (a) / Dp-21: open another day by its id (the hub's `closable_day`: last night's day, still without a sheet);
   * the screen then shows that day, so its counts carry that `business_day_id` (Dp-12).
   */
  const openDay = async (id: string): Promise<boolean> => {
    setMsg(null);
    if (!(await read(id, true))) {
      setMsg({ text: t('inventory.hub_down'), error: true, at: 'top' });
      return false;
    }
    setAway(true);
    return true;
  };
  /** S1a-3: back to the hub's default day (today); the shown day stays only when the read got no answer */
  const home = () => {
    setClosePage(null);
    setAway(false);
    setMsg(null);
    void read(null, true);
  };

  // S1a-12: the hub's stock page, for the people `startDayMode` gives it to
  const stockLink =
    perm.allowed('manage-stock') && perm.scope('manage-stock') === 'branch' ? (
      <a className="inv__stock" href={START_DAY_HREF}>
        {t('inventory.stock_link')}
        <Ico name="chev" />
      </a>
    ) : null;

  if (load.status === 'loading')
    return (
      <Page title={t('inventory.title')}>
        <p className="inv-hint inv-pad" role="status">
          {t('inventory.loading')}
        </p>
      </Page>
    );
  if (load.status === 'error') {
    const e = load.error;
    const none = e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_FOUND' && e.details['business_day_id'] == null;
    const text = e.kind === 'network' ? t('inventory.hub_down') : none ? t('inventory.start_day') : errorText(e);
    // S1a-15 D-4: with no day to show the past sheets still open; one that is open stays, whatever the next day read says
    const sheets = closePage === 'list' || closePage === 'detail' ? closePage : null;
    // the same places as below: the section keeps its list when a day opens meanwhile
    return (
      <>
        <div className="inv-scroll" ref={scroller}>
          {sheets === null && (
            <Page title={t('inventory.title')} right={stockLink}>
              <div className="inv-pg inv-pg--one">
                <StateLine tone="warn" text={text} />
                <button type="button" className="btn btn--primary btn--lg" onClick={() => void read()}>
                  {t('inventory.retry')}
                </button>
              </div>
            </Page>
          )}
          <CloseSection view={null} inventory={api} page={none || sheets !== null ? sheets : 'hidden'} onPage={setClosePage} onHome={home} onChanged={() => void read()} onOpenDay={openDay} onCount={null} />
        </div>
      </>
    );
  }
  const v = load.view;
  const dayIdNow = v.business_day_id;
  // S14, Dp-7: a day with a sheet takes no counts (QA P1-34)
  const canCount = mayCount && v.sheet === null;
  // G-18 (a): on the open day, the latest closed day still without a sheet (the hub's; null when none)
  const lastNight = v.day_state === 'open' ? v.closable_day : null;

  // S1a-5: the last unit used on this device, else kg / l, else the stock unit
  const defaultUnit = (id: string): string => {
    const a = v.a_items.find((x) => x.stock_item_id === id);
    if (a === undefined) return v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';
    const names = a.units.map((u) => u.unit_name);
    const last = lastUnit(shell.device.id, id);
    return last !== null && names.includes(last) ? last : firstUnit(a.stock_unit, names);
  };
  const notPacket = notPackets(shell.config.snapshot());
  const unitOf = (id: string): string => v.a_items.find((x) => x.stock_item_id === id)?.stock_unit ?? v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';

  const pendingAt = draftKey(shell.meta.branchId, dayIdNow, staffId);
  /** S1a-9: this command's last send got no answer (its command_id is still kept) */
  const lostOf = (cmd: string): boolean => Object.keys(loadPending(pendingAt)).some((k) => k.startsWith(`${cmd}:`));
  const forget = (pk: string) => {
    const p = loadPending(pendingAt);
    if (p[pk] === undefined) return;
    savePending(pendingAt, Object.fromEntries(Object.entries(p).filter(([k]) => k !== pk)));
  };

  /**
   * One hub call; S19 large quantity → "sure?" then `again` with that item confirmed (a new payload: a new command).
   * §6 / §6.1: the command_id is the one kept for this exact payload when its answer was lost, else a new one; kept on
   * the device until a definite answer (2xx or a refusal), so the retry is the same command (the hub returns the
   * stored result).
   */
  async function send<T>(
    cmd: 'receive' | 'transfer' | 'waste' | 'count' | 'reverse',
    payload: object,
    call: (commandId: string) => Promise<HubResult<T>>,
    again: (id: string) => void,
    onError: ((text: string, lost: boolean) => void) | null = null,
    onLost: () => void = () => {},
  ): Promise<T | null> {
    const pk = `${cmd}:${JSON.stringify(payload)}`;
    const pending = loadPending(pendingAt);
    let commandId = pending[pk];
    if (commandId === undefined) {
      commandId = newUlid();
      savePending(pendingAt, { ...pending, [pk]: commandId });
    }
    setBusyAt(cmd === 'count' ? 'count' : 'form');
    const r = await call(commandId);
    setBusyAt(null);
    if (r.ok || r.error.kind !== 'network') forget(pk);
    if (r.ok) return r.data;
    if (r.error.kind === 'api' && r.error.code === 'INVENTORY_LARGE_QUANTITY') {
      const d = r.error.details;
      const id = String(d['stock_item_id']);
      setLarge({ stock_item_id: id, qty_stock_units: Number(d['qty_stock_units']), max_seen: Number(d['max_seen']), retry: () => again(id) });
      return null;
    }
    const lost = r.error.kind === 'network';
    if (lost) onLost();
    if (r.error.kind === 'network' && r.error.aborted === true) return null;
    if (onError !== null) onError(errorText(r.error), lost);
    else if (!lost) setFormMsg({ text: errorText(r.error), at: null, was: null }); // a lost one: the draft says it (`lostLine`)
    // S1a-9 (QA P1-14): the hub may have stored it → one day read, so its entry shows; it decides nothing
    if (lost) void read(undefined, true);
    return null;
  }

  const without = (d: Draft, k: string) => Object.fromEntries(Object.entries(d.kept).filter(([x]) => x !== k));
  /** S1a-4: Back keeps what was typed for the same action, Cancel drops it */
  const leaveForm = (keep: boolean) => {
    setFormMsg(null);
    setDraft((d) => (d.form === null ? d : { ...d, form: null, kept: keep ? { ...d.kept, [keptKey(d.form)]: d.form } : without(d, keptKey(d.form)) }));
  };
  const leaveUndo = (keep: boolean) => {
    setFormMsg(null);
    setDraft((d) => (d.undo === null ? d : { ...d, undo: null, kept: keep ? { ...d.kept, [keptKey(d.undo)]: d.undo } : without(d, keptKey(d.undo)) }));
  };
  /**
   * S14: a move (receive, transfer, waste) always lands on the open day. Shown the open day → read it again; shown a
   * closed day → read the hub's default day (the open day) so the entry shows in "My entries", and say so.
   */
  const moved = () => {
    leaveForm(false);
    const open = v.day_state === 'open';
    setMsg({ text: t(open ? 'inventory.saved' : 'inventory.saved_open_day'), error: false, at: 'top' });
    if (!open) setAway(false);
    void read(open ? undefined : null);
  };

  /** S1a-8: refused here, before any send: the line is about one box and goes when that box changes */
  const refuse = (f: MoveForm | UndoForm, e: { error: string; at: string }) => setFormMsg({ text: e.error, at: e.at, was: valueAt(f, e.at) });

  /**
   * S1a-9 (QA P1-21): `sent` is in the draft before the send, so an app closed meanwhile keeps it too. No answer → it
   * stays; a refusal of this same form clears it, a refusal of a changed one leaves the earlier send's.
   */
  const setSent = (f: OpenForm, sent: string | undefined) => {
    const mark = <F extends OpenForm>(x: F | null): F | null => (x !== null && keptKey(x) === keptKey(f) ? { ...x, sent } : x);
    setDraft((d) => (f.kind === 'undo' ? { ...d, undo: mark(d.undo) } : { ...d, form: mark(d.form) }));
  };
  async function sendForm<T>(f: OpenForm, cmd: 'receive' | 'transfer' | 'waste' | 'reverse', payload: object, call: (commandId: string) => Promise<HubResult<T>>, again: (id: string) => void): Promise<T | null> {
    let lost = false;
    setSent(f, bare(f));
    const res = await send(cmd, payload, call, again, null, () => (lost = true));
    if (res === null && !lost) setSent(f, f.sent === bare(f) ? undefined : f.sent);
    return res;
  }
  /**
   * S1a-9 (QA P1-29): the undone entry may be the one a waiting form of its kind has sent, so that form's next Save must
   * be a new command. `sent: ''` is no form's values: it says "a second entry" until an answer or Cancel.
   */
  const dropWaiting = (entryType: string) => {
    const kind = MOVE_OF[entryType];
    if (kind === undefined) return;
    if ((draft.form?.kind === kind ? draft.form : draft.kept[kind])?.sent === undefined) return;
    savePending(pendingAt, Object.fromEntries(Object.entries(loadPending(pendingAt)).filter(([k]) => !k.startsWith(`${kind}:`))));
    setDraft((d) => (d.form?.kind === kind ? { ...d, form: { ...d.form, sent: '' } } : d.kept[kind] === undefined ? d : { ...d, kept: { ...d.kept, [kind]: { ...d.kept[kind], sent: '' } } }));
  };
  /** what an unanswered send says of this form: the same form is the same command, a changed move is a second entry (P1-14) */
  const lostLine = (f: OpenForm | null): string | null =>
    f === null || f.sent === undefined || busyAt === 'form' ? null : t(f.kind !== 'undo' && f.sent !== bare(f) ? 'inventory.f.second_entry' : 'inventory.err.network');

  async function submitMove(f: MoveForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const again = (id: string) => void submitMove(f, new Set([...confirm, id]));
    if (f.kind === 'waste') {
      // §6.3 / Dp-4: no `business_day_id` here (only the Close screen sends it): the open day, raw or cooked
      const w = buildWaste(f, v, confirm);
      if (!w.ok) return refuse(f, w);
      const payload: RecordWasteRequest = w.payload;
      const res = await sendForm(f, 'waste', payload, (id) => api.waste(payload, id), again);
      if (res === null) return;
      if (f.stage === 'raw') rememberUnit(shell.device.id, f.line.stock_item_id, f.line.unit);
      return moved();
    }
    const lines = buildLines(f.lines, v, f.kind === 'receive', confirm);
    if (!lines.ok) return refuse(f, lines);
    let res: unknown;
    if (f.kind === 'receive') {
      const p: ReceiveGoodsRequest = f.supplier.trim() === '' ? { lines: lines.payload } : { supplier_name_freetext: f.supplier, lines: lines.payload };
      res = await sendForm(f, 'receive', p, (id) => api.receive(p, id), again);
    } else {
      const p = { from_label: f.from, lines: lines.payload };
      res = await sendForm(f, 'transfer', p, (id) => api.transfer(p, id), again);
    }
    if (res === null) return;
    for (const l of f.lines) rememberUnit(shell.device.id, l.stock_item_id, l.unit);
    moved();
  }

  async function submitUndo(f: UndoForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const note = f.note.trim();
    if (note === '') return refuse(f, { error: t('inventory.undo.note_missing'), at: 'undo-note' });
    let replacement: InventoryReplacement | undefined;
    if (f.correct !== null) {
      const b = buildReplacement(f.correct, v, confirm);
      if (!b.ok) return refuse(f, b);
      replacement = b.payload;
    }
    const p = replacement === undefined ? { event_id: f.event_id, note: f.note } : { event_id: f.event_id, note: f.note, replacement };
    const res = await sendForm(f, 'reverse', p, (id) => api.reverse(p, id), (id) => void submitUndo(f, new Set([...confirm, id])));
    if (res === null) return;
    dropWaiting(f.entry_type);
    leaveUndo(false);
    setMsg({ text: t('inventory.saved'), error: false, at: 'top' });
    void read();
  }

  // S9 / Dp-12: the typed counts (blank = not sent), in the screen's order, always with the day the screen shows
  async function saveCounts(): Promise<void> {
    setMsg(null);
    setBadRow(null);
    const rows = [...v.a_items, ...v.cooked_items].map((x) => ({ id: x.stock_item_id, name: x.name, unit: x.stock_unit, item: x }));
    const entries: RecordCountRequest['entries'] = [];
    for (const r of rows) {
      const c = draft.counts[r.id];
      if (c === undefined || c.text.trim() === '') continue;
      const q = parseQty(c.text);
      const unit = c.unit || r.unit;
      if (q === null || brokenPieces(q, r.item, unit)) {
        setBadRow(r.id);
        return setMsg({ text: fillLine(t(q === null ? 'inventory.count.bad_number' : 'inventory.f.whole_pieces'), { name: r.name }), error: true, at: 'count' });
      }
      entries.push({ stock_item_id: r.id, qty: { unit_name: unit, ...q }, is_estimated: c.estimated });
    }
    if (entries.length === 0) return;
    await sendCounts(entries, new Set(), draft.counts);
  }

  /** §3.3: 1 … 20 entries per command; "sure?" (S19) re-sends from the refused chunk on, never a saved chunk */
  async function sendCounts(entries: RecordCountRequest['entries'], confirm: ReadonlySet<string>, typedThen: Draft['counts']): Promise<void> {
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK).map((e) => (confirm.has(e.stock_item_id) ? { ...e, confirm_large: true as const } : e));
      const rest = entries.slice(i);
      const payload: RecordCountRequest = { business_day_id: dayIdNow, entries: chunk };
      let unanswered = false;
      const res = await send(
        'count',
        payload,
        (id) => api.count(payload, id),
        (id) => void sendCounts(rest, new Set([...confirm, id]), typedThen),
        (text, lost) => {
          unanswered = lost;
          setMsg({ text, error: true, at: 'count' });
        },
      );
      if (res === null) return unanswered ? undefined : void read(); // S1a-9: `send` has read it once
      const sent = new Set(chunk.map((e) => e.stock_item_id));
      for (const e of chunk) if (e.qty !== null) rememberUnit(shell.device.id, e.stock_item_id, e.qty.unit_name);
      // S1a-7: a number changed while its save ran stays typed
      const same = (a: CountDraft, b: CountDraft | undefined) => b !== undefined && a.text === b.text && a.unit === b.unit && a.estimated === b.estimated;
      setDraft((d) => ({ ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([id, c]) => !(sent.has(id) && same(c, typedThen[id])))) }));
    }
    setMsg({ text: t('inventory.saved'), error: false, at: 'count' });
    void read();
  }

  const notSaved = (x: typeof msg) => (x !== null && x.at === 'count' && !x.error ? null : x);
  const setCount = (id: string, unit: string, patch: Partial<CountDraft>, was = false) => {
    if (badRow === id) {
      setBadRow(null);
      setMsg(null);
    } else setMsg(notSaved); // S1a-8 (QA P1-31): "Saved" speaks of what is on the screen
    setDraft((d) => ({ ...d, counts: { ...d.counts, [id]: { ...(d.counts[id] ?? { text: '', unit, estimated: was }), ...patch } } }));
  };
  const everyItem = [...v.a_items, ...v.cooked_items];
  const typed = everyItem.filter((x) => (draft.counts[x.stock_item_id]?.text ?? '').trim() !== '').length;
  const counted = everyItem.filter(isCounted).length;

  /** S1a-7: one item of the count; `units` null = a prepared item, in its own unit only (S10) */
  const countRow = (x: AItem | CookedItem, units: readonly string[] | null, figs: ReactNode) => {
    const id = x.stock_item_id;
    // a day that takes no counts shows the hub's, never what was typed before its sheet (QA P1-36)
    const c = canCount ? draft.counts[id] : undefined;
    const text = c?.text ?? '';
    const unit = c?.unit ?? defaultUnit(id);
    const isTyped = text.trim() !== '';
    const saved = isCounted(x) ? x.count : null;
    const qty = saved === null ? '' : qtyText(saved.qty_stock_units!, x.stock_unit);
    const open = figsOf.has(id);
    const wasEstimated = saved?.is_estimated === true;
    const shown = c === undefined ? wasEstimated : c.estimated;
    // S1a-7 (QA P1-20): the tick belongs to a count; changed alone it is not saved, and the old number is no new count
    const retype = saved !== null && !isTyped && shown !== wasEstimated;
    return (
      <li key={id} className={`inv-cr${canCount ? '' : ' is-read'}`} data-item={id}>
        <button
          type="button"
          className="inv__name"
          aria-expanded={open}
          onClick={() =>
            setFigsOf((s) => {
              const next = new Set(s);
              if (!next.delete(id)) next.add(id);
              return next;
            })
          }
        >
          <span dir="auto">{x.name}</span>
          <Ico name="down" />
        </button>
        <div className="inv-cr__by">
          <span className={`inv__counted${(saved === null && !isTyped) || retype ? ' is-open' : ''}`}>
            {isTyped ? (
              t('inventory.count.typed')
            ) : retype ? (
              t('inventory.count.retype')
            ) : saved === null ? (
              t('inventory.not_counted')
            ) : (
              <>
                {/* the empty field shows the saved number as its hint; read out here */}
                <span className={canCount ? 'inv-vh' : undefined}>
                  {qty}
                  {saved.is_estimated && ` · ${t('inventory.estimated')}`}
                  {saved.counted_by_name !== null && ' · '}
                </span>
                {saved.counted_by_name !== null && fillLine(t('inventory.counted_by'), { name: saved.counted_by_name, time: timeText(saved.counted_at, offset) })}
              </>
            )}
          </span>
          {x.moves_after_count && <span className="st c-warn inv__after">{t('inventory.after_count')}</span>}
        </div>
        {canCount && (
          <>
            <input
              className={`inp inv-cr__q${saved === null && !isTyped ? ' is-open' : ''}${badRow === id ? ' is-bad' : ''}`}
              name={`count.${id}`}
              inputMode="decimal"
              autoComplete="off"
              aria-label={`${t('inventory.count')}: ${x.name}`}
              aria-invalid={badRow === id || undefined}
              placeholder={qty}
              value={text}
              onChange={(e) => setCount(id, unit, { text: e.target.value, ...(e.target.value === '' && saved !== null && { estimated: wasEstimated }) })}
            />
            {units !== null ? (
              <select className="inp inv-cr__u" name={`count-unit.${id}`} aria-label={`${t('inventory.f.unit')}: ${x.name}`} value={unit} onChange={(e) => setCount(id, unit, { unit: e.target.value }, wasEstimated)}>
                {units.map((u) => (
                  <option key={u} value={u}>
                    {unitLabel(u)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inp inv-cr__u">{unitLabel(x.stock_unit)}</span>
            )}
            <button type="button" className="inp inv__zero" onClick={() => setCount(id, unit, { text: '0' })}>
              {t('inventory.count.zero')}
            </button>
            <Toggle checked={shown} label={t('inventory.estimated')} onChange={(estimated) => setCount(id, unit, { estimated })} />
          </>
        )}
        <div className="inv__figs" hidden={!open}>
          {figs}
        </div>
      </li>
    );
  };
  const figure = (cls: string, label: string, value: string) => (
    <span className={`inv__fig ${cls}`}>
      <small>{label}</small>
      <b>{value}</b>
    </span>
  );

  const openMove = (kind: MoveForm['kind']) => {
    setFormMsg(null);
    setMsg(null);
    setDraft((d) => ({ ...d, form: (d.kept[kind] as MoveForm | undefined) ?? newMove(kind) }));
  };
  const openUndo = (e: InventoryDayResponse['my_entries'][number]) => {
    setFormMsg(null);
    setDraft((d) => ({ ...d, undo: (d.kept[`undo:${e.event_id}`] as UndoForm | undefined) ?? { kind: 'undo', event_id: e.event_id, entry_type: e.type, summary: e.summary, note: '', correct: null } }));
  };

  const names = everyItem.map((x) => x.name);
  const day = shortDate(v.business_date);
  // S1a-3: the newest first; the hub sends them in the order they were recorded
  const entries = [...v.my_entries].reverse();
  const entriesCard = (
    <section className="inv-card inv__mine">
      <h2>{v.day_state === 'open' ? t('inventory.my_entries') : fill(t('inventory.entries.day'), { date: day })}</h2>
      {entries.length === 0 && <p className="inv-hint">{t('inventory.entries.none')}</p>}
      <ul className="inv__entries">
        {(allEntries ? entries : entries.slice(0, ENTRIES_FIRST)).map((e) => {
          const p = entryParts(e.summary, names);
          return (
            <li key={e.event_id} className="inv__entry">
              <span className="inv__etext">
                <b className="inv__summary">
                  <Summary text={p.text} names={names} />
                </b>
                <small>
                  {t(ENTRY_LABEL[e.type] ?? 'inventory.count')} · <span className="inv__who">{p.who ?? shell.me?.name}</span>
                </small>
              </span>
              {e.reversible && (
                <button type="button" className="inv-sbtn inv__undo" disabled={busy} onClick={() => openUndo(e)}>
                  {t('inventory.undo.confirm')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {entries.length > ENTRIES_FIRST && (
        <button type="button" className="inv-link inv__all" aria-expanded={allEntries} onClick={() => setAllEntries((x) => !x)}>
          {allEntries ? t('inventory.entries.fewer') : fill(t('inventory.entries.all'), { n: String(entries.length) })}
        </button>
      )}
    </section>
  );
  const topMsg = msg !== null && msg.at === 'top' && <StateLine className="inv__top" tone={msg.error ? 'danger' : 'ok'} text={msg.text} />;

  const form = draft.form;
  const undo = draft.undo;
  const shown = formMsgNow !== null && (formMsgNow.at === null || valueAt(undo ?? form, formMsgNow.at) === formMsgNow.was) ? formMsgNow : null;
  const formMsg = shown?.text ?? lostLine(undo ?? form);
  const badBox = shown?.at ?? null;
  const formLost = form !== null && lostOf(form.kind);
  const action = (kind: MoveForm['kind']) => (
    <button key={kind} type="button" className={`inv-act${kind === 'receive' ? ' is-main' : ''}`} onClick={() => openMove(kind)}>
      {t(`inventory.action.${kind}`)}
    </button>
  );
  // a key each: React would else keep one Page for both, scrolled where the form was (QA P1-19)
  const main = (
    <Page
      key="inventory"
      title={t('inventory.title')}
      busy={busy}
      {...((away || dayOpen) && v.day_state === 'closed' ? { onBack: home, backLabel: t('inventory.back_today') } : {})}
      right={
        <>
          <span className={`inv-pill inv__progress${counted === everyItem.length ? ' is-all' : ''}`}>{fill(t('inventory.counted_of'), { n: String(counted), m: String(everyItem.length) })}</span>
          {stockLink}
        </>
      }
    >
      <div className="inv-pg">
        {topMsg !== false && <div className="inv-full">{topMsg}</div>}
        {!canSendNow && (
          <div className="inv-full">
            <HubAway />
          </div>
        )}
        {v.dropped > 0 && <StateLine tone="warn" text={t('inventory.dropped')} className="inv__dropped inv-full" />}
        {(canReceive || canWaste) && (
          <div className="inv-acts inv-full">
            {canReceive && action('receive')}
            {canReceive && action('transfer')}
            {canWaste && action('waste')}
          </div>
        )}

        <section className="inv-card inv__count">
          <h2 className="inv__day">{fill(t(v.day_state === 'open' ? 'inventory.count.night' : 'inventory.count.night_closed'), { date: day })}</h2>
          {v.sheet !== null && <p className="inv-hint inv__sheeted">{t('inventory.sheet_closed')}</p>}
          {canCount && v.day_state === 'closed' && <p className="inv-hint inv-hint--b">{t('inventory.count.help_last_night')}</p>}
          {mayCount && lastNight !== null && (
            <button type="button" className="inv-sbtn inv__lastnight" disabled={busy} onClick={() => void openDay(lastNight.business_day_id)}>
              {fill(t('inventory.count.last_night_day'), { date: shortDate(lastNight.business_date) })}
            </button>
          )}
          <h3>{t('inventory.a_items')}</h3>
          <ul className="inv-crs">
            {v.a_items.map((a) =>
              countRow(
                a,
                a.units.map((u) => u.unit_name),
                <>
                  {figure('inv__received', t('inventory.received'), a.received_pieces > 0 ? `${qtyText(a.received, a.stock_unit)} · ${fill(t('inventory.pieces'), { n: a.received_pieces.toLocaleString('en-US') })}` : qtyText(a.received, a.stock_unit))}
                  {figure('inv__transfer', t('inventory.transfer_in'), qtyText(a.transfer_in, a.stock_unit))}
                  {figure('inv__waste', t('inventory.waste'), qtyText(a.user_waste_raw, a.stock_unit))}
                  <span className="inv__fig inv__cost">
                    <small>{costLabel(a.todays_cost)}</small>
                    <b dir="ltr">{costValue(a.todays_cost)}</b>
                  </span>
                </>,
              ),
            )}
          </ul>
          {(v.cooked_items.length > 0 || v.ignored_ticked.length > 0) && <h3>{t('inventory.cooked_items')}</h3>}
          <ul className="inv-crs">{v.cooked_items.map((c) => countRow(c, null, figure('inv__waste', t('inventory.waste'), qtyText(c.user_waste, c.stock_unit))))}</ul>
          {v.ignored_ticked.map((x) => (
            <p key={x.stock_item_id} className="inv-hint">
              {fillLine(t(`inventory.ignored.${x.reason}`), { name: x.name })}
            </p>
          ))}
          {/* S1a-8 (QA P1-36): the refusal stays where Save was, also when the day read after it takes no counts */}
          {!canCount && msg !== null && msg.at === 'count' && msg.error && (
            <div className="inv__savebar">
              <StateLine tone="danger" text={msg.text} />
            </div>
          )}
          {canCount && (
            <div className="inv__savebar" onMouseDown={keepFocus}>
              {msg !== null && msg.at === 'count' && <StateLine tone={msg.error ? 'danger' : 'ok'} text={msg.text} />}
              {!canSendNow && !lostOf('count') && typed > 0 && <HubAway />}
              <SendButton
                className="inv__save"
                label={typed === 0 ? t('inventory.count.save') : fill(t('inventory.count.save_n'), { n: String(typed) })}
                busy={busy}
                running={busyAt === 'count'}
                lost={lostOf('count')}
                disabled={typed === 0}
                onClick={() => void saveCounts()}
              />
            </div>
          )}
        </section>

        <div className="inv-col">
          {entriesCard}
          {canCount && (
            <section className="inv-card inv__help">
              <h2>{t('inventory.count.help_title')}</h2>
              <ol>
                <li>{t('inventory.count.help_total')}</li>
                <li>{t('inventory.count.help_zero')}</li>
                <li>{t(v.day_state === 'closed' ? 'inventory.count.help_morning' : 'inventory.count.help_guess')}</li>
                <li>{t('inventory.count.help_keep')}</li>
              </ol>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
  const formPage = form !== null && (
    <Page key={form.kind} title={t(`inventory.action.${form.kind}` as MessageKey)} onBack={() => leaveForm(true)} busy={busy} right={v.day_state === 'open' ? <span>{fill(t('inventory.day_open'), { date: day })}</span> : undefined}>
      <div className="inv-pg">
        <section className="inv-card inv-form">
          <Fields busy={busy}>
            <MoveFields form={form} bad={undo === null ? badBox : null} view={v} notPacket={notPacket} defaultUnit={defaultUnit} onChange={(f) => setDraft((d) => ({ ...d, form: f }))} />
          </Fields>
          <div className="inv-ft" onMouseDown={keepFocus}>
            {formMsg !== null && undo === null && <StateLine tone="danger" text={formMsg} />}
            {!canSendNow && !formLost && <HubAway />}
            <div className="inv-ft__b">
              {form.kind !== 'waste' && form.lines.length < CHUNK && (
                <button
                  type="button"
                  className="btn inv-ft__add"
                  disabled={busy}
                  onClick={(e) => {
                    const search = [...e.currentTarget.closest('.inv-form')!.querySelectorAll<HTMLInputElement>('[name^="search."]')].pop();
                    search?.scrollIntoView?.({ block: 'center' });
                    search?.focus();
                  }}
                >
                  + {t('inventory.f.add_line')}
                </button>
              )}
              <button type="button" className="btn inv-ft__c" disabled={busy} onClick={() => leaveForm(false)}>
                {t('common.cancel')}
              </button>
              <SendButton className="inv-ft__s" label={t('inventory.save')} busy={busy} running={busyAt === 'form'} lost={formLost} onClick={() => void submitMove(form, new Set())} />
            </div>
          </div>
        </section>
        <div className="inv-col">
          {topMsg}
          {entriesCard}
          {form.kind === 'receive' && <p className="inv-info">{t('inventory.receive.price_hint')}</p>}
          {form.kind === 'waste' && <Info text={t('inventory.waste.cooked_hint')} />}
        </div>
      </div>
    </Page>
  );

  return (
    <>
      {/* S1a-3, S1a-7 (QA P1-02): the one box that scrolls */}
      <div className="inv-scroll" ref={scroller} onFocus={clearOfBar} onInput={clearOfBar}>
        {formPage !== false ? formPage : closePage === null && main}
        <CloseSection
          view={v}
          inventory={api}
          page={form !== null ? 'hidden' : closePage}
          onPage={(p) => (setClosePage(p), setMsg(notSaved))}
          onHome={home}
          onChanged={() => void read()}
          onOpenDay={openDay}
          onCount={canCount ? (id) => (setClosePage(null), setFocusItem(id)) : null}
          busy={busyAt !== null}
          onBusy={setCloseBusy}
        />
      </div>
      {undo !== null && (
        <FormDialog
          title={t('inventory.action.undo')}
          onClose={() => leaveUndo(true)}
          onCancel={() => leaveUndo(false)}
          error={formMsg}
          cancel={t('common.cancel')}
          busy={busy}
          lost={lostOf('reverse')}
          submit={<SendButton label={t('inventory.undo.confirm')} busy={busy} running={busyAt === 'form'} lost={lostOf('reverse')} onClick={() => void submitUndo(undo, new Set())} />}
        >
          <p className="inv__summary">
            <Summary text={entryParts(undo.summary, names).text} names={names} />
          </p>
          <Field label={t('inventory.undo.note')}>
            <input className="inp" name="undo-note" aria-invalid={badBox === 'undo-note' || undefined} maxLength={200} value={undo.note} onChange={(e) => setDraft((d) => ({ ...d, undo: { ...undo, note: e.target.value } }))} />
          </Field>
          {undo.correct !== null ? (
            <>
              <MoveFields form={undo.correct} bad={badBox} view={v} notPacket={notPacket} defaultUnit={defaultUnit} onChange={(correct) => setDraft((d) => ({ ...d, undo: { ...undo, correct } }))} />
              {undo.correct.kind === 'waste' && <Info text={t('inventory.waste.cooked_hint')} />}
            </>
          ) : (
            MOVE_OF_ENTRY[undo.entry_type] !== undefined && (
              <button type="button" className="btn" onClick={() => setDraft((d) => ({ ...d, undo: { ...undo, correct: newMove(MOVE_OF_ENTRY[undo.entry_type]!) } }))}>
                {t('inventory.undo.correct')}
              </button>
            )
          )}
        </FormDialog>
      )}
      {large !== null && (
        <LargeDialog
          name={everyItem.find((x) => x.stock_item_id === large.stock_item_id)?.name ?? large.stock_item_id}
          qty={qtyText(large.qty_stock_units, unitOf(large.stock_item_id))}
          max={qtyText(large.max_seen, unitOf(large.stock_item_id))}
          onCancel={() => setLarge(null)}
          onConfirm={() => {
            const go = large.retry;
            setLarge(null);
            go();
          }}
        />
      )}
    </>
  );
}
