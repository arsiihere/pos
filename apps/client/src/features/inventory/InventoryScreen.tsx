import type { InventoryDayResponse, InventoryReplacement, ReceiveGoodsRequest, RecordCountRequest, RecordWasteRequest } from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { Chip } from '../../components/Chip';
import { ConfirmDialog, Dialog } from '../../components/Dialog';
import { Segmented } from '../../components/Segmented';
import { Switch } from '../../components/Switch';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { parseRupees } from '../owner/money';
import { useShell } from '../staff/shell/hooks';
import { inventoryApi, type InventoryApi } from './api';
import { draftKey, EMPTY_DRAFT, lastUnit, loadDraft, rememberUnit, saveDraft, type Draft, type Line, type MoveForm, type OpenForm, type UndoForm } from './draft';
import { costLabel, costValue, errorText, parseQty, qtyText, WASTE_REASONS } from './qty';

// 08 v1.4 Part D §8.1 (device screen "Inventory", 05a screen key `inventory`, D-1; works in the 05b staff tablet), S9,
// S10, S11, S14, S18, S19, §6.1–§6.6 with the v1.0.1 patch: Dp-4 (a cooked waste after its count = waste + recount on
// that day, one action), Dp-6 / Dp-21 (count help texts), Dp-12 (the screen always sends `business_day_id`). Owner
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
  return { kind, stage: 'raw', line: EMPTY_LINE, reason: null, note: '', recount: '' };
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
      if (item?.track_piece_count === true && l.pieces.trim() !== '') {
        const pieces = parseQty(l.pieces);
        if (pieces === null || pieces.qty_den !== 1) return { ok: false, error: t('inventory.qty_invalid') };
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

function MoveFields({ form, view, onChange, defaultUnit }: { form: MoveForm; view: InventoryDayResponse; onChange: (f: MoveForm) => void; defaultUnit: (id: string) => string }) {
  const aItems = view.a_items.map((a) => ({ stock_item_id: a.stock_item_id, name: a.name, units: a.units.map((u) => u.unit_name), track_piece_count: a.track_piece_count }));
  if (form.kind === 'waste') {
    const cooked = form.stage === 'cooked';
    const items = cooked ? view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, units: [c.stock_unit], track_piece_count: false })) : aItems;
    const counted = cooked ? view.cooked_items.find((c) => c.stock_item_id === form.line.stock_item_id && c.count !== null && c.count.qty_stock_units !== null) : undefined;
    return (
      <>
        <Segmented
          label={t('inventory.f.stage')}
          options={[
            { value: 'raw', label: t('inventory.stage.raw') },
            { value: 'cooked', label: t('inventory.stage.cooked') },
          ]}
          value={form.stage}
          onChange={(stage) => onChange({ ...form, stage, line: EMPTY_LINE, recount: '' })}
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
        {counted?.count != null && counted.count.qty_stock_units !== null && (
          <label className="pos-field">
            <span className="pos-field__label">{t('inventory.waste.recount')}</span>
            <span className="pos-field__help">{fill(t('inventory.waste.recount_help'), { qty: qtyText(counted.count.qty_stock_units, counted.stock_unit) })}</span>
            <input className="pos-input" name="recount" inputMode="decimal" value={form.recount} onChange={(e) => onChange({ ...form, recount: e.target.value })} />
          </label>
        )}
      </>
    );
  }
  const receive = form.kind === 'receive';
  const setLine = (i: number, l: Line) => onChange({ ...form, lines: form.lines.map((x, j) => (j === i ? l : x)) });
  return (
    <>
      {form.lines.map((l, i) => (
        <div key={i} className="inv__lineblock">
          <LineFields i={i} line={l} items={aItems} pieces={receive} price={receive} defaultUnit={defaultUnit} onChange={(x) => setLine(i, x)} />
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

  const defaultUnit = (id: string): string => {
    const a = v.a_items.find((x) => x.stock_item_id === id);
    if (a === undefined) return v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';
    const names = a.units.map((u) => u.unit_name);
    const last = lastUnit(shell.device.id, id);
    if (last !== null && names.includes(last)) return last;
    if (a.must_weigh_on_receipt && names.includes('kg')) return 'kg';
    return a.stock_unit;
  };
  const unitOf = (id: string): string => v.a_items.find((x) => x.stock_item_id === id)?.stock_unit ?? v.cooked_items.find((x) => x.stock_item_id === id)?.stock_unit ?? '';

  /** One hub call; S19 large quantity → "sure?" then `again` with that item confirmed. */
  async function send<T>(call: () => Promise<HubResult<T>>, again: (id: string) => void, onError: (text: string) => void = setFormMsg): Promise<T | null> {
    setBusy(true);
    const r = await call();
    setBusy(false);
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
  const done = (text: string = t('inventory.saved'), error = false) => {
    setFormMsg(null);
    setDraft((d) => ({ ...d, form: null }));
    setMsg({ text, error });
    void read();
  };

  async function submitMove(f: MoveForm, confirm: Set<string>): Promise<void> {
    setFormMsg(null);
    const again = (id: string) => void submitMove(f, new Set([...confirm, id]));
    if (f.kind === 'waste') {
      const w = buildWaste(f, confirm);
      if (!w.ok) return setFormMsg(w.error);
      const cooked = f.stage === 'cooked';
      const c = cooked ? v.cooked_items.find((x) => x.stock_item_id === f.line.stock_item_id) : undefined;
      const needsRecount = c?.count != null && c.count.qty_stock_units !== null;
      const recount = needsRecount ? parseQty(f.recount) : null;
      if (needsRecount && recount === null) return setFormMsg(t('inventory.qty_invalid'));
      // Dp-4: a cooked waste names the day the screen shows (the count's day), so waste and recount land together
      const payload: RecordWasteRequest = cooked ? { ...w.payload, business_day_id: dayIdNow } : w.payload;
      const res = await send(() => api.waste(payload), again);
      if (res === null) return;
      if (f.stage === 'raw') rememberUnit(shell.device.id, f.line.stock_item_id, f.line.unit);
      if (c !== undefined && recount !== null) {
        const entry = { stock_item_id: c.stock_item_id, qty: { unit_name: c.stock_unit, ...recount }, is_estimated: false };
        const r = await api.count({ business_day_id: dayIdNow, entries: [entry] });
        if (!r.ok) {
          // the waste is in; the recount stays typed in the count list (Save counts sends it, with its own "sure?")
          setDraft((d) => ({ ...d, counts: { ...d.counts, [c.stock_item_id]: { text: f.recount, unit: c.stock_unit, estimated: false } } }));
          return done(errorText(r.error), true);
        }
      }
      return done();
    }
    const lines = buildLines(f.lines, v, f.kind === 'receive', confirm);
    if (!lines.ok) return setFormMsg(lines.error);
    const res =
      f.kind === 'receive'
        ? await send(() => api.receive(f.supplier.trim() === '' ? { lines: lines.payload } : { supplier_name_freetext: f.supplier, lines: lines.payload }), again)
        : await send(() => api.transfer({ from_label: f.from, lines: lines.payload }), again);
    if (res === null) return;
    for (const l of f.lines) rememberUnit(shell.device.id, l.stock_item_id, l.unit);
    done();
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
    const res = await send(
      () => api.reverse(replacement === undefined ? { event_id: f.event_id, note: f.note } : { event_id: f.event_id, note: f.note, replacement }),
      (id) => void submitUndo(f, new Set([...confirm, id])),
    );
    if (res !== null) done();
  }

  // S9 / Dp-12: the typed counts (blank = not sent), in the screen's order, always with the day the screen shows
  async function saveCounts(confirm: Set<string>): Promise<void> {
    setMsg(null);
    const rows: { id: string; unit: string }[] = [...v.a_items.map((a) => ({ id: a.stock_item_id, unit: a.stock_unit })), ...v.cooked_items.map((c) => ({ id: c.stock_item_id, unit: c.stock_unit }))];
    const entries: RecordCountRequest['entries'] = [];
    for (const r of rows) {
      const c = draft.counts[r.id];
      if (c === undefined || c.text.trim() === '') continue;
      const q = parseQty(c.text);
      if (q === null) return setMsg({ text: t('inventory.qty_invalid'), error: true });
      const e: RecordCountRequest['entries'][number] = { stock_item_id: r.id, qty: { unit_name: c.unit || r.unit, ...q }, is_estimated: c.estimated };
      if (confirm.has(r.id)) e.confirm_large = true;
      entries.push(e);
    }
    if (entries.length === 0) return;
    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK);
      const res = await send(
        () => api.count({ business_day_id: dayIdNow, entries: chunk }),
        (id) => void saveCounts(new Set([...confirm, id])),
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
        </div>
      )}

      <h2>{t('inventory.a_items')}</h2>
      <ul className="pos-list inv__items">
        {v.a_items.map((a) => (
          <li key={a.stock_item_id} className="inv__row" data-item={a.stock_item_id}>
            <span className="inv__name">{a.name}</span>
            <span className="inv__cost">
              <span>{costLabel(a.todays_cost)}</span>
              <b dir="ltr">{costValue(a.todays_cost)}</b>
            </span>
            <span className="inv__received">
              <span>{t('inventory.received')}</span>
              <b>{a.received_pieces > 0 ? `${qtyText(a.received, a.stock_unit)} · ${fill(t('inventory.pieces'), { n: a.received_pieces.toLocaleString('en-US') })}` : qtyText(a.received, a.stock_unit)}</b>
            </span>
            <span className="inv__transfer">
              <span>{t('inventory.transfer_in')}</span>
              <b>{qtyText(a.transfer_in, a.stock_unit)}</b>
            </span>
            <span className="inv__waste">
              <span>{t('inventory.waste')}</span>
              <b>{qtyText(a.user_waste_raw, a.stock_unit)}</b>
            </span>
            <span className="inv__counted">{countText(a.count, a.stock_unit, offset)}</span>
            {a.moves_after_count && <span className="pos-chip pos-chip--warn inv__after">{t('inventory.after_count')}</span>}
            {canCount && countEditor(a.stock_item_id, a.stock_unit, a.units.map((u) => u.unit_name))}
          </li>
        ))}
      </ul>

      {(v.cooked_items.length > 0 || v.ignored_ticked.length > 0) && <h2>{t('inventory.cooked_items')}</h2>}
      <ul className="pos-list inv__items">
        {v.cooked_items.map((c: CookedItem) => (
          <li key={c.stock_item_id} className="inv__row" data-item={c.stock_item_id}>
            <span className="inv__name">{fill(t('inventory.cooked_name'), { name: c.name, unit: t(`inventory.unit.${c.stock_unit}`) })}</span>
            <span className="inv__waste">
              <span>{t('inventory.waste')}</span>
              <b>{qtyText(c.user_waste, c.stock_unit)}</b>
            </span>
            <span className="inv__counted">{countText(c.count, c.stock_unit, offset)}</span>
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
        <button type="button" className="pos-btn pos-btn--primary" disabled={busy} onClick={() => void saveCounts(new Set())}>
          {t('inventory.count.save')}
        </button>
      )}

      {v.my_entries.length > 0 && (
        <section className="inv__mine">
          <h2>{t('inventory.my_entries')}</h2>
          <ul className="pos-list">
            {v.my_entries.map((e) => (
              <li key={e.event_id} className="inv__entry">
                <span className="inv__summary">{e.summary}</span>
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
                <MoveFields form={form.correct} view={v} defaultUnit={defaultUnit} onChange={(correct) => setForm({ ...form, correct })} />
              )}
            </>
          ) : (
            <MoveFields form={form} view={v} defaultUnit={defaultUnit} onChange={setForm} />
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
