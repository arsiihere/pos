import type { BranchConfig, InventoryDayResponse, InventoryReplacement, ReceiveGoodsRequest, RecordCountRequest, RecordWasteRequest } from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { newUlid } from '../../app/ulid';
import { timeText } from '../alerts/labels';
import { Ico, type IconName } from '../alerts/ui';
import { parseRupees } from '../owner/money';
import { START_DAY_HREF } from '../staff/orders/order-screen/DayNotStarted';
import { useShell } from '../staff/shell/hooks';
import { inventoryApi, type InventoryApi } from './api';
import { draftKey, EMPTY_DRAFT, lastUnit, loadDraft, loadPending, rememberUnit, saveDraft, savePending, type Draft, type Line, type MoveForm, type OpenForm, type UndoForm } from './draft';
import { FormDialog, Field, HubAway, ItemPicker, LargeDialog, SendButton, StateLine, Toggle, useHubReachable, ReasonChips, type PickItem } from './parts';
import { costLabel, costValue, entryText, errorText, parseQty, qtyText, WASTE_REASONS } from './qty';
import { CloseSection } from './close/CloseSection';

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
type Built<T> = { ok: true; payload: T } | { ok: false; error: string };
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
const ACTION_ICON: Record<MoveForm['kind'], IconName> = { receive: 'tray', transfer: 'repeat', waste: 'bag' };
/** S1a-3: the entries shown before "Show all" */
const ENTRIES_FIRST = 4;

function countText(c: AItem['count'], unit: string, offset: number): string {
  if (c === null || c.qty_stock_units === null) return t('inventory.not_counted');
  const parts = [qtyText(c.qty_stock_units, unit)];
  if (c.is_estimated) parts.push(t('inventory.estimated'));
  if (c.counted_by_name !== null) parts.push(fill(t('inventory.counted_by'), { name: c.counted_by_name, time: timeText(c.counted_at, offset) }));
  return parts.join(' · ');
}

/** S3 lines from the form, as typed; `confirm` = the items the person confirmed as a large quantity (S19). */
function buildLines(lines: readonly Line[], view: InventoryDayResponse, withReceiveFields: boolean, confirm: ReadonlySet<string>): Built<ReceiveGoodsRequest['lines']> {
  const out: ReceiveGoodsRequest['lines'] = [];
  for (const l of lines) {
    const q = parseQty(l.qty);
    if (l.stock_item_id === '' || l.unit === '') return { ok: false, error: t('inventory.err.validation') };
    if (q === null) return { ok: false, error: t('inventory.qty_invalid') };
    const line: ReceiveGoodsRequest['lines'][number] = { stock_item_id: l.stock_item_id, unit_name: l.unit, qty_num: q.qty_num, qty_den: q.qty_den };
    if (withReceiveFields) {
      const item = view.a_items.find((a) => a.stock_item_id === l.stock_item_id);
      if (item?.track_piece_count === true) {
        // S4: `piece_count` 1 … 100 000 required on a piece-tracked line
        if (l.pieces.trim() === '') return { ok: false, error: t('inventory.err.pieces_required') };
        const pieces = parseQty(l.pieces);
        if (pieces === null || pieces.qty_den !== 1 || pieces.qty_num < 1 || pieces.qty_num > 100_000) return { ok: false, error: t('inventory.qty_invalid') };
        line.piece_count = pieces.qty_num;
      }
      if (l.price.trim() !== '') {
        const price = parseRupees(l.price);
        if (!price.ok) return { ok: false, error: t('inventory.err.validation') };
        line.price_total_minor = String(price.value);
      }
    }
    if (confirm.has(l.stock_item_id)) line.confirm_large = true;
    out.push(line);
  }
  return { ok: true, payload: out };
}

type WasteFields = Omit<RecordWasteRequest, 'business_day_id'>;

function buildWaste(f: Extract<MoveForm, { kind: 'waste' }>, confirm: ReadonlySet<string>): Built<WasteFields> {
  const built = buildLines([f.line], { a_items: [] } as unknown as InventoryDayResponse, false, confirm);
  if (!built.ok) return built;
  if (f.reason === null) return { ok: false, error: t('inventory.err.validation') };
  const l = built.payload[0]!;
  const p: WasteFields = { stage: f.stage, stock_item_id: l.stock_item_id, unit_name: l.unit_name, qty_num: l.qty_num, qty_den: l.qty_den ?? 1, reason: f.reason };
  if (f.note !== '' || f.reason === 'other') p.note = f.note;
  if (l.confirm_large === true) p.confirm_large = true;
  return { ok: true, payload: p };
}

/** S19 replacement: the reversed command's payload without command fields (a waste takes the reversed event's day). */
function buildReplacement(f: MoveForm, view: InventoryDayResponse, confirm: ReadonlySet<string>): Built<InventoryReplacement> {
  if (f.kind === 'waste') return buildWaste(f, confirm) as Built<InventoryReplacement>;
  const lines = buildLines(f.lines, view, f.kind === 'receive', confirm);
  if (!lines.ok) return lines;
  if (f.kind === 'transfer') return { ok: true, payload: { from_label: f.from, lines: lines.payload } as InventoryReplacement };
  return { ok: true, payload: (f.supplier.trim() === '' ? { lines: lines.payload } : { supplier_name_freetext: f.supplier, lines: lines.payload }) as InventoryReplacement };
}

type FormItem = PickItem & { units: readonly string[]; track_piece_count: boolean };

function LineFields({
  i,
  line,
  items,
  pieces,
  price,
  onChange,
  defaultUnit,
}: {
  i: number;
  line: Line;
  items: readonly FormItem[];
  pieces: boolean;
  price: boolean;
  onChange: (l: Line) => void;
  defaultUnit: (id: string) => string;
}) {
  const item = items.find((x) => x.stock_item_id === line.stock_item_id);
  return (
    <div className="inv__line">
      <ItemPicker i={i} items={items} value={line.stock_item_id} onPick={(id) => onChange({ ...line, stock_item_id: id, unit: id === '' ? '' : defaultUnit(id) })} />
      <Field label={t('inventory.f.qty')}>
        <input className="inp" name={`qty.${i}`} inputMode="decimal" autoComplete="off" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} />
      </Field>
      <Field label={t('inventory.f.unit')}>
        <select className="inp" name={`unit.${i}`} value={line.unit} disabled={item === undefined} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
          {(item?.units ?? []).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </Field>
      {pieces && item?.track_piece_count === true && (
        <Field label={t('inventory.f.pieces')}>
          <input className="inp" name={`pieces.${i}`} inputMode="numeric" autoComplete="off" value={line.pieces} onChange={(e) => onChange({ ...line, pieces: e.target.value })} />
        </Field>
      )}
      {price && (
        <Field label={t('inventory.f.price')}>
          <input className="inp" name={`price.${i}`} inputMode="decimal" autoComplete="off" value={line.price} onChange={(e) => onChange({ ...line, price: e.target.value })} />
        </Field>
      )}
    </div>
  );
}

function MoveFields({
  form,
  view,
  notPacket,
  onChange,
  defaultUnit,
}: {
  form: MoveForm;
  view: InventoryDayResponse;
  notPacket: ReadonlySet<string>;
  onChange: (f: MoveForm) => void;
  defaultUnit: (id: string) => string;
}) {
  const aItems: FormItem[] = view.a_items.map((a) => ({ stock_item_id: a.stock_item_id, name: a.name, code: a.code, units: a.units.map((u) => u.unit_name), track_piece_count: a.track_piece_count }));
  if (form.kind === 'waste') {
    const cooked = form.stage === 'cooked';
    const items: FormItem[] = cooked ? view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, code: null, units: [c.stock_unit], track_piece_count: false })) : aItems;
    return (
      <>
        <div className="seg seg--fill" role="group" aria-label={t('inventory.f.stage')}>
          {(['raw', 'cooked'] as const).map((stage) => (
            <button key={stage} type="button" aria-pressed={form.stage === stage} onClick={() => form.stage !== stage && onChange({ ...form, stage, line: EMPTY_LINE })}>
              {t(`inventory.stage.${stage}`)}
            </button>
          ))}
        </div>
        {cooked && <p className="inv-hint">{t('inventory.waste.cooked_hint')}</p>}
        <LineFields i={0} line={form.line} items={items} pieces={false} price={false} defaultUnit={defaultUnit} onChange={(line) => onChange({ ...form, line })} />
        <ReasonChips value={form.reason} onPick={(reason) => onChange({ ...form, reason })} />
        <Field label={t('inventory.f.note')}>
          <input className="inp" name="note" maxLength={200} value={form.note} onChange={(e) => onChange({ ...form, note: e.target.value })} />
        </Field>
      </>
    );
  }
  const receive = form.kind === 'receive';
  const lineItems = receive ? aItems : aItems.filter((a) => !notPacket.has(a.stock_item_id));
  const setLine = (i: number, l: Line) => onChange({ ...form, lines: form.lines.map((x, j) => (j === i ? l : x)) });
  return (
    <>
      {form.lines.map((l, i) => {
        // S1a-5: an item on another line of this form is not listed (the hub refuses a repeated item)
        const taken = new Set(form.lines.filter((_, j) => j !== i).map((x) => x.stock_item_id));
        return (
          <div key={i} className="inv__lineblock">
            <LineFields i={i} line={l} items={lineItems.filter((x) => !taken.has(x.stock_item_id))} pieces={receive} price={receive} defaultUnit={defaultUnit} onChange={(x) => setLine(i, x)} />
            {form.lines.length > 1 && (
              <button type="button" className="btn btn--quiet inv__rm" onClick={() => onChange({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>
                <Ico name="x" />
                {t('inventory.f.remove_line')}
              </button>
            )}
          </div>
        );
      })}
      {form.lines.length < CHUNK && (
        <button type="button" className="btn inv__add" onClick={() => onChange({ ...form, lines: [...form.lines, EMPTY_LINE] })}>
          {t('inventory.f.add_line')}
        </button>
      )}
      {form.kind === 'receive' ? (
        <Field label={t('inventory.f.supplier')}>
          <input className="inp" name="supplier" maxLength={60} value={form.supplier} onChange={(e) => onChange({ ...form, supplier: e.target.value })} />
        </Field>
      ) : (
        <Field label={t('inventory.f.from')}>
          <input className="inp" name="from" maxLength={40} value={form.from} onChange={(e) => onChange({ ...form, from: e.target.value })} />
        </Field>
      )}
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
  const canCount = perm.allowed('count-inventory');
  const staffId = shell.me?.staff_id ?? '';
  const offset = shell.clock.utcOffsetMs;

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const dayId = useRef<string | null>(null);
  const alive = useRef(true);
  const read = useCallback(async () => {
    const r = await api.day(dayId.current);
    if (!alive.current) return;
    if (r.ok) {
      dayId.current = r.data.business_day_id;
      setLoad({ status: 'ready', view: r.data });
    } else if (!(r.error.kind === 'network' && r.error.aborted === true)) setLoad((prev) => (prev.status === 'ready' && r.error.kind === 'network' ? prev : { status: 'error', error: r.error }));
  }, [api]);
  useEffect(() => {
    alive.current = true;
    void read();
    // §6: the screen refetches inventory-day on focus (no WS message)
    const onFocus = () => void read();
    window.addEventListener('focus', onFocus);
    return () => {
      alive.current = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [read]);

  /**
   * G-18 (a) / Dp-21: open another day by its id (the hub's `closable_day`: last night's day, still without a sheet);
   * the screen then shows that day, so its counts carry that `business_day_id` (Dp-12).
   */
  const openDay = useCallback(
    (id: string) => {
      dayId.current = id;
      void read();
    },
    [read],
  );

  const view = load.status === 'ready' ? load.view : null;
  const key = view === null ? null : draftKey(shell.meta.branchId, view.business_day_id, staffId);
  const [draftState, setDraftState] = useState<{ key: string | null; d: Draft }>({ key: null, d: EMPTY_DRAFT });
  if (key !== null && draftState.key !== key) setDraftState({ key, d: loadDraft(key) });
  const draft = draftState.key === key ? draftState.d : EMPTY_DRAFT;
  const setDraft = useCallback(
    (fn: (d: Draft) => Draft) =>
      setDraftState((s) => {
        const d = fn(s.d);
        if (s.key !== null) saveDraft(s.key, d);
        return { key: s.key, d };
      }),
    [],
  );

  const [msg, setMsg] = useState<{ text: string; error: boolean; at: 'top' | 'count' } | null>(null);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [large, setLarge] = useState<Large | null>(null);
  // S1a-8: which button is sending ("Saving…"); every send button is off meanwhile
  const [busyAt, setBusyAt] = useState<'form' | 'count' | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  const busy = busyAt !== null || closeBusy;

  // S1a-9: the hub is back → the day is read again by itself
  const reachable = useHubReachable();
  const wasReachable = useRef(reachable);
  useEffect(() => {
    if (reachable && !wasReachable.current) void read();
    wasReachable.current = reachable;
  }, [reachable, read]);

  // S1a-12: the hub's stock page, for the people `startDayMode` gives it to
  const stockLink =
    perm.allowed('manage-stock') && perm.scope('manage-stock') === 'branch' ? (
      <a className="btn inv__stock" href={START_DAY_HREF}>
        {t('inventory.stock_link')}
        <Ico name="chev" />
      </a>
    ) : null;

  if (load.status === 'loading')
    return (
      <main className="inv" aria-busy="true">
        <p className="inv-hint">{t('inventory.loading')}</p>
      </main>
    );
  if (load.status === 'error') {
    const e = load.error;
    const text =
      e.kind === 'network' ? t('inventory.hub_down') : e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_FOUND' && e.details['business_day_id'] == null ? t('inventory.start_day') : errorText(e);
    return (
      <main className="inv">
        <StateLine tone="warn" text={text} />
        <div className="inv__acts">
          <button type="button" className="btn btn--primary btn--lg" onClick={() => void read()}>
            {t('inventory.retry')}
          </button>
          {stockLink}
        </div>
      </main>
    );
  }
  const v = load.view;
  const dayIdNow = v.business_day_id;
  // G-18 (a): on the open day, the latest closed day still without a sheet (the hub's; null when none)
  const lastNight = v.day_state === 'open' ? v.closable_day : null;

  const defaultUnit = (id: string): string => {
    const a = v.a_items.find((x) => x.stock_item_id === id);
    if (a === undefined) return v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';
    const names = a.units.map((u) => u.unit_name);
    const last = lastUnit(shell.device.id, id);
    if (last !== null && names.includes(last)) return last;
    if (a.must_weigh_on_receipt && names.includes('kg')) return 'kg';
    return a.stock_unit;
  };
  const notPacket = notPackets(shell.config.snapshot());
  const unitOf = (id: string): string => v.a_items.find((x) => x.stock_item_id === id)?.stock_unit ?? v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';

  const pendingAt = draftKey(shell.meta.branchId, dayIdNow, staffId);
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
    onError: (text: string) => void = setFormMsg,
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
    } else if (!(r.error.kind === 'network' && r.error.aborted === true)) onError(errorText(r.error));
    return null;
  }

  const closeForm = () => {
    setFormMsg(null);
    setDraft((d) => ({ ...d, form: null }));
  };
  /** after a saved command: read the day again (§6: no WS message) */
  const done = () => {
    setFormMsg(null);
    setDraft((d) => ({ ...d, form: null }));
    setMsg({ text: t('inventory.saved'), error: false, at: 'top' });
    void read();
  };
  /**
   * S14: a move (receive, transfer, waste) always lands on the open day. Shown the open day → read it again; shown a
   * closed day → read the hub's default day (the open day) so the entry shows in "My entries", and say so.
   */
  const moved = () => {
    if (v.day_state === 'open') return done();
    setFormMsg(null);
    setDraft((d) => ({ ...d, form: null }));
    setMsg({ text: t('inventory.saved_open_day'), error: false, at: 'top' });
    dayId.current = null;
    void read();
  };

  async function submitMove(f: MoveForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const again = (id: string) => void submitMove(f, new Set([...confirm, id]));
    if (f.kind === 'waste') {
      // §6.3 / Dp-4: no `business_day_id` here (only the Close screen sends it): the open day, raw or cooked
      const w = buildWaste(f, confirm);
      if (!w.ok) return setFormMsg(w.error);
      const payload: RecordWasteRequest = w.payload;
      const res = await send('waste', payload, (id) => api.waste(payload, id), again);
      if (res === null) return;
      if (f.stage === 'raw') rememberUnit(shell.device.id, f.line.stock_item_id, f.line.unit);
      return moved();
    }
    const lines = buildLines(f.lines, v, f.kind === 'receive', confirm);
    if (!lines.ok) return setFormMsg(lines.error);
    let res: unknown;
    if (f.kind === 'receive') {
      const p: ReceiveGoodsRequest = f.supplier.trim() === '' ? { lines: lines.payload } : { supplier_name_freetext: f.supplier, lines: lines.payload };
      res = await send('receive', p, (id) => api.receive(p, id), again);
    } else {
      const p = { from_label: f.from, lines: lines.payload };
      res = await send('transfer', p, (id) => api.transfer(p, id), again);
    }
    if (res === null) return;
    for (const l of f.lines) rememberUnit(shell.device.id, l.stock_item_id, l.unit);
    moved();
  }

  async function submitUndo(f: UndoForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const note = f.note.trim();
    if (note === '') return setFormMsg(t('inventory.undo.note'));
    let replacement: InventoryReplacement | undefined;
    if (f.correct !== null) {
      const b = buildReplacement(f.correct, v, confirm);
      if (!b.ok) return setFormMsg(b.error);
      replacement = b.payload;
    }
    const p = replacement === undefined ? { event_id: f.event_id, note: f.note } : { event_id: f.event_id, note: f.note, replacement };
    const res = await send('reverse', p, (id) => api.reverse(p, id), (id) => void submitUndo(f, new Set([...confirm, id])));
    if (res !== null) done();
  }

  // S9 / Dp-12: the typed counts (blank = not sent), in the screen's order, always with the day the screen shows
  async function saveCounts(): Promise<void> {
    setMsg(null);
    const rows: { id: string; unit: string }[] = [...v.a_items.map((a) => ({ id: a.stock_item_id, unit: a.stock_unit })), ...v.cooked_items.map((c) => ({ id: c.stock_item_id, unit: c.stock_unit }))];
    const entries: RecordCountRequest['entries'] = [];
    for (const r of rows) {
      const c = draft.counts[r.id];
      if (c === undefined || c.text.trim() === '') continue;
      const q = parseQty(c.text);
      if (q === null) return setMsg({ text: t('inventory.qty_invalid'), error: true, at: 'count' });
      entries.push({ stock_item_id: r.id, qty: { unit_name: c.unit || r.unit, ...q }, is_estimated: c.estimated });
    }
    if (entries.length === 0) return;
    await sendCounts(entries, new Set());
  }

  /** §3.3: 1 … 20 entries per command; "sure?" (S19) re-sends from the refused chunk on, never a saved chunk */
  async function sendCounts(entries: RecordCountRequest['entries'], confirm: ReadonlySet<string>): Promise<void> {
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK).map((e) => (confirm.has(e.stock_item_id) ? { ...e, confirm_large: true as const } : e));
      const rest = entries.slice(i);
      const payload: RecordCountRequest = { business_day_id: dayIdNow, entries: chunk };
      const res = await send(
        'count',
        payload,
        (id) => api.count(payload, id),
        (id) => void sendCounts(rest, new Set([...confirm, id])),
        (text) => setMsg({ text, error: true, at: 'count' }),
      );
      if (res === null) return void read();
      const sent = new Set(chunk.map((e) => e.stock_item_id));
      for (const e of chunk) if (e.qty !== null) rememberUnit(shell.device.id, e.stock_item_id, e.qty.unit_name);
      setDraft((d) => ({ ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([id]) => !sent.has(id))) }));
    }
    setMsg({ text: t('inventory.saved'), error: false, at: 'count' });
    void read();
  }

  const setCount = (id: string, unit: string, patch: Partial<{ text: string; unit: string; estimated: boolean }>) =>
    setDraft((d) => {
      const cur = d.counts[id] ?? { text: '', unit, estimated: false };
      return { ...d, counts: { ...d.counts, [id]: { ...cur, ...patch } } };
    });

  const typed = [...v.a_items, ...v.cooked_items].filter((x) => (draft.counts[x.stock_item_id]?.text ?? '').trim() !== '').length;

  const countEditor = (id: string, name: string, stockUnit: string, units: readonly string[] | null, counted: boolean) => {
    const c = draft.counts[id] ?? { text: '', unit: units === null ? stockUnit : (lastUnit(shell.device.id, id) ?? stockUnit), estimated: false };
    return (
      <div className={`inv__counter${!counted && c.text.trim() === '' ? ' is-open' : ''}`}>
        <input className="inp" name={`count.${id}`} inputMode="decimal" autoComplete="off" aria-label={`${t('inventory.count')}: ${name}`} value={c.text} onChange={(e) => setCount(id, c.unit, { text: e.target.value })} />
        {units !== null ? (
          <select className="inp" name={`count-unit.${id}`} aria-label={`${t('inventory.f.unit')}: ${name}`} value={c.unit} onChange={(e) => setCount(id, c.unit, { unit: e.target.value })}>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        ) : (
          <span className="inv__unit">{t(`inventory.unit.${stockUnit}` as MessageKey)}</span>
        )}
        <button type="button" className="btn inv__zero" onClick={() => setCount(id, c.unit, { text: '0' })}>
          {t('inventory.count.zero')}
        </button>
        <Toggle checked={c.estimated} label={t('inventory.estimated')} onChange={(estimated) => setCount(id, c.unit, { estimated })} />
      </div>
    );
  };

  const form = draft.form;
  const openMove = (kind: MoveForm['kind']) => {
    setFormMsg(null);
    setMsg(null);
    setDraft((d) => ({ ...d, form: newMove(kind) }));
  };
  const openUndo = (e: InventoryDayResponse['my_entries'][number]) => {
    setFormMsg(null);
    setForm({ kind: 'undo', event_id: e.event_id, entry_type: e.type, summary: e.summary, note: '', correct: null });
  };
  const setForm = (f: OpenForm) => setDraft((d) => ({ ...d, form: f }));
  const formTitle = form === null ? '' : form.kind === 'undo' ? t('inventory.action.undo') : t(`inventory.action.${form.kind}` as MessageKey);

  const everyItem = [...v.a_items, ...v.cooked_items];
  const counted = everyItem.filter(isCounted).length;
  const progress = fill(t('inventory.counted_of'), { n: String(counted), m: String(everyItem.length) });
  // S1a-3: the newest first; the hub sends them in the order they were recorded
  const entries = [...v.my_entries].reverse();
  const shownEntries = allEntries ? entries : entries.slice(0, ENTRIES_FIRST);
  const action = (kind: MoveForm['kind']) => (
    <button key={kind} type="button" className={`btn btn--lg inv__act${kind === 'receive' ? ' btn--primary' : ''}`} onClick={() => openMove(kind)}>
      <Ico name={ACTION_ICON[kind]} />
      {t(`inventory.action.${kind}`)}
    </button>
  );
  const figure = (cls: string, label: string, value: string) => (
    <span className={`inv__fig ${cls}`}>
      <small>{label}</small>
      <b>{value}</b>
    </span>
  );

  return (
    <main className={`inv${entries.length > 0 ? ' inv--side' : ''}`}>
      <header className="inv__head">
        <h1 className="inv__day">{fill(t(v.day_state === 'open' ? 'inventory.day_open' : 'inventory.day_closed'), { date: v.business_date })}</h1>
        <div className="inv__state">
          {v.sheet !== null && (
            <span className="st c-ok st--lg inv__sheeted">
              <Ico name="checkc" />
              {t('inventory.sheet_closed')}
            </span>
          )}
          <span className={`st st--lg inv__progress ${counted === everyItem.length ? 'c-ok' : 'c-warn'}`}>{progress}</span>
          {stockLink}
        </div>
      </header>
      {!reachable && <HubAway />}
      {(canReceive || canWaste) && (
        <div className="inv__acts">
          {canReceive && action('receive')}
          {canReceive && action('transfer')}
          {canWaste && action('waste')}
        </div>
      )}
      {msg !== null && msg.at === 'top' && <StateLine tone={msg.error ? 'danger' : 'ok'} text={msg.text} />}
      {v.dropped > 0 && <StateLine tone="warn" text={t('inventory.dropped')} className="inv__dropped" />}

      {entries.length > 0 && (
        <section className="inv__mine card">
          <h2>{t('inventory.my_entries')}</h2>
          <ul className="inv__entries">
            {shownEntries.map((e) => (
              <li key={e.event_id} className="inv__entry">
                <span className="inv__etext">
                  <small>{t(ENTRY_LABEL[e.type] ?? 'inventory.count')}</small>
                  <span className="inv__summary" dir="auto">
                    {entryText(e.summary)}
                  </span>
                </span>
                {e.reversible && (
                  <button type="button" className="btn inv__undo" onClick={() => openUndo(e)}>
                    <Ico name="undo" />
                    {t('inventory.action.undo')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {entries.length > ENTRIES_FIRST && (
            <button type="button" className="btn btn--quiet btn--block inv__all" aria-expanded={allEntries} onClick={() => setAllEntries((x) => !x)}>
              {allEntries ? t('inventory.entries.fewer') : fill(t('inventory.entries.all'), { n: String(entries.length) })}
            </button>
          )}
        </section>
      )}

      <section className="inv__count">
        <div className="inv__h">
          <h2>{t('inventory.count')}</h2>
          <span className="inv-hint">{progress}</span>
        </div>
        {canCount && (
          <div className="inv__help">
            {lastNight !== null && (
              <button type="button" className="btn btn--lg inv__lastnight" onClick={() => openDay(lastNight.business_day_id)}>
                {fill(t('inventory.count.last_night_day'), { date: lastNight.business_date })}
              </button>
            )}
            {v.day_state === 'closed' && <p className="inv-hint inv-hint--b">{t('inventory.count.help_last_night')}</p>}
            {v.day_state === 'closed' && <p className="inv-hint">{t('inventory.count.help_morning')}</p>}
            <p className="inv-hint">{t('inventory.count.help_total')}</p>
            <p className="inv-hint">{t('inventory.count.help_keep')}</p>
          </div>
        )}

        <h3>{t('inventory.a_items')}</h3>
        <ul className="inv__items">
          {v.a_items.map((a) => (
            <li key={a.stock_item_id} className="card inv__row" data-item={a.stock_item_id}>
              <div className="inv__top">
                <strong className="inv__name" dir="auto">
                  {a.name}
                </strong>
                <span className={`inv__counted${isCounted(a) ? '' : ' is-open'}`}>{countText(a.count, a.stock_unit, offset)}</span>
                {a.moves_after_count && <span className="st c-warn inv__after">{t('inventory.after_count')}</span>}
              </div>
              {canCount && countEditor(a.stock_item_id, a.name, a.stock_unit, a.units.map((u) => u.unit_name), isCounted(a))}
              <div className="inv__figs">
                {figure('inv__received', t('inventory.received'), a.received_pieces > 0 ? `${qtyText(a.received, a.stock_unit)} · ${fill(t('inventory.pieces'), { n: a.received_pieces.toLocaleString('en-US') })}` : qtyText(a.received, a.stock_unit))}
                {figure('inv__transfer', t('inventory.transfer_in'), qtyText(a.transfer_in, a.stock_unit))}
                {figure('inv__waste', t('inventory.waste'), qtyText(a.user_waste_raw, a.stock_unit))}
                <span className="inv__fig inv__cost">
                  <small>{costLabel(a.todays_cost)}</small>
                  <b dir="ltr">{costValue(a.todays_cost)}</b>
                </span>
              </div>
            </li>
          ))}
        </ul>

        {(v.cooked_items.length > 0 || v.ignored_ticked.length > 0) && <h3>{t('inventory.cooked_items')}</h3>}
        <ul className="inv__items">
          {v.cooked_items.map((c: CookedItem) => (
            <li key={c.stock_item_id} className="card inv__row" data-item={c.stock_item_id}>
              <div className="inv__top">
                <strong className="inv__name" dir="auto">
                  {fill(t('inventory.cooked_name'), { name: c.name, unit: t(`inventory.unit.${c.stock_unit}`) })}
                </strong>
                <span className={`inv__counted${isCounted(c) ? '' : ' is-open'}`}>{countText(c.count, c.stock_unit, offset)}</span>
                {c.moves_after_count && <span className="st c-warn inv__after">{t('inventory.after_count')}</span>}
              </div>
              {canCount && countEditor(c.stock_item_id, c.name, c.stock_unit, null, isCounted(c))}
              <div className="inv__figs">{figure('inv__waste', t('inventory.waste'), qtyText(c.user_waste, c.stock_unit))}</div>
            </li>
          ))}
        </ul>
        {v.ignored_ticked.map((x) => (
          <p key={x.stock_item_id} className="inv-hint">
            {fill(t(`inventory.ignored.${x.reason}`), { name: x.name })}
          </p>
        ))}
        {canCount && (
          <div className="inv__savebar">
            {msg !== null && msg.at === 'count' && <StateLine tone={msg.error ? 'danger' : 'ok'} text={msg.text} />}
            {!reachable && <HubAway />}
            <SendButton
              className="btn--lg btn--block inv__save"
              label={typed === 0 ? t('inventory.count.save') : fill(t('inventory.count.save_n'), { n: String(typed) })}
              busy={busy}
              running={busyAt === 'count'}
              disabled={typed === 0}
              onClick={() => void saveCounts()}
            />
          </div>
        )}
      </section>

      <CloseSection view={v} inventory={api} onChanged={() => void read()} onOpenDay={openDay} busy={busyAt !== null} onBusy={setCloseBusy} />

      {form !== null && (
        <FormDialog
          title={formTitle}
          onClose={closeForm}
          error={formMsg}
          cancel={t('common.cancel')}
          submit={
            <SendButton
              label={form.kind === 'undo' ? t('inventory.undo.confirm') : t('inventory.save')}
              busy={busy}
              running={busyAt === 'form'}
              onClick={() => void (form.kind === 'undo' ? submitUndo(form, new Set()) : submitMove(form, new Set()))}
            />
          }
        >
          {form.kind === 'undo' ? (
            <>
              <p className="inv__summary" dir="auto">
                {entryText(form.summary)}
              </p>
              <Field label={t('inventory.undo.note')}>
                <input className="inp" name="undo-note" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </Field>
              {form.correct === null ? (
                MOVE_OF_ENTRY[form.entry_type] !== undefined && (
                  <button type="button" className="btn" onClick={() => setForm({ ...form, correct: newMove(MOVE_OF_ENTRY[form.entry_type]!) })}>
                    {t('inventory.undo.correct')}
                  </button>
                )
              ) : (
                <MoveFields form={form.correct} view={v} notPacket={notPacket} defaultUnit={defaultUnit} onChange={(correct) => setForm({ ...form, correct })} />
              )}
            </>
          ) : (
            <MoveFields form={form} view={v} notPacket={notPacket} defaultUnit={defaultUnit} onChange={setForm} />
          )}
        </FormDialog>
      )}
      {large !== null && (
        <LargeDialog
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
    </main>
  );
}
