import type { BranchConfig, CloseDailySheetPayload, CloseDailySheetResult, InventoryDayResponse, InventoryReplacement, ReceiveGoodsRequest, ReceiveTransferRequest, RecordCountRequest, RecordWasteRequest, ReverseInventoryEntryRequest } from '@pos/events';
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
import { bare, draftKey, EMPTY_DRAFT, keptKey, lastUnit, loadDraft, rememberUnit, saveDraft, type CountDraft, type Draft, type FormDay, type Line, type MoveForm, type OpenForm, type UndoForm } from './draft';
import { adviceFor, countsNotSaved, endEntry, entryDay, ENTRY_CHANGED, ENTRY_SAVED, isLastNight, isMove, isStuck, loadEntry, loadRefused, OLD_MS, outcomeOf, saveEntry, saveRefused, type Entry, type Outcome, type Refused } from './entry';
import { adviceText, Bold, ENTRY_LABEL, lineText, NewDayLine, RefusedCard, WaitingCard } from './EntryCard';
import { EntryFirst, EntrySlot, Field, Fields, FormDialog, HubAway, Info, ItemPicker, LargeDialog, Page, Priced, ReasonChips, SendButton, StateLine, Summary, Toggle, keepFocus, useCanSend, useClearOfBar, type PickItem } from './parts';
import { costLabel, costValue, entryParts, errorText, fillLine, firstUnit, isolated, lastPrice, MAX_PRICE, parseQty, qtyText, readQty, unitLabel } from './qty';
import { closeApi } from './close/api';
import { useHashRoute } from '../../app/router';
import { CloseSection, type CloseAnswer, type ClosePage } from './close/CloseSection';
import { useDayRead } from './use-day-read';
import { DRAFT_CHANGED, useStoredDraft } from './use-stored-draft';

// 08 v1.4 Part D §8.1 (device screen "Inventory", 05a screen key `inventory`, D-1; works in the 05b staff tablet), S9,
// S10, S11, S14, S18, S19, §6.1–§6.6 with the v1.0.1 patch: Dp-4 / §6.3 (only the Close screen sends `business_day_id`
// on a cooked waste and pairs it with a recount; here a waste is one RecordWaste on the open day), Dp-6 / Dp-21 (count
// help texts), Dp-12 (a count always sends `business_day_id`). §6 command_id idempotency. Owner
// rulings G-6 / G-7 / G-10: every number and cost is the hub's (§6.6), never summed or converted here; the screen
// refuses nothing the hub allows — actions are only hidden per permission (S15), and the hub answers the rest.
// ⚠️ 08 v1.4.4 §8.3 (08e S-1a): the design, in the Pulse staff kit (S1a-1 – S1a-14); requests and rules unchanged.
// ⚠️ 08 v1.4.5 §8.4 (08e S-1b): every send is one stored entry (./entry.ts) with its own command_id; without an answer a
// card on top of every page settles it ("Try again" is the same command; a count is only checked), and a move names the
// open day it was typed for.
// ⚠️ 08 v1.4.6 §8.5 E3-15, E3-16 (08e S-2, S-3): prepared items that are only counted, and every item received.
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
  if (kind === 'receive') return { kind, day: null, supplier: '', lines: [EMPTY_LINE] };
  if (kind === 'transfer') return { kind, day: null, from: '', lines: [EMPTY_LINE] };
  return { kind, day: null, stage: 'raw', line: EMPTY_LINE, reason: null, note: '' };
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
    const of = [...view.a_items, ...view.cooked_items, ...view.other_items].find((x) => x.stock_item_id === l.stock_item_id);
    const name = of?.name ?? '';
    // S1a-8: a bad number marks its own box and names the item
    const bad = (box: 'qty' | 'price' | 'pieces', key: MessageKey) => ({ ok: false, error: fillLine(t(key), { name }), at: `${box}.${i}` }) as const;
    if (l.stock_item_id === '' && (l.search ?? '').trim() !== '') return { ok: false, error: t('inventory.f.unpicked'), at: `search.${i}` };
    if (l.stock_item_id === '' || l.unit === '') return { ok: false, error: t('inventory.err.validation'), at: `search.${i}` };
    const read = readQty(l.qty, of, l.unit);
    if (!read.ok) return bad('qty', read.why);
    const line: ReceiveGoodsRequest['lines'][number] = { stock_item_id: l.stock_item_id, unit_name: l.unit, ...read.q };
    if (withReceiveFields) {
      const item = [...view.a_items, ...view.other_items].find((a) => a.stock_item_id === l.stock_item_id);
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
        if (price.value > MAX_PRICE) return bad('price', 'inventory.f.too_large');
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

const isEmptyMove = (f: MoveForm): boolean => (f.kind === 'waste' ? isBlank(f.line) && f.reason === null && f.note === '' : f.lines.every(isBlank) && (f.kind === 'receive' ? f.supplier : f.from) === '');
const without = (kept: Draft['kept'], k: string): Draft['kept'] => Object.fromEntries(Object.entries(kept).filter(([x]) => x !== k));
/** nothing stands open over the count; what was typed is kept (S1a-4) */
function putAway(d: Draft): Draft {
  const kept = d.form === null ? d.kept : stash(d.kept, d.form);
  return d.form === null && d.undo === null ? d : { ...d, form: null, undo: null, kept: d.undo === null ? kept : stash(kept, d.undo) };
}
/** S1a-4: Back keeps the form. A refused one can come back beside another kept one of its kind: neither is dropped */
function stash(kept: Draft['kept'], f: OpenForm): Draft['kept'] {
  const k = keptKey(f);
  if (f.kind !== 'undo' && isEmptyMove(f)) return kept;
  const before = kept[k];
  return { ...kept, ...(before !== undefined && f.kind !== 'undo' && { [`${k}+`]: before }), [k]: f };
}
/** S1a-4: what Back kept for this action opens again; nothing kept → a new form, which takes the open day (S1b-9) */
function takeMove(d: Draft, kind: MoveForm['kind']): Draft {
  const at = [kind, `${kind}+`].find((k) => d.kept[k] !== undefined && !isEmptyMove(d.kept[k] as MoveForm));
  return at === undefined ? { ...d, form: newMove(kind) } : { ...d, form: d.kept[at] as MoveForm, kept: without(d.kept, at) };
}

type FormItem = PickItem & { units: readonly string[]; track_piece_count: boolean; /** E3-16: "Last delivery: Rs 150/kg, 20 Dec" */ last?: { text: string; price: string } | undefined };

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
          {item.last !== undefined && <p className="inv-rr__last"><Priced {...item.last} /></p>}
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
  const ofRaw = (x: InventoryDayResponse['a_items'][number] | InventoryDayResponse['other_items'][number]) => ({ stock_item_id: x.stock_item_id, name: x.name, code: x.code, units: x.units.map((u) => u.unit_name), track_piece_count: x.track_piece_count });
  // E3-16: the items counted daily first, then every other ingredient and packet
  const rawItems: FormItem[] = [
    ...view.a_items.map(ofRaw),
    ...view.other_items.map((x): FormItem => {
      const price = x.last_delivery === null ? null : lastPrice(x.last_delivery.display_per);
      return { ...ofRaw(x), other: { price }, ...(price !== null && { last: { text: fill(t('inventory.f.last_delivery'), { date: shortDate(x.last_delivery!.business_date) }), price } }) };
    }),
  ];
  if (form.kind === 'waste') {
    const items: FormItem[] = form.stage === 'cooked' ? view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, code: null, units: [c.stock_unit], track_piece_count: false })) : rawItems;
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
  const lineItems = receive ? rawItems : rawItems.filter((a) => !notPacket.has(a.stock_item_id));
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

/** S1b-9: the open day as last read. `closable` = the closed day that can still be counted (the hub's) */
type OpenDay = { k: 'unread' | 'lost' } | { k: 'none'; closable: string | null; last: string | null } | ({ k: 'day'; closable: string | null } & FormDay);

/** the items a payload confirmed as a large quantity (S19) */
function confirmedIn(payload: unknown): Set<string> {
  const p = payload as { lines?: { stock_item_id: string; confirm_large?: true }[]; stock_item_id?: string; confirm_large?: true; replacement?: unknown };
  if (p.replacement !== undefined) return confirmedIn(p.replacement);
  return new Set([...(p.lines ?? []), p].filter((x) => x.confirm_large === true).map((x) => x.stock_item_id!));
}

type Asked = { id: string | null; page: 'count' | 'close' };
/** `#/inventory?day=…&page=count|close` */
function askedOf(route: string): Asked | null {
  const q = new URLSearchParams(route.split('?')[1] ?? '');
  const page = q.get('page');
  return page === 'count' || page === 'close' ? { id: q.get('day'), page } : null;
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
  // ⚠️ 08 v1.4.7 E4-8a: the day and page a reminder's button asked for, kept until the hub answers for that day
  const route = useHashRoute();
  const [asked, setAsked] = useState<Asked | null>(() => askedOf(route));
  const askedNow = useRef(asked);
  askedNow.current = asked;
  const dayId = useRef<string | null>(asked?.id ?? null);
  const alive = useRef(true);
  const readNo = useRef(0);
  const [open, setOpen] = useState<OpenDay>({ k: 'unread' });
  /** what a day read says of the open day: an open one is it; the hub's default day closed, or none → none is open */
  const learn = useCallback((id: string | null, r: HubResult<InventoryDayResponse>) => {
    if (r.ok && r.data.day_state === 'open') setOpen({ k: 'day', id: r.data.business_day_id, date: r.data.business_date, closable: r.data.closable_day?.business_day_id ?? null });
    else if (id === null && r.ok) setOpen({ k: 'none', closable: r.data.business_day_id, last: r.data.business_date });
    else if (id === null && !r.ok && r.error.kind === 'api' && r.error.status >= 400 && r.error.status < 500) setOpen({ k: 'none', closable: null, last: null });
    else if (id === null) setOpen((o) => (o.k === 'unread' ? { k: 'lost' } : o));
  }, []);
  /** reads the shown day, or the day `id` (null = the hub's default); false = not read (`keep`: the shown day stays) */
  const read = useCallback(
    async (id: string | null = dayId.current, keep = false): Promise<boolean> => {
      const mine = (readNo.current += 1);
      const r = await api.day(id);
      // a later read answers for this one
      if (!alive.current || mine !== readNo.current) return r.ok;
      learn(id, r);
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
    [api, learn],
  );
  const openNo = useRef(0);
  /** S1b-9: the open day read on its own; the shown page never moves by it */
  const readOpen = useCallback(async () => {
    const mine = (openNo.current += 1);
    const r = await api.day(null);
    if (alive.current && mine === openNo.current) learn(null, r);
  }, [api, learn]);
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
  useEffect(() => (noDay ? live?.subscribe((m) => m.kind === 'event' && m.event.event_type === 'BusinessDayOpened' && void read(askedNow.current === null ? null : undefined)) : undefined), [live, read, noDay]);

  // S1a-9 (QA P3-03): the open day on the page closes, here or on another device → it is read once, by its id
  const openShown = load.status === 'ready' && load.view.day_state === 'open';
  useEffect(() => (openShown ? live?.subscribe((m) => m.kind === 'event' && m.event.event_type === 'BusinessDayClosed' && void read(dayId.current, true)) : undefined), [live, read, openShown]);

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

  // ------------------------------------------------------------------------------- 08 v1.4.5 §8.4: the stored entry
  const branchId = shell.meta.branchId;
  const readRef = useRef(read);
  readRef.current = read;
  /** the page of a send is gone, or another person has it: its answer is not this page's to act on */
  const who = useRef(staffId);
  who.current = staffId;
  const [entry, setEntry] = useState<Entry | null>(() => loadEntry(branchId));
  const [notice, setNotice] = useState<Refused | null>(() => loadRefused(branchId));
  useEffect(() => {
    const again = () => {
      setEntry(loadEntry(branchId));
      setNotice(loadRefused(branchId));
    };
    again();
    window.addEventListener(ENTRY_CHANGED, again);
    window.addEventListener('storage', again);
    // S1b-7: the first answer came after its own page had gone: this one says it
    const saved = (x: Event) => {
      setEntryMsg({ text: fill(t('inventory.entry.saved'), { line: (x as CustomEvent<string>).detail }), tone: 'ok' });
      void readRef.current();
    };
    window.addEventListener(ENTRY_SAVED, saved);
    return () => {
      window.removeEventListener(ENTRY_SAVED, saved);
      window.removeEventListener(ENTRY_CHANGED, again);
      window.removeEventListener('storage', again);
    };
  }, [branchId]);
  /** S1b-6: the tap locks the form, before any render */
  const sending = useRef(false);
  /** the form of a first send: out of its slot, on the screen until the answer */
  const [sendingForm, setSendingForm] = useState<OpenForm | null>(null);
  /** the entry's own first send runs here: no card yet */
  const [firstId, setFirstId] = useState<string | null>(null);
  const waiting = entry !== null && entry.command_id !== firstId ? entry : null;
  /** what the card's last try said; the result of an entry the card settled */
  const [entryNote, setEntryNote] = useState<{ of: string; text: string | null } | null>(null);
  const [entryMsg, setEntryMsg] = useState<{ text: string; tone: 'ok' | 'danger' } | null>(null);
  const [nudge, setNudge] = useState(false);
  const [closeAnswer, setCloseAnswer] = useState<CloseAnswer | null>(null);
  const [entryTick, setEntryTick] = useState(0);
  const [noticeTick, setNoticeTick] = useState(0);
  // S1a-8: which button is sending ("Saving…"); every send button is off meanwhile
  const [busyAt, setBusyAt] = useState<'form' | 'count' | 'close' | 'entry' | null>(null);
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
  // S1b-8: the card, and what it settled, come into view; also when the waiting kind's own button is tapped
  const waitingId = waiting?.command_id ?? null;
  const noticeId = notice?.command_id ?? null;
  useEffect(() => {
    if (waitingId !== null || noticeId !== null || entryMsg !== null) document.querySelector('.inv .inv-slot')?.scrollIntoView?.({ block: 'center' });
  }, [waitingId, noticeId, entryMsg, nudge]);
  useEffect(() => {
    setNudge(false);
  }, [waitingId]);

  // S1b-9: the open day, read when a form opens and again while a form or a card needs it
  const formOpen = draft.form !== null;
  useEffect(() => {
    if (!formOpen) return;
    setOpen({ k: 'unread' });
    void readOpen();
  }, [formOpen, readOpen]);
  const needOpen = formOpen || waitingId !== null || noticeId !== null;
  useEffect(() => {
    if (!needOpen) return;
    const again = () => {
      void readOpen();
      setEntryTick((x) => x + 1);
      setNoticeTick((x) => x + 1);
    };
    window.addEventListener('focus', again);
    const off = live?.subscribe((m) => {
      if (m.kind !== 'reconnect' && !(m.kind === 'event' && m.event.event_type === 'BusinessDayOpened')) return;
      again();
    });
    return () => {
      window.removeEventListener('focus', again);
      off?.();
    };
  }, [needOpen, live, readOpen]);
  // Dp-21 (QA P2-06): a closed day's count left open while days go by: is it still last night's?
  const closedShown = view !== null && view.day_state === 'closed';
  useEffect(() => {
    if (!closedShown || needOpen) return;
    const again = () => void readOpen();
    window.addEventListener('focus', again);
    const off = live?.subscribe((m) => {
      if (m.kind === 'reconnect' || (m.kind === 'event' && m.event.event_type === 'BusinessDayClosed')) again(); // a day that opens changes no "last night"
    });
    return () => {
      window.removeEventListener('focus', again);
      off?.();
    };
  }, [closedShown, needOpen, live, readOpen]);
  const readsOk = shell.readsOk !== false;
  const openLost = formOpen && open.k === 'lost';
  const wasOk = useRef(readsOk);
  useEffect(() => {
    if (readsOk && !wasOk.current && openLost) void readOpen();
    wasOk.current = readsOk;
  }, [readsOk, openLost, readOpen]);
  // a form with no day takes the first day that opens
  const openId = open.k === 'day' ? open.id : null;
  const openDate = open.k === 'day' ? open.date : null;
  const dayless = draft.form !== null && draft.form.day === null;
  useEffect(() => {
    if (dayless && openId !== null && openDate !== null) setDraft((d) => (d.form === null || d.form.day !== null ? d : { ...d, form: { ...d.form, day: { id: openId, date: openDate } } }));
    // `setDraft` is new on every render and writes the same slot
  }, [dayless, openId, openDate]);
  // S1b-12: a v1.4.4 draft's own kept command ids are of no use any more
  useEffect(() => {
    if (key === null) return;
    try {
      window.localStorage.removeItem(`${key}.pending`);
    } catch {
      /* a private window */
    }
  }, [key]);

  /** a day read beside the shown one: the same day → the page shows it too (S1a-9, one read) */
  const seen = (x: InventoryDayResponse) => {
    learn(x.business_day_id, { ok: true, data: x });
    if (x.business_day_id === dayId.current) setLoad({ status: 'ready', view: x });
  };
  const waitingDay = useDayRead(api, waiting === null ? null : entryDay(waiting).id, entryTick, seen, null); // its list is "checked" by its own read only
  const noticeDay = useDayRead(api, notice === null ? null : notice.day.id, noticeTick, seen, view);
  const formDay: FormDay | null = draft.form === null ? null : draft.form.day === undefined ? (view === null ? null : { id: view.business_day_id, date: view.business_date }) : draft.form.day;
  const formOver = formDay !== null && openId !== null && openId !== formDay.id;
  const formOverDay = useDayRead(api, formOver ? formDay.id : null, noticeTick, seen, view);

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
    // S1b-9, S1b-10: a move form left open on that day cannot be sent any more and must not cover its count
    if (id !== dayId.current) patchDraft(draftKey(branchId, id, staffId), putAway);
    if (!(await read(id, true))) {
      setMsg({ text: t('inventory.hub_down'), error: true, at: 'top' });
      return false;
    }
    setAway(true);
    return true;
  };
  // E4-8a: a button tapped while this screen is open
  useEffect(() => {
    const a = askedOf(route);
    if (a === null || a === askedNow.current || (a.id === askedNow.current?.id && a.page === askedNow.current?.page)) return;
    setAsked(a);
    dayId.current = a.id;
    setLoad({ status: 'loading' });
    void read();
  }, [route, read]);
  // E4-8a: the hub answered: that day and page, or its default day when it refuses the id or the day has a sheet by now
  useEffect(() => {
    if (asked === null || load.status === 'loading') return;
    const refused = load.status === 'error' && load.error.kind === 'api' && (load.error.status === 404 || load.error.status === 400);
    if (load.status === 'error' && !refused) return;
    setAsked(null);
    window.history.replaceState(null, '', '#/inventory');
    if (load.status === 'error' || load.view.sheet !== null) {
      if (asked.id === null) return;
      dayId.current = null; // the default from here on, also when this read is lost
      void read(null);
      return;
    }
    // a form left open must not cover the count; what was typed is kept (S1a-4)
    setDraft(putAway);
    setClosePage(asked.page === 'close' && perm.allowed('close-daily-sheet') && load.view.day_state === 'closed' ? 'close' : null);
  }, [asked, load]);
  /** S1a-3: back to the hub's default day (today); the shown day stays only when the read got no answer */
  const home = () => {
    setClosePage(null);
    setAway(false);
    setMsg(null);
    void read(null, true);
  };

  /** what is typed, wherever it is stored: the shown slot, or another day's or person's */
  const keyNow = useRef(key);
  keyNow.current = key;
  const patchDraft = (at: string, fn: (d: Draft) => Draft) => {
    if (at === keyNow.current) return setDraft(fn);
    saveDraft(at, fn(loadDraft(at)));
  };
  const openAgain = (f: OpenForm) => (d: Draft): Draft =>
    f.kind === 'undo' ? { ...d, undo: f, kept: d.undo === null ? d.kept : stash(d.kept, d.undo) } : { ...d, form: f, kept: d.form === null ? d.kept : stash(d.kept, d.form) };

  const callOf = (e: Entry): Promise<HubResult<unknown>> => {
    const [p, id] = [e.payload, e.command_id];
    if (e.cmd === 'receive') return api.receive(p as ReceiveGoodsRequest, id);
    if (e.cmd === 'transfer') return api.transfer(p as ReceiveTransferRequest, id);
    if (e.cmd === 'waste') return api.waste(p as RecordWasteRequest, id);
    if (e.cmd === 'reverse') return api.reverse(p as ReverseInventoryEntryRequest, id);
    if (e.cmd === 'count') return api.count(p as RecordCountRequest, id);
    return closeApi(shell.api).close(p as CloseDailySheetPayload, id);
  };
  const left = () => !alive.current || who.current !== staffId;
  type NewEntry = Pick<Entry, 'cmd' | 'payload' | 'items' | 'day'> & { open?: FormDay; form?: OpenForm; counts?: Entry['draft']['counts']; before?: Entry['draft']['before'] };
  /**
   * S1b-6: stored, then sent. null = nothing was sent (a send runs, or an entry of another page waits). An answer ends
   * the stored entry only when it is its own; "kept" leaves it, and the card shows.
   */
  async function sendNew(x: NewEntry): Promise<Outcome | null> {
    if (sending.current || left() || loadEntry(branchId) !== null) return null;
    sending.current = true;
    const e: Entry = {
      command_id: newUlid(),
      cmd: x.cmd,
      payload: x.payload,
      day: x.day,
      open: x.open ?? null,
      staff_id: staffId,
      name: shell.me?.name ?? '',
      at: shell.clock.nowMs(),
      items: x.items,
      draft: { key: draftKey(branchId, x.day.id, staffId), form: x.form ?? null, counts: x.counts ?? {}, before: x.before ?? {} },
      tries: 0,
    };
    setEntryMsg(null);
    setMsg(null); // S1a-8 (QA P2-11): it speaks of the send before
    setFirstId(e.command_id);
    saveEntry(branchId, e);
    if (x.form !== undefined) {
      const f = x.form;
      setSendingForm(f);
      patchDraft(e.draft.key, (d) => (f.kind === 'undo' ? { ...d, undo: null } : { ...d, form: null }));
    }
    setBusyAt(x.cmd === 'count' ? 'count' : x.cmd === 'close' ? 'close' : 'form');
    const o = outcomeOf(await callOf(e));
    const gone = left();
    // S1b-7: a refusal nobody is there to read keeps the entry: "Try again" on the card gets it again, and says why
    const mine = o.k === 'kept' || (gone && o.k === 'refused') || endEntry(branchId, e.command_id);
    done();
    setSendingForm(null);
    setFirstId(null);
    if (gone) {
      if (o.k === 'saved' && mine) {
        if (e.cmd === 'count') emptySent(e.draft.key, e.draft.counts);
        window.dispatchEvent(new CustomEvent(ENTRY_SAVED, { detail: lineText(e) }));
      }
      return null;
    }
    if (o.k === 'kept') {
      setEntryNote({ of: e.command_id, text: keptText(o) });
      return o;
    }
    // settled meanwhile on a screen opened again: that one has said it
    if (!mine) return null;
    if (o.k === 'refused') refusedEntry(e, o.error);
    return o;
  }
  const keptText = (o: Outcome): string | null => {
    if (o.k !== 'kept') return null;
    if (o.error.kind === 'signed_out' || (o.error.kind === 'api' && o.error.status === 401)) return t('inventory.entry.signed_out');
    return o.error.kind === 'api' && o.error.status === 403 ? t('inventory.entry.denied') : null;
  };

  /** S1b-7, S1b-10: the hub has not stored it; the form goes back, or its day is over */
  function refusedEntry(e: Entry, error: Extract<HubError, { kind: 'api' }>): void {
    const f = e.draft.form;
    const over = isMove(e.cmd) && (error.code === 'BUSINESS_DAY_NOT_OPEN' || (error.code === 'INVENTORY_DAY_NOT_ALLOWED' && error.details['reason'] === 'other_day_open'));
    if (over && isMove(e.cmd)) {
      const of = entryDay(e);
      if (f !== null) patchDraft(draftKey(branchId, of.id, e.staff_id), (d) => ({ ...d, kept: stash(d.kept, { ...f, day: of }) }));
      saveRefused(branchId, { command_id: e.command_id, cmd: e.cmd, day: of, closed: error.code === 'BUSINESS_DAY_NOT_OPEN', staff_id: e.staff_id, name: e.name, at: e.at, items: e.items });
      return void readOpen();
    }
    // S19 (QA P2-07): undone meanwhile on another device: the list still shows it
    if (error.code === 'INVENTORY_ENTRY_REVERSED') void read();
    const mine = e.staff_id === staffId && keyNow.current !== null;
    if (!mine || (f === null && e.cmd !== 'close')) {
      // where its person comes in: a move's own day, else the day it was typed on
      if (f !== null) patchDraft(isMove(e.cmd) ? draftKey(branchId, entryDay(e).id, e.staff_id) : e.draft.key, openAgain(f));
      if (e.cmd === 'count') return; // its own line is at the count
      const why = (error.code === 'INVENTORY_LARGE_QUANTITY' ? t('inventory.large.title') : errorText(error)).replace(/[.۔]$/, '');
      return setEntryMsg({ text: fill(t('inventory.entry.back_to'), { line: lineText(e), why, name: isolated(e.name) }), tone: 'danger' });
    }
    if (f === null) return;
    setClosePage(null);
    patchDraft(keyNow.current!, openAgain(f));
    if (error.code !== 'INVENTORY_LARGE_QUANTITY') return setFormMsg({ text: errorText(error), at: null, was: null });
    const id = String(error.details['stock_item_id']);
    askLarge(error, () => {
      const confirm = new Set([...confirmedIn(e.payload), id]);
      void (f.kind === 'undo' ? submit.current.undo(f, confirm) : submit.current.move(f, confirm));
    });
  }
  const askLarge = (error: Extract<HubError, { kind: 'api' }>, retry: () => void) =>
    setLarge({ stock_item_id: String(error.details['stock_item_id']), qty_stock_units: Number(error.details['qty_stock_units']), max_seen: Number(error.details['max_seen']), retry });
  /** the forms' own submits, which need the shown day */
  const submit = useRef<{ move: (f: MoveForm, c: Set<string>) => Promise<void>; undo: (f: UndoForm, c: Set<string>) => Promise<void> }>({ move: async () => {}, undo: async () => {} });

  const stuck = (e: Entry, error: HubError) => {
    if (isStuck(error) && loadEntry(branchId)?.command_id === e.command_id) saveEntry(branchId, { ...e, tries: e.tries + 1 });
    setEntryNote({ of: e.command_id, text: keptText({ k: 'kept', error }) });
    setEntryTick((x) => x + 1);
  };
  /** S1b-8: the stored payload under the stored id, by anyone signed in; S1b-11: a count is only looked up */
  async function tryAgain(e: Entry): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    setNudge(false);
    setEntryMsg(null);
    setBusyAt('entry');
    if (e.cmd === 'count') {
      const r = await api.day(e.day.id);
      done();
      if (left()) return;
      if (!r.ok && !(r.error.kind === 'api' && r.error.code === 'BUSINESS_DAY_NOT_FOUND')) return stuck(e, r.error);
      if (r.ok) seen(r.data);
      return countSettled(e, r.ok ? countsNotSaved(e, r.data) : e.items.map((x) => x.id), r.ok && r.data.sheet !== null);
    }
    const o = outcomeOf(await callOf(e));
    done();
    if (o.k === 'kept') return stuck(e, o.error);
    if (left() && o.k === 'refused') return; // the card is still there
    if (!endEntry(branchId, e.command_id)) return; // settled meanwhile by another tap
    if (left()) return void window.dispatchEvent(new CustomEvent(ENTRY_SAVED, { detail: lineText(e) }));
    // the close page and the sheet stand on their own day; that day not readable → the line alone says it
    if (e.cmd === 'close' && perm.allowed('close-daily-sheet') && (e.day.id === dayId.current || (await read(e.day.id, true)))) {
      return setCloseAnswer({ day: e.day.id, outcome: o as Outcome<CloseDailySheetResult> });
    }
    if (o.k === 'refused' && e.cmd === 'close') return setEntryMsg({ text: `${lineText(e)}: ${t('inventory.entry.not_saved')} · ${errorText(o.error)}`, tone: 'danger' });
    if (o.k === 'refused') return refusedEntry(e, o.error);
    setEntryMsg({ text: fill(t('inventory.entry.saved'), { line: lineText(e) }), tone: 'ok' });
    void read();
  }
  const done = () => {
    sending.current = false;
    setBusyAt(null);
  };
  /** S1b-11: an answer about a lost count empties what was sent, never what was typed after it */
  function countSettled(e: Entry, not: readonly string[], sheeted: boolean): void {
    if (!endEntry(branchId, e.command_id)) return;
    emptySent(e.draft.key, e.draft.counts);
    const names = e.items.filter((x) => not.includes(x.id)).map((x) => isolated(x.name)).join(', ');
    setEntryMsg(not.length === 0 ? { text: fill(t('inventory.entry.saved'), { line: lineText(e) }), tone: 'ok' } : { text: fill(t(sheeted ? 'inventory.entry.count_sheeted' : 'inventory.entry.count_again'), { names }), tone: 'danger' });
    setNoticeTick((x) => x + 1);
  }
  const emptySent = (at: string, sent: Draft['counts']) => {
    const same = (a: CountDraft, b: CountDraft | undefined) => b !== undefined && a.text === b.text && a.unit === b.unit && a.estimated === b.estimated;
    patchDraft(at, (d) => ({ ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([id, c]) => !same(c, sent[id]))) }));
  };
  // S1b-8a: the entry's own day is not known here (another hub's data): it is not saved
  const gone = waiting !== null && waitingDay.k === 'gone' && waiting.cmd !== 'count' ? waiting : null;
  useEffect(() => {
    if (gone === null || !endEntry(branchId, gone.command_id)) return;
    if (gone.cmd === 'close') return setEntryMsg({ text: `${lineText(gone)}: ${t('inventory.err.day_not_found')}`, tone: 'danger' });
    refusedEntry(gone, { kind: 'api', status: 404, code: 'BUSINESS_DAY_NOT_FOUND', details: {} });
    // once per entry
  }, [gone?.command_id, branchId]);

  const takesCounts = (x: InventoryDayResponse): boolean => mayCount && x.sheet === null && x.day_state === 'closed' && (open.k === 'day' || open.k === 'none' ? open.closable === x.business_day_id : true);
  const adviceOn = (d: typeof noticeDay, items: Entry['items']) => adviceFor(d.k === 'ok' ? d.view : null, items, d.k === 'ok' && takesCounts(d.view));
  const today: FormDay | null = open.k === 'day' ? open : null;
  const lastDay = open.k === 'none' ? open.last : null;
  const waitingOver = waiting !== null && isMove(waiting.cmd) && (openId !== null ? openId !== entryDay(waiting).id : waitingDay.k === 'ok' && waitingDay.view.day_state === 'closed');
  const slot = {
    waiting: waiting !== null,
    card:
      waiting === null && notice === null && entryMsg === null ? null : (
        <>
          {entryMsg !== null && <StateLine className="inv__settled" tone={entryMsg.tone} text={entryMsg.text} />}
          {waiting !== null && (
            <WaitingCard
              e={waiting}
              day={waitingDay}
              offset={offset}
              old={shell.clock.nowMs() - waiting.at > OLD_MS}
              mayLook={perm.allowed('close-daily-sheet') || waiting.staff_id === staffId}
              advice={waitingOver && isMove(waiting.cmd) ? adviceText(adviceOn(waitingDay, waiting.items), waiting.cmd, entryDay(waiting).date, today?.date ?? null, lastDay, true) : null}
              note={entryNote !== null && entryNote.of === waiting.command_id ? entryNote.text : null}
              nudge={nudge}
              running={busyAt === 'entry'}
              onTry={() => void tryAgain(waiting)}
              onChecked={() => {
                endEntry(branchId, waiting.command_id);
                // S1b-11: an old number is never saved again as a new count
                emptySent(waiting.draft.key, waiting.draft.counts);
                void read();
              }}
            />
          )}
          {notice !== null && (
            <RefusedCard
              r={notice}
              advice={adviceOn(noticeDay, notice.items)}
              today={today}
              lastDay={lastDay}
              loading={noticeDay.k === 'loading'}
              offset={offset}
              onCount={() => {
                leaveMove(true);
                setClosePage(null);
                // the card's first item with no count: into view, ready to type (QA P2-10)
                const items = noticeDay.k === 'ok' ? [...noticeDay.view.a_items, ...noticeDay.view.cooked_items] : [];
                const next = notice.items.find((x) => items.some((i) => i.stock_item_id === x.id && !isCounted(i)));
                void openDay(notice.day.id).then((ok) => ok && next !== undefined && setFocusItem(next.id));
              }}
              onOk={() => saveRefused(branchId, null)}
            />
          )}
        </>
      ),
  };
  /** S1a-4: Back keeps what was typed for the same action, Cancel drops it */
  const leaveMove = (keep: boolean) => {
    setFormMsg(null);
    setDraft((d) => (d.form === null ? d : { ...d, form: null, kept: keep ? stash(d.kept, d.form) : d.kept }));
  };
  const leaveUndo = (keep: boolean) => {
    setFormMsg(null);
    setDraft((d) => (d.undo === null ? d : { ...d, undo: null, kept: keep ? stash(d.kept, d.undo) : d.kept }));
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
      <EntrySlot.Provider value={slot}>
        <Page title={t('inventory.title')}>
          <p className="inv-hint inv-pad" role="status">
            {t('inventory.loading')}
          </p>
        </Page>
      </EntrySlot.Provider>
    );
  if (load.status === 'error') {
    const e = load.error;
    const none = e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_FOUND' && e.details['business_day_id'] == null;
    const text = e.kind === 'network' ? t('inventory.hub_down') : none ? t('inventory.start_day') : errorText(e);
    // S1a-15 D-4: with no day to show the past sheets still open; one that is open stays, whatever the next day read says
    const sheets = closePage === 'list' || closePage === 'detail' ? closePage : null;
    // the same places as below: the section keeps its list when a day opens meanwhile
    return (
      <EntrySlot.Provider value={slot}>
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
          <CloseSection view={null} inventory={api} page={none || sheets !== null ? sheets : 'hidden'} onPage={setClosePage} onHome={home} onChanged={() => void read()} onOpenDay={openDay} onCount={null} closing={false} onClose={() => Promise.resolve(null)} />
        </div>
      </EntrySlot.Provider>
    );
  }
  const v = load.view;
  const dayIdNow = v.business_day_id;
  // S14, Dp-7: a day with a sheet takes no counts (QA P1-34)
  const canCount = mayCount && v.sheet === null;
  // G-18 (a): on the open day, the latest closed day still without a sheet (the hub's; null when none)
  const lastNight = v.day_state === 'open' ? v.closable_day : null;
  /** Dp-21: the shown closed day is the last one before today, as the hub names it (not read → as it was opened) */
  const ofLastNight = open.k === 'day' ? v.business_day_id === open.closable || isLastNight(v.business_date, open.date, null) : open.k !== 'none' || v.business_date === open.last;

  // S1a-5: the last unit used on this device, else kg / l, else the stock unit
  const defaultUnit = (id: string): string => {
    const a = [...v.a_items, ...v.other_items].find((x) => x.stock_item_id === id);
    if (a === undefined) return v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';
    const names = a.units.map((u) => u.unit_name);
    const last = lastUnit(shell.device.id, id);
    return last !== null && names.includes(last) ? last : firstUnit(a.stock_unit, names);
  };
  const notPacket = notPackets(shell.config.snapshot());

  /** what is counted: N of M, the count's rows; `known` = with the items that are only received (E3-16) */
  const everyItem = [...v.a_items, ...v.cooked_items];
  const known = [...everyItem, ...v.other_items];
  const unitOf = (id: string): string => known.find((x) => x.stock_item_id === id)?.stock_unit ?? '';
  const shownDay: FormDay = { id: dayIdNow, date: v.business_date };
  /**
   * S14: a move (receive, transfer, waste) always lands on the open day. Shown the open day → read it again; shown a
   * closed day → read the hub's default day (the open day) so the entry shows in "My entries", and say so.
   */
  const moved = () => {
    const here = v.day_state === 'open';
    setMsg({ text: t(here ? 'inventory.saved' : 'inventory.saved_open_day'), error: false, at: 'top' });
    if (!here) setAway(false);
    void read(here ? undefined : null);
  };

  /** S1a-8: refused here, before any send: the line is about one box and goes when that box changes */
  const refuse = (f: MoveForm | UndoForm, e: { error: string; at: string }) => setFormMsg({ text: e.error, at: e.at, was: valueAt(f, e.at) });

  const nameOf = (id: string): string => known.find((x) => x.stock_item_id === id)?.name ?? '';
  /** the entry's items for its card: as typed */
  const itemsOf = (lines: readonly Line[]): Entry['items'] => lines.filter((l) => l.stock_item_id !== '').map((l) => ({ id: l.stock_item_id, name: nameOf(l.stock_item_id), qty: `${l.qty.trim()} ${unitLabel(l.unit)}` }));

  async function submitMove(f: MoveForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    setMsg(null);
    if (formDay === null || openId === null || openId !== formDay.id) return;
    const day = { day: shownDay, open: formDay, form: { ...f, day: formDay, sent: undefined } };
    const lines = f.kind === 'waste' ? [f.line] : f.lines;
    let payload: ReceiveGoodsRequest | ReceiveTransferRequest | RecordWasteRequest;
    if (f.kind === 'waste') {
      // §6.3 / Dp-4: no `business_day_id` here (only the Close screen sends it): the open day, raw or cooked
      const w = buildWaste(f, v, confirm);
      if (!w.ok) return refuse(f, w);
      payload = { ...w.payload, expected_open_day_id: formDay.id };
    } else {
      const l = buildLines(f.lines, v, f.kind === 'receive', confirm);
      if (!l.ok) return refuse(f, l);
      const body = { lines: l.payload, expected_open_day_id: formDay.id };
      payload = f.kind === 'transfer' ? { from_label: f.from, ...body } : f.supplier.trim() === '' ? body : { supplier_name_freetext: f.supplier, ...body };
    }
    const o = await sendNew({ cmd: f.kind, payload, items: itemsOf(lines), ...day });
    if (o?.k !== 'saved') return;
    if (f.kind !== 'waste' || f.stage === 'raw') for (const l of lines) rememberUnit(shell.device.id, l.stock_item_id, l.unit);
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
    const payload: ReverseInventoryEntryRequest = { event_id: f.event_id, note: f.note, ...(replacement !== undefined && { replacement }) };
    const items = [{ id: f.event_id, name: entryParts(f.summary, known.map((x) => x.name)).text, qty: '' }];
    const o = await sendNew({ cmd: 'reverse', payload, items, day: shownDay, form: { ...f, sent: undefined } });
    if (o?.k !== 'saved') return;
    setMsg({ text: t('inventory.saved'), error: false, at: 'top' });
    void read();
  }
  submit.current = { move: submitMove, undo: submitUndo };

  // S9 / Dp-12: the typed counts (blank = not sent), in the screen's order, always with the day the screen shows
  async function saveCounts(): Promise<void> {
    setMsg(null);
    setBadRow(null);
    const rows = [...v.a_items, ...v.cooked_items].map((x) => ({ id: x.stock_item_id, name: x.name, unit: x.stock_unit, item: x }));
    const entries: RecordCountRequest['entries'] = [];
    for (const r of rows) {
      const c = draft.counts[r.id];
      if (c === undefined || c.text.trim() === '') continue;
      const unit = c.unit || r.unit;
      const read = readQty(c.text, r.item, unit, true);
      if (!read.ok) {
        setBadRow(r.id);
        return setMsg({ text: fillLine(t(read.why), { name: r.name }), error: true, at: 'count' });
      }
      entries.push({ stock_item_id: r.id, qty: { unit_name: unit, ...read.q }, is_estimated: c.estimated });
    }
    if (entries.length === 0) return;
    await sendCounts(entries, new Set(), draft.counts);
  }

  /** S1b-6: each group of 1 … 20 (§3.3) is an entry of its own; the numbers stay typed until its answer; "sure?" (S19) re-sends from the refused chunk on, never a saved chunk */
  async function sendCounts(entries: RecordCountRequest['entries'], confirm: ReadonlySet<string>, typedThen: Draft['counts']): Promise<void> {
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK).map((e) => (confirm.has(e.stock_item_id) ? { ...e, confirm_large: true as const } : e));
      const payload: RecordCountRequest = { business_day_id: dayIdNow, entries: chunk };
      const ids = chunk.map((e) => e.stock_item_id);
      const sent = Object.fromEntries(ids.flatMap((id) => (typedThen[id] === undefined ? [] : [[id, typedThen[id]] as const])));
      const before = Object.fromEntries(ids.map((id) => [id, everyItem.find((x) => x.stock_item_id === id)?.count?.counted_at ?? null]));
      const o = await sendNew({ cmd: 'count', payload, day: shownDay, items: ids.map((id) => ({ id, name: nameOf(id), qty: '' })), counts: sent, before });
      if (o === null || o.k === 'kept') return; // the groups after it were not sent; their numbers stay typed
      if (o.k === 'refused') {
        if (o.error.code === 'INVENTORY_LARGE_QUANTITY') return askLarge(o.error, () => void sendCounts(entries.slice(i), new Set([...confirm, String(o.error.details['stock_item_id'])]), typedThen));
        setMsg({ text: errorText(o.error), error: true, at: 'count' });
        return void read();
      }
      for (const e of chunk) if (e.qty !== null) rememberUnit(shell.device.id, e.stock_item_id, e.qty.unit_name);
      emptySent(draftKey(branchId, dayIdNow, staffId), sent); // S1a-7: a number changed while its save ran stays typed
      setNoticeTick((x) => x + 1);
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
  const typed = everyItem.filter((x) => (draft.counts[x.stock_item_id]?.text ?? '').trim() !== '').length;
  const counted = everyItem.filter(isCounted).length;

  /** S1a-7: one item of the count; `units` null = a prepared item, in its own unit only (S10) */
  const countRow = (x: AItem | CookedItem, units: readonly string[] | null, figs: ReactNode, countOnly: CookedItem['count_only'] = null) => {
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
          {countOnly !== null && <span className="inv__only">{t('inventory.count_only')}</span>}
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
          {countOnly !== null && <p className="inv-hint inv__onlywhy">{t(`inventory.count_only.${countOnly}`)}</p>}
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
    // S1b-8: the waiting entry's own kind: its place must stay free
    if (waiting?.cmd === kind) return setNudge(true);
    setFormMsg(null);
    setMsg(null);
    setEntryMsg(null);
    setDraft((d) => takeMove(d, kind));
  };
  const openUndo = (e: InventoryDayResponse['my_entries'][number]) => {
    if (waiting?.cmd === 'reverse' && (waiting.payload as ReverseInventoryEntryRequest).event_id === e.event_id) return setNudge(true);
    setFormMsg(null);
    setEntryMsg(null);
    setDraft((d) => ({ ...d, kept: without(d.kept, `undo:${e.event_id}`), undo: (d.kept[`undo:${e.event_id}`] as UndoForm | undefined) ?? { kind: 'undo', event_id: e.event_id, entry_type: e.type, summary: e.summary, note: '', correct: null } }));
  };

  const names = known.map((x) => x.name);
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

  const form = sendingForm !== null && sendingForm.kind !== 'undo' ? sendingForm : draft.form;
  const undo = sendingForm !== null && sendingForm.kind === 'undo' ? sendingForm : draft.undo;
  const shown = formMsgNow !== null && (formMsgNow.at === null || valueAt(undo ?? form, formMsgNow.at) === formMsgNow.was) ? formMsgNow : null;
  // S1b-12: v1.4.4 sent this same form and got no answer
  const oldSent = (f: OpenForm | null) => f !== null && f.sent !== undefined && f.sent === bare(f);
  const formMsg = shown?.text ?? (oldSent(undo ?? form) ? t('inventory.entry.old_sent') : null);
  const badBox = shown?.at ?? null;
  const action = (kind: MoveForm['kind']) => (
    <button key={kind} type="button" className={`inv-act${kind === 'receive' ? ' is-main' : ''}`} onClick={() => openMove(kind)}>
      {t(`inventory.action.${kind}`)}
    </button>
  );
  const headDay = form === null ? null : form.day === undefined ? shownDay : form.day;
  const formItems = form === null ? [] : itemsOf(form.kind === 'waste' ? [form.line] : form.lines);
  // E3-15: a new day started since this one closed: known from the read, or from the staff socket since (QA P3-04)
  const late = v.next_day_open || (v.day_state === 'closed' && dayOpen);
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
          {canCount && late && (
            <p className="inv-warn inv__late" role="status">
              <span>
                <Bold text={t('inventory.count.late')} />
              </span>
            </p>
          )}
          {canCount && v.day_state === 'closed' && !late && <p className="inv-hint inv-hint--b">{ofLastNight ? t('inventory.count.help_last_night') : fill(t('inventory.count.help_day'), { date: day })}</p>}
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
          {v.cooked_items.length > 0 && <h3>{t('inventory.cooked_items')}</h3>}
          <ul className="inv-crs">{v.cooked_items.map((c) => countRow(c, null, figure('inv__waste', t('inventory.waste'), qtyText(c.user_waste, c.stock_unit)), c.count_only))}</ul>
          {/* S1a-8 (QA P1-36): the refusal stays where Save was, also when the day read after it takes no counts */}
          {!canCount && msg !== null && msg.at === 'count' && msg.error && (
            <div className="inv__savebar">
              <StateLine tone="danger" text={msg.text} />
            </div>
          )}
          {canCount && (
            <div className="inv__savebar" onMouseDown={keepFocus}>
              {msg !== null && msg.at === 'count' && <StateLine tone={msg.error ? 'danger' : 'ok'} text={msg.text} />}
              {!canSendNow && typed > 0 && <HubAway />}
              <EntryFirst />
              <SendButton
                className="inv__save"
                label={typed === 0 ? t('inventory.count.save') : fill(t('inventory.count.save_n'), { n: String(typed) })}
                busy={busy}
                running={busyAt === 'count'}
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
                <li>{t('inventory.count.help_once')}</li>
                <li>{t('inventory.count.help_zero')}</li>
                <li>{t('inventory.count.help_guess')}</li>
                <li>{t('inventory.count.help_throw')}</li>
              </ol>
            </section>
          )}
        </div>
      </div>
    </Page>
  );
  const formPage = form !== null && (
    <Page key={form.kind} title={t(`inventory.action.${form.kind}` as MessageKey)} onBack={() => leaveMove(true)} busy={busy} right={headDay === null ? undefined : <span>{fill(t('inventory.entry.for_day'), { date: shortDate(headDay.date) })}</span>}>
      <div className="inv-pg">
        <section className="inv-card inv-form">
          <Fields busy={busy}>
            <MoveFields form={form} bad={undo === null ? badBox : null} view={v} notPacket={notPacket} defaultUnit={defaultUnit} onChange={(f) => setDraft((d) => ({ ...d, form: f }))} />
          </Fields>
          <div className="inv-ft" onMouseDown={keepFocus}>
            {formMsg !== null && undo === null && <StateLine tone="danger" text={formMsg} />}
            {!canSendNow ? <HubAway /> : open.k === 'lost' && <HubAway onRetry={() => (setOpen({ k: 'unread' }), void readOpen())} />}
            {open.k === 'none' && <StateLine tone="warn" text={t('inventory.start_day')} />}
            {formOver && today !== null && sendingForm === null && (
              <NewDayLine
                day={formDay}
                cmd={form.kind}
                advice={formOverDay.k === 'loading' ? null : adviceOn(formOverDay, formItems)}
                today={today}
                onToday={() => {
                  leaveMove(true);
                  home();
                }}
              />
            )}
            <EntryFirst />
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
              <button type="button" className="btn inv-ft__c" disabled={busy} onClick={() => leaveMove(false)}>
                {t('common.cancel')}
              </button>
              <SendButton className="inv-ft__s" label={t('inventory.save')} busy={busy} running={busyAt === 'form'} disabled={sendingForm === null && (openId === null || formDay === null || formOver)} onClick={() => void submitMove(form, new Set())} />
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
    <EntrySlot.Provider value={slot}>
      {/* S1a-3, S1a-7 (QA P1-02): the one box that scrolls */}
      <div className="inv-scroll" ref={scroller} onFocus={clearOfBar} onInput={clearOfBar}>
        {formPage !== false ? formPage : closePage === null && main}
        <CloseSection
          view={v}
          inventory={api}
          page={form !== null ? 'hidden' : closePage}
          onPage={(p) => (setClosePage(p), setMsg(notSaved), setEntryMsg(null))}
          onHome={home}
          onChanged={() => void read()}
          onOpenDay={openDay}
          onCount={canCount ? (id) => (setClosePage(null), setFocusItem(id)) : null}
          busy={busyAt !== null}
          onBusy={setCloseBusy}
          closing={busyAt === 'close'}
          onClose={(p) => sendNew({ cmd: 'close', payload: p, items: [], day: shownDay }) as Promise<Outcome<CloseDailySheetResult> | null>}
          answer={closeAnswer}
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
          submit={<SendButton label={t('inventory.undo.confirm')} busy={busy} running={busyAt === 'form'} onClick={() => void submitUndo(undo, new Set())} />}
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
          name={known.find((x) => x.stock_item_id === large.stock_item_id)?.name ?? large.stock_item_id}
          qty={qtyText(large.qty_stock_units, unitOf(large.stock_item_id))}
          max={qtyText(large.max_seen, unitOf(large.stock_item_id))}
          // S1b-9: a move's "Yes" waits for the open day as its Save does
          disabled={form !== null && undo === null && (openId === null || formDay === null || formOver)}
          onCancel={() => setLarge(null)}
          onConfirm={() => {
            const go = large.retry;
            setLarge(null);
            go();
          }}
        />
      )}
    </EntrySlot.Provider>
  );
}
