import type { BranchConfig, InventoryDayResponse, InventoryReplacement, ReceiveGoodsRequest, RecordCountRequest, RecordWasteRequest } from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { Chip } from '../../components/Chip';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { Segmented } from '../../components/Segmented';
import { Switch } from '../../components/Switch';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { newUlid } from '../../app/ulid';
import { timeText } from '../alerts/labels';
import { parseRupees } from '../owner/money';
import { useShell } from '../staff/shell/hooks';
import { inventoryApi, type InventoryApi } from './api';
import { draftKey, EMPTY_DRAFT, lastUnit, loadDraft, loadPending, rememberUnit, saveDraft, savePending, type Draft, type Line, type MoveForm, type OpenForm, type UndoForm } from './draft';
import { costLabel, costValue, errorText, parseQty, qtyText, WASTE_REASONS } from './qty';
import { CloseSection } from './close/CloseSection';

// 08 v1.4 Part D §8.1 (device screen "Inventory", 05a screen key `inventory`, D-1; works in the 05b staff tablet), S9,
// S10, S11, S14, S18, S19, §6.1–§6.6 with the v1.0.1 patch: Dp-4 / §6.3 (only the Close screen sends `business_day_id`
// on a cooked waste and pairs it with a recount; here a waste is one RecordWaste on the open day), Dp-6 / Dp-21 (count
// help texts), Dp-12 (a count always sends `business_day_id`). §6 command_id idempotency: one command_id per sent
// payload, kept on the device until a definite answer, so a retry after a lost reply is the same command. Owner
// rulings G-6 / G-7 / G-10: every number and cost is the hub's (§6.6), never summed or converted here; the screen
// refuses nothing the hub allows — actions are only hidden per permission (S15), and the hub answers the rest.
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
  items: readonly { stock_item_id: string; name: string; units: readonly string[]; track_piece_count: boolean }[];
  pieces: boolean;
  price: boolean;
  onChange: (l: Line) => void;
  defaultUnit: (id: string) => string;
}) {
  const item = items.find((x) => x.stock_item_id === line.stock_item_id);
  return (
    <div className="pos-row inv__line">
      <label className="pos-field">
        <span className="pos-field__label">{t('inventory.f.item')}</span>
        <select className="pos-select" name={`item.${i}`} value={line.stock_item_id} onChange={(e) => onChange({ ...line, stock_item_id: e.target.value, unit: e.target.value === '' ? '' : defaultUnit(e.target.value) })}>
          <option value="">—</option>
          {items.map((x) => (
            <option key={x.stock_item_id} value={x.stock_item_id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label className="pos-field">
        <span className="pos-field__label">{t('inventory.f.unit')}</span>
        <select className="pos-select" name={`unit.${i}`} value={line.unit} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
          {(item?.units ?? []).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </label>
      <label className="pos-field">
        <span className="pos-field__label">{t('inventory.f.qty')}</span>
        <input className="pos-input" name={`qty.${i}`} inputMode="decimal" value={line.qty} onChange={(e) => onChange({ ...line, qty: e.target.value })} />
      </label>
      {pieces && item?.track_piece_count === true && (
        <label className="pos-field">
          <span className="pos-field__label">{t('inventory.f.pieces')}</span>
          <input className="pos-input" name={`pieces.${i}`} inputMode="numeric" value={line.pieces} onChange={(e) => onChange({ ...line, pieces: e.target.value })} />
        </label>
      )}
      {price && (
        <label className="pos-field">
          <span className="pos-field__label">{t('inventory.f.price')}</span>
          <input className="pos-input" name={`price.${i}`} inputMode="decimal" value={line.price} onChange={(e) => onChange({ ...line, price: e.target.value })} />
        </label>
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
  const aItems = view.a_items.map((a) => ({ stock_item_id: a.stock_item_id, name: a.name, units: a.units.map((u) => u.unit_name), track_piece_count: a.track_piece_count }));
  if (form.kind === 'waste') {
    const cooked = form.stage === 'cooked';
    const items = cooked ? view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, units: [c.stock_unit], track_piece_count: false })) : aItems;
    return (
      <>
        <Segmented
          label={t('inventory.f.stage')}
          options={[
            { value: 'raw', label: t('inventory.stage.raw') },
            { value: 'cooked', label: t('inventory.stage.cooked') },
          ]}
          value={form.stage}
          onChange={(stage) => onChange({ ...form, stage, line: EMPTY_LINE })}
        />
        {cooked && <p className="pos-hint">{t('inventory.waste.cooked_hint')}</p>}
        <LineFields i={0} line={form.line} items={items} pieces={false} price={false} defaultUnit={defaultUnit} onChange={(line) => onChange({ ...form, line })} />
        <div className="pos-chips" role="group" aria-label={t('inventory.f.reason')}>
          {WASTE_REASONS.map((r) => (
            <Chip key={r} {...(form.reason === r ? { tone: 'accent' as const } : {})} onClick={() => onChange({ ...form, reason: r })}>
              {t(`inventory.reason.${r}` as MessageKey)}
            </Chip>
          ))}
        </div>
        <label className="pos-field">
          <span className="pos-field__label">{t('inventory.f.note')}</span>
          <input className="pos-input" name="note" maxLength={200} value={form.note} onChange={(e) => onChange({ ...form, note: e.target.value })} />
        </label>
      </>
    );
  }
  const receive = form.kind === 'receive';
  const lineItems = receive ? aItems : aItems.filter((a) => !notPacket.has(a.stock_item_id));
  const setLine = (i: number, l: Line) => onChange({ ...form, lines: form.lines.map((x, j) => (j === i ? l : x)) });
  return (
    <>
      {form.lines.map((l, i) => (
        <div key={i} className="inv__lineblock">
          <LineFields i={i} line={l} items={lineItems} pieces={receive} price={receive} defaultUnit={defaultUnit} onChange={(x) => setLine(i, x)} />
          {form.lines.length > 1 && (
            <button type="button" className="pos-btn pos-btn--quiet" onClick={() => onChange({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>
              {t('inventory.f.remove_line')}
            </button>
          )}
        </div>
      ))}
      {form.lines.length < CHUNK && (
        <button type="button" className="pos-btn pos-btn--quiet" onClick={() => onChange({ ...form, lines: [...form.lines, EMPTY_LINE] })}>
          {t('inventory.f.add_line')}
        </button>
      )}
      {form.kind === 'receive' ? (
        <label className="pos-field">
          <span className="pos-field__label">{t('inventory.f.supplier')}</span>
          <input className="pos-input" name="supplier" maxLength={60} value={form.supplier} onChange={(e) => onChange({ ...form, supplier: e.target.value })} />
        </label>
      ) : (
        <label className="pos-field">
          <span className="pos-field__label">{t('inventory.f.from')}</span>
          <input className="pos-input" name="from" maxLength={40} value={form.from} onChange={(e) => onChange({ ...form, from: e.target.value })} />
        </label>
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

  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [large, setLarge] = useState<Large | null>(null);
  const [busy, setBusy] = useState(false);

  if (load.status === 'loading') return <main className="inv" aria-busy="true"><p className="pos-hint">{t('inventory.loading')}</p></main>;
  if (load.status === 'error') {
    const e = load.error;
    const text =
      e.kind === 'network' ? t('inventory.hub_down') : e.kind === 'api' && e.code === 'BUSINESS_DAY_NOT_FOUND' && e.details['business_day_id'] == null ? t('inventory.start_day') : errorText(e);
    return (
      <main className="inv">
        <div className="pos-banner pos-banner--warn inv__msg" role="status">
          <p>{text}</p>
        </div>
        <button type="button" className="pos-btn" onClick={() => void read()}>
          {t('inventory.retry')}
        </button>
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
    setBusy(true);
    const r = await call(commandId);
    setBusy(false);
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
    setMsg({ text: t('inventory.saved'), error: false });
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
    setMsg({ text: t('inventory.saved_open_day'), error: false });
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
      if (q === null) return setMsg({ text: t('inventory.qty_invalid'), error: true });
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
        (text) => setMsg({ text, error: true }),
      );
      if (res === null) return void read();
      const sent = new Set(chunk.map((e) => e.stock_item_id));
      for (const e of chunk) if (e.qty !== null) rememberUnit(shell.device.id, e.stock_item_id, e.qty.unit_name);
      setDraft((d) => ({ ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([id]) => !sent.has(id))) }));
    }
    setMsg({ text: t('inventory.saved'), error: false });
    void read();
  }

  const setCount = (id: string, unit: string, patch: Partial<{ text: string; unit: string; estimated: boolean }>) =>
    setDraft((d) => {
      const cur = d.counts[id] ?? { text: '', unit, estimated: false };
      return { ...d, counts: { ...d.counts, [id]: { ...cur, ...patch } } };
    });

  const countEditor = (id: string, stockUnit: string, units: readonly string[] | null) => {
    const c = draft.counts[id] ?? { text: '', unit: units === null ? stockUnit : (lastUnit(shell.device.id, id) ?? stockUnit), estimated: false };
    return (
      <div className="pos-row inv__counter">
        <input className="pos-input" name={`count.${id}`} inputMode="decimal" aria-label={t('inventory.count')} value={c.text} onChange={(e) => setCount(id, c.unit, { text: e.target.value })} />
        {units !== null && (
          <select className="pos-select" name={`count-unit.${id}`} aria-label={t('inventory.f.unit')} value={c.unit} onChange={(e) => setCount(id, c.unit, { unit: e.target.value })}>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        )}
        <Chip onClick={() => setCount(id, c.unit, { text: '0' })}>{t('inventory.count.zero')}</Chip>
        <Switch checked={c.estimated} label={t('inventory.estimated')} onChange={(estimated) => setCount(id, c.unit, { estimated })} />
      </div>
    );
  };

  const form = draft.form;
  const openMove = (kind: MoveForm['kind']) => {
    setFormMsg(null);
    setDraft((d) => ({ ...d, form: newMove(kind) }));
  };
  const setForm = (f: OpenForm) => setDraft((d) => ({ ...d, form: f }));
  const formTitle = form === null ? '' : form.kind === 'undo' ? t('inventory.action.undo') : t(`inventory.action.${form.kind}` as MessageKey);

  return (
    <main className="inv">
      <header className="inv__head">
        <h1 className="inv__day">{fill(t(v.day_state === 'open' ? 'inventory.day_open' : 'inventory.day_closed'), { date: v.business_date })}</h1>
        <div className="pos-actionbar inv__actions">
          {canReceive && (
            <button type="button" className="pos-btn pos-btn--primary" onClick={() => openMove('receive')}>
              {t('inventory.action.receive')}
            </button>
          )}
          {canReceive && (
            <button type="button" className="pos-btn" onClick={() => openMove('transfer')}>
              {t('inventory.action.transfer')}
            </button>
          )}
          {canWaste && (
            <button type="button" className="pos-btn" onClick={() => openMove('waste')}>
              {t('inventory.action.waste')}
            </button>
          )}
        </div>
      </header>
      {v.sheet !== null && <p className="pos-hint">{t('inventory.sheet_closed')}</p>}
      {v.dropped > 0 && (
        <div className="pos-banner pos-banner--warn" role="status">
          <p>{t('inventory.dropped')}</p>
        </div>
      )}
      {msg !== null && (
        <div className={`pos-banner pos-banner--${msg.error ? 'danger' : 'ok'} inv__msg`} role={msg.error ? 'alert' : 'status'}>
          <p>{msg.text}</p>
        </div>
      )}
      {canCount && (
        <div className="inv__help">
          <p className="pos-hint">{t('inventory.count.help_total')}</p>
          <p className="pos-hint">{t('inventory.count.help_keep')}</p>
          {v.day_state === 'closed' && <p className="pos-hint">{t('inventory.count.help_last_night')}</p>}
          {v.day_state === 'closed' && <p className="pos-hint">{t('inventory.count.help_morning')}</p>}
          {lastNight !== null && (
            <button type="button" className="pos-btn inv__lastnight" onClick={() => openDay(lastNight.business_day_id)}>
              {fill(t('inventory.count.last_night_day'), { date: lastNight.business_date })}
            </button>
          )}
        </div>
      )}

      <h2>{t('inventory.a_items')}</h2>
      <ul className="dv__list inv__items">
        {v.a_items.map((a) => (
          <li key={a.stock_item_id} className="dv__row inv__row" data-item={a.stock_item_id}>
            <span className="dv__main inv__name">
              <strong>{a.name}</strong>
            </span>
            <span className="dv__main inv__cost">
              <small>{costLabel(a.todays_cost)}</small>
              <b dir="ltr">{costValue(a.todays_cost)}</b>
            </span>
            <span className="dv__main inv__received">
              <small>{t('inventory.received')}</small>
              <b>{a.received_pieces > 0 ? `${qtyText(a.received, a.stock_unit)} · ${fill(t('inventory.pieces'), { n: a.received_pieces.toLocaleString('en-US') })}` : qtyText(a.received, a.stock_unit)}</b>
            </span>
            <span className="dv__main inv__transfer">
              <small>{t('inventory.transfer_in')}</small>
              <b>{qtyText(a.transfer_in, a.stock_unit)}</b>
            </span>
            <span className="dv__main inv__waste">
              <small>{t('inventory.waste')}</small>
              <b>{qtyText(a.user_waste_raw, a.stock_unit)}</b>
            </span>
            <span className="dv__main inv__counted">{countText(a.count, a.stock_unit, offset)}</span>
            {a.moves_after_count && <span className="pos-chip pos-chip--warn inv__after">{t('inventory.after_count')}</span>}
            {canCount && countEditor(a.stock_item_id, a.stock_unit, a.units.map((u) => u.unit_name))}
          </li>
        ))}
      </ul>

      {(v.cooked_items.length > 0 || v.ignored_ticked.length > 0) && <h2>{t('inventory.cooked_items')}</h2>}
      <ul className="dv__list inv__items">
        {v.cooked_items.map((c: CookedItem) => (
          <li key={c.stock_item_id} className="dv__row inv__row" data-item={c.stock_item_id}>
            <span className="dv__main inv__name">
              <strong>{fill(t('inventory.cooked_name'), { name: c.name, unit: t(`inventory.unit.${c.stock_unit}`) })}</strong>
            </span>
            <span className="dv__main inv__waste">
              <small>{t('inventory.waste')}</small>
              <b>{qtyText(c.user_waste, c.stock_unit)}</b>
            </span>
            <span className="dv__main inv__counted">{countText(c.count, c.stock_unit, offset)}</span>
            {c.moves_after_count && <span className="pos-chip pos-chip--warn inv__after">{t('inventory.after_count')}</span>}
            {canCount && countEditor(c.stock_item_id, c.stock_unit, null)}
          </li>
        ))}
      </ul>
      {v.ignored_ticked.map((x) => (
        <p key={x.stock_item_id} className="pos-hint">
          {fill(t(`inventory.ignored.${x.reason}`), { name: x.name })}
        </p>
      ))}
      {canCount && (
        <button type="button" className="pos-btn pos-btn--primary" disabled={busy} onClick={() => void saveCounts()}>
          {t('inventory.count.save')}
        </button>
      )}

      {v.my_entries.length > 0 && (
        <section className="inv__mine">
          <h2>{t('inventory.my_entries')}</h2>
          <ul className="dv__list">
            {v.my_entries.map((e) => (
              <li key={e.event_id} className="dv__row inv__entry">
                <span className="dv__main inv__summary">{e.summary}</span>
                {e.reversible && (
                  <button type="button" className="pos-btn pos-btn--quiet" onClick={() => setForm({ kind: 'undo', event_id: e.event_id, entry_type: e.type, summary: e.summary, note: '', correct: null })}>
                    {t('inventory.action.undo')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <CloseSection view={v} inventory={api} onChanged={() => void read()} onOpenDay={openDay} />

      {form !== null && (
        <Dialog
          title={formTitle}
          onClose={closeForm}
          footer={
            <>
              <button type="button" className="pos-btn" onClick={closeForm}>
                {t('common.cancel')}
              </button>
              <button type="button" className="pos-btn pos-btn--primary" disabled={busy} onClick={() => void (form.kind === 'undo' ? submitUndo(form, new Set()) : submitMove(form, new Set()))}>
                {form.kind === 'undo' ? t('inventory.undo.confirm') : t('inventory.save')}
              </button>
            </>
          }
        >
          {form.kind === 'undo' ? (
            <>
              <p className="inv__summary">{form.summary}</p>
              <label className="pos-field">
                <span className="pos-field__label">{t('inventory.undo.note')}</span>
                <input className="pos-input" name="undo-note" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </label>
              {form.correct === null ? (
                MOVE_OF_ENTRY[form.entry_type] !== undefined && (
                  <button type="button" className="pos-btn" onClick={() => setForm({ ...form, correct: newMove(MOVE_OF_ENTRY[form.entry_type]!) })}>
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
          {formMsg !== null && (
            <div className="pos-banner pos-banner--danger inv__msg" role="alert">
              <p>{formMsg}</p>
            </div>
          )}
        </Dialog>
      )}
      {large !== null && (
        <ConfirmDialog
          title={t('inventory.large.title')}
          body={fill(t('inventory.large.body'), { qty: qtyText(large.qty_stock_units, unitOf(large.stock_item_id)), max: qtyText(large.max_seen, unitOf(large.stock_item_id)) })}
          confirmLabel={t('inventory.large.confirm')}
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
