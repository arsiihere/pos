import type { BranchConfig, CloseDailySheetPayload, CloseDailySheetResult, DailySheetItem, DailySheetResponse, DailySheetsResponse, InventoryDayResponse, RecordCountRequest, RecordWasteRequest } from '@pos/events';
import { useCallback, useMemo, useState } from 'react';
import type { HubError, HubResult } from '../../../api/hub-admin';
import { newUlid } from '../../../app/ulid';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { UNRELIABLE_BELOW_BP } from '@pos/domain';
import { timeText } from '../../alerts/labels';
import { Ico } from '../../alerts/ui';
import { money } from '../../staff/orders/money';
import { useShell } from '../../staff/shell/hooks';
import type { InventoryApi } from '../api';
import { draftKey, loadPending, savePending } from '../draft';
import { Field, FormDialog, LargeDialog, ReasonChips, SendButton, StateLine, Toggle } from '../parts';
import { errorText, parseQty, qtyText } from '../qty';
import { closeApi, type CloseApi } from './api';
import { sharedReasons, type UnreliableReason } from './reasons';
import { closeDraftKey, EMPTY_CLOSE_DRAFT, loadCloseDraft, saveCloseDraft, type CloseDraft, type Leftover } from './draft';

// 08 v1.4 Part D §8.2 (Close, on the Inventory screen, `close-daily-sheet` holders), §6.7 – §6.9, S13, S14, S18, with
// the v1.0.1 patch: Dp-4 (the cooked-leftover prompt = RecordWaste { stage: cooked, business_day_id: D } then
// RecordCount { business_day_id: D, qty = count − wasted } as one screen action, the recount computed, never typed),
// Dp-7 (no re-close, no note: an out-of-date mark only as the wire gives it), Dp-9 (no hub admin report pages: the
// Close section lists the last 14 sheets and opens one, for `close-daily-sheet` or `view-reports` holders), Dp-10 /
// G-11 (unknown day), Dp-17 ("Staff meal (voided)"). G-16 (a): "costs from the first close" is 08d-3's. Owner rulings
// G-7 / G-10: the hub's numbers are shown as sent, in the row's `stock_unit`, never summed or converted. §6 command_id
// idempotency: one id per sent payload, kept on the device (beside the draft) until a definite answer.
// ⚠️ 08 v1.4.4 §8.3 (08e S-1a): the design, in the Pulse staff kit (S1a-1, S1a-8 – S1a-11); requests and rules unchanged.

type Large = { stock_item_id: string; qty_stock_units: number; max_seen: number; retry: () => void };
type Frac = { qty_num: number; qty_den: number };
type Sent = NonNullable<Leftover['sent']>;
type ListState = { status: 'hidden' } | { status: 'loading' } | { status: 'ready'; sheets: DailySheetsResponse['sheets'] };

/** Dp-9: the Close section lists the last 14 sheets (the hub's default; newest first, never more than 14). */
const LIST_MAX = 14;

/**
 * Dp-4: the recount after a cooked leftover is thrown away = the count − the waste, in the cooked item's stock unit
 * (the typed waste kept exact: "2.5" → 25 / 10, so the recount is (count × 10 − 25) / 10). More than the count (or
 * past a safe integer) → null.
 */
export function recountQty(count: number, wasted: Frac): Frac | null {
  const num = BigInt(count) * BigInt(wasted.qty_den) - BigInt(wasted.qty_num);
  if (num < 0n || num > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { qty_num: Number(num), qty_den: wasted.qty_den };
}

/**
 * Dp-4 (never count a leftover twice): a cooked leftover is thrown away in whole stock units only, so the recount
 * (count − wasted) is exact. "4" or "4.0" → 4; "2.5" (or anything not a whole number) → null.
 */
export function wholeUnits(q: Frac): number | null {
  return q.qty_num % q.qty_den === 0 ? q.qty_num / q.qty_den : null;
}

const unitName = (unit: string): string => (unit === 'piece' || unit === 'g' || unit === 'ml' ? t(`inventory.unit.${unit}`) : unit);

/** a typed quantity back as text: 115 / 10 pieces → "11.5 pieces" (the den is a power of ten, ../qty.ts parseQty) */
function fracText(q: Frac, unit: string): string {
  if (q.qty_den === 1) return qtyText(q.qty_num, unit);
  const digits = String(q.qty_den).length - 1;
  const part = String(q.qty_num % q.qty_den).padStart(digits, '0');
  // S1a-6 shows whole stock units in kg / L; a fraction (an older draft) stays in the stock unit
  return `${Math.floor(q.qty_num / q.qty_den).toLocaleString('en-US')}.${part} ${unitName(unit)}`;
}

/** "+850 g", "−300 g", "0 g" */
function signedQty(n: number, unit: string): string {
  if (n > 0) return `+${qtyText(n, unit)}`;
  if (n < 0) return `−${qtyText(-n, unit)}`;
  return qtyText(0, unit);
}

/** a figure that may be below zero (used, when more is left than came in): "−300 g" */
const signedPlain = (n: number, unit: string): string => (n < 0 ? signedQty(n, unit) : qtyText(n, unit));

/** basis points as a percent, integer arithmetic: 476 → "+4.76%", −125 → "−1.25%" */
function pctText(bp: number): string {
  const sign = bp > 0 ? '+' : bp < 0 ? '−' : '';
  const a = Math.abs(bp);
  return `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}%`;
}

/** S18: the sheet's frozen value labelled by its `unit_cost_source` ("Rs 620 at today's cost" / "at menu cost") */
function valueText(it: DailySheetItem): string {
  if (it.unit_cost_source === null) return t('inventory.sheet.no_cost');
  if (it.variance_value_minor === null) return t('inventory.sheet.none');
  const minor = Number(it.variance_value_minor);
  const shown = Number.isSafeInteger(minor) ? money(minor) : `Rs ${it.variance_value_minor}`;
  return fill(t(it.unit_cost_source === 'menu' ? 'inventory.sheet.at_menu_cost' : 'inventory.sheet.at_todays_cost'), { money: shown });
}

/** the item names in the branch config snapshot the shell holds (01a A-3 `inventory.items[].name`): an older sheet's item */
function snapshotNames(snapshot: BranchConfig | null): ReadonlyMap<string, string> {
  const inv = snapshot?.inventory;
  const items = inv !== null && typeof inv === 'object' ? (inv as { items?: unknown }).items : undefined;
  const out = new Map<string, string>();
  if (!Array.isArray(items)) return out;
  for (const x of items as unknown[]) {
    if (x === null || typeof x !== 'object') continue;
    const { stock_item_id: id, name } = x as { stock_item_id?: unknown; name?: unknown };
    if (typeof id === 'string' && typeof name === 'string') out.set(id, name);
  }
  return out;
}

function Figure({ cls, label, value }: { cls: string; label: string; value: string }) {
  return (
    <span className={`inv__fig ${cls}`}>
      <small>{label}</small>
      <b>{value}</b>
    </span>
  );
}

const FLAG_TONE = { over: 'danger', under: 'info', ok: 'ok', unreliable: 'warn' } as const;

/** S1a-10: the hub's four counts of the sheet */
function FlagTiles({ sum }: { sum: CloseDailySheetResult['flag_summary'] }) {
  return (
    <div className="inv__tiles">
      {(['over', 'under', 'ok', 'unreliable'] as const).map((k) => (
        <span key={k} className={`inv__tile c-${FLAG_TONE[k]}`} data-tile={k}>
          <small>{t(`inventory.sheet.flag.${k}`)}</small>
          <b>{sum[k]}</b>
        </span>
      ))}
    </div>
  );
}

/** S1a-11: the coverage percent, rounded down (94.99 → 94: never "95" while more is needed) */
const wholePct = (bp: number): string => String(Math.floor(bp / 100));

/** S1a-11: a reason every row carries, once, with what to do */
function sharedText(r: UnreliableReason, coverageBp: number | null): string {
  if (r !== 'coverage') return t(`inventory.shared.${r}` as MessageKey);
  const need = wholePct(UNRELIABLE_BELOW_BP);
  return coverageBp === null ? fill(t('inventory.shared.coverage_unknown'), { need }) : fill(t('inventory.shared.coverage'), { pct: wholePct(coverageBp), need });
}

/**
 * S13 per A-item: the list flag, `variance_flag` beside the reasons, every figure in the row's unit, the value by source.
 * ⚠️ 08 v1.4.4 S1a-10 / S1a-11: the hub's counts on top; a reason every row carries is said once, above the rows.
 */
function SheetItems({ items, sum, coverageBp, nameOf }: { items: readonly DailySheetItem[]; sum: CloseDailySheetResult['flag_summary'] | null; coverageBp: number | null; nameOf: (id: string) => string }) {
  const dash = t('inventory.sheet.none');
  const shared = sharedReasons(items);
  return (
    <>
      {sum !== null && <FlagTiles sum={sum} />}
      {shared.length > 0 && (
        <div className="msg c-warn inv__shared" role="status">
          <Ico name="warn" />
          <span>
            <b>{t('inventory.shared.title')}</b>
            {shared.map((r) => (
              <span key={r} className="inv__sharedline" data-shared={r}>
                {sharedText(r, coverageBp)}
              </span>
            ))}
          </span>
        </div>
      )}
      <ul className="inv__items">
        {items.map((it) => {
          const u = it.stock_unit;
          const variance = it.variance_qty === null ? dash : it.variance_bp === null ? signedQty(it.variance_qty, u) : `${signedQty(it.variance_qty, u)} · ${pctText(it.variance_bp)}`;
          const own = it.unreliable_reasons.filter((r) => !shared.includes(r));
          const chip = shared.length === 0 || own.length > 0;
          return (
            <li key={it.stock_item_id} className="card inv__sheetrow" data-sheet-item={it.stock_item_id}>
              <div className="inv__top">
                <strong className="inv__name" dir="auto">
                  {nameOf(it.stock_item_id)}
                </strong>
                {chip && <span className={`st inv__flag c-${FLAG_TONE[it.flag]}`}>{t(`inventory.sheet.flag.${it.flag}`)}</span>}
                <span className="inv__vflag">{it.variance_flag === null ? t('inventory.sheet.no_flag') : t(`inventory.sheet.flag.${it.variance_flag}`)}</span>
                <span className="inv__diff">
                  <Figure cls="inv__variance" label={t('inventory.sheet.variance')} value={variance} />
                  <span className="inv__value">
                    <b dir="ltr">{valueText(it)}</b>
                  </span>
                </span>
              </div>
              {own.length > 0 && (
                <ul className="inv__reasons">
                  {own.map((r) => (
                    <li key={r} className="inv__reason">
                      {r === 'sales_after_count' ? fill(t('inventory.why.sales_after_count'), { qty: qtyText(it.sold_after_count_qty, u), name: nameOf(it.stock_item_id) }) : t(`inventory.why.${r}` as MessageKey)}
                    </li>
                  ))}
                </ul>
              )}
              <div className="inv__figs inv__figs--sheet">
                <Figure cls="inv__opening" label={t('inventory.sheet.opening')} value={it.opening === null ? dash : qtyText(it.opening, u)} />
                <Figure cls="inv__received" label={t('inventory.received')} value={qtyText(it.received, u)} />
                <Figure cls="inv__transfer" label={t('inventory.transfer_in')} value={qtyText(it.transfer_in, u)} />
                <Figure cls="inv__waste" label={t('inventory.waste')} value={qtyText(it.user_waste, u)} />
                <Figure cls="inv__closing" label={t('inventory.sheet.closing')} value={qtyText(it.closing, u)} />
                <Figure cls="inv__actual" label={t('inventory.sheet.actual')} value={it.actual_usage === null ? dash : signedPlain(it.actual_usage, u)} />
                <Figure cls="inv__theoretical" label={t('inventory.sheet.theoretical')} value={qtyText(it.theoretical_usage, u)} />
                <Figure cls="inv__sold" label={t('inventory.sheet.sold')} value={qtyText(it.sold, u)} />
                <Figure cls="inv__comp" label={t('inventory.sheet.comp')} value={qtyText(it.comp, u)} />
                <Figure cls="inv__voidwaste" label={t('inventory.sheet.void_waste')} value={qtyText(it.void_waste, u)} />
                <Figure cls="inv__staffmeal" label={t('inventory.sheet.staff_meal')} value={qtyText(it.staff_meal, u)} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * `onOpenDay`: the Inventory screen shows another day by its id (G-18 (a): last night's day, `closable_day`), so the
 * Close section is that day's.
 */
export function CloseSection({
  view: v,
  inventory,
  onChanged,
  onOpenDay = () => {},
  api: given,
  busy: otherBusy = false,
  onBusy = () => {},
}: {
  view: InventoryDayResponse;
  inventory: Pick<InventoryApi, 'waste' | 'count'>;
  onChanged: () => void;
  onOpenDay?: (businessDayId: string) => void;
  api?: CloseApi;
  /** S1a-8: the screen is sending; and tell it when this section is */
  busy?: boolean;
  onBusy?: (v: boolean) => void;
}) {
  const shell = useShell();
  const api = useMemo(() => given ?? closeApi(shell.api), [given, shell.api]);
  const perm = shell.permissions;
  const canClose = perm.allowed('close-daily-sheet');
  // Dp-9 / §6.8: `close-daily-sheet` or `view-reports` (the hub also takes a view-reports `requires_approval`)
  const canList = canClose || perm.allowed('view-reports') || perm.requiresApproval('view-reports');
  // Dp-4: the leftover is a cooked waste and a recount: their two keys too
  const canLeftover = canClose && perm.allowed('record-waste') && perm.allowed('count-inventory');
  const offset = shell.clock.utcOffsetMs;
  const dayId = v.business_day_id;
  const key = closeDraftKey(draftKey(shell.meta.branchId, dayId, shell.me?.staff_id ?? ''));

  const [draftState, setDraftState] = useState<{ key: string; d: CloseDraft } | null>(null);
  if (draftState === null || draftState.key !== key) setDraftState({ key, d: loadCloseDraft(key) });
  const draft = draftState !== null && draftState.key === key ? draftState.d : EMPTY_CLOSE_DRAFT;
  const setDraft = useCallback(
    (fn: (d: CloseDraft) => CloseDraft) =>
      setDraftState((s) => {
        if (s === null) return s;
        const d = fn(s.d);
        saveCloseDraft(s.key, d);
        return { key: s.key, d };
      }),
    [],
  );

  const [result, setResult] = useState<CloseDailySheetResult | null>(null);
  const [closeMsg, setCloseMsg] = useState<string | null>(null);
  const [leftoverMsg, setLeftoverMsg] = useState<string | null>(null);
  const [cancelWarn, setCancelWarn] = useState(false);
  const [refused, setRefused] = useState<{ day: string; ids: readonly string[] }>({ day: '', ids: [] });
  const [large, setLarge] = useState<Large | null>(null);
  // S1a-8: which button is sending ("Saving…"); every send button of the page is off meanwhile
  const [busyAt, setBusyAt] = useState<'close' | 'leftover' | null>(null);
  const busy = busyAt !== null || otherBusy;
  // S1a-11: `coverage_bp` of the sheet just closed (it is in the detail, not in the close reply)
  const [closedCoverage, setClosedCoverage] = useState<{ event_id: string; bp: number | null } | null>(null);
  const [list, setList] = useState<ListState>({ status: 'hidden' });
  const [detail, setDetail] = useState<DailySheetResponse | null>(null);
  const [sheetsMsg, setSheetsMsg] = useState<string | null>(null);

  if (!canClose && !canList) return null;

  const names = snapshotNames(shell.config.snapshot());
  const cookedOf = (id: string) => v.cooked_items.find((c) => c.stock_item_id === id);
  const nameOf = (id: string): string => {
    const a = v.a_items.find((x) => x.stock_item_id === id);
    if (a !== undefined) return a.name;
    const c = cookedOf(id);
    if (c !== undefined) return fill(t('inventory.cooked_name'), { name: c.name, unit: t(`inventory.unit.${c.stock_unit}`) });
    return names.get(id) ?? id;
  };
  const namesOf = (ids: unknown): string => (Array.isArray(ids) ? ids.map((x) => nameOf(String(x))).join(', ') : '');

  const forget = (pk: string) => {
    const p = loadPending(key);
    if (p[pk] === undefined) return;
    savePending(key, Object.fromEntries(Object.entries(p).filter(([k]) => k !== pk)));
  };
  /**
   * One hub call (../InventoryScreen.tsx `send`): the command_id kept for this exact payload when its answer was lost,
   * else a new one, kept until a definite answer (2xx or a refusal); `keep`: the caller forgets it (Dp-4's pair).
   */
  async function send<T>(pk: string, call: (commandId: string) => Promise<HubResult<T>>, keep = false): Promise<HubResult<T>> {
    const pending = loadPending(key);
    let commandId = pending[pk];
    if (commandId === undefined) {
      commandId = newUlid();
      savePending(key, { ...pending, [pk]: commandId });
    }
    setBusyAt(pk.startsWith('close:') ? 'close' : 'leftover');
    onBusy(true);
    const r = await call(commandId);
    setBusyAt(null);
    onBusy(false);
    if (!keep && (r.ok || r.error.kind !== 'network')) forget(pk);
    return r;
  }
  const aborted = (e: HubError) => e.kind === 'network' && e.aborted === true;

  /** §6.7 / §6.9 / §9 refusals by name; G-11: no day at all → a clear line */
  function closeErrorText(e: HubError): string {
    if (e.kind !== 'api') return errorText(e);
    const d = e.details;
    switch (e.code) {
      case 'INVENTORY_COUNT_MISSING':
        return fill(t('inventory.close.err.count_missing'), { names: namesOf(d['stock_item_ids']) });
      case 'INVENTORY_MOVES_AFTER_COUNT':
        return fill(t('inventory.close.err.moves_after_count'), { names: namesOf(d['stock_item_ids']) });
      case 'INVENTORY_DAY_NOT_ALLOWED':
        if (d['reason'] === 'not_closed') return t('inventory.close.err.not_closed');
        if (d['reason'] === 'has_sheet') return t('inventory.close.err.has_sheet');
        if (d['reason'] === 'later_sheet') return t('inventory.close.err.later_sheet');
        return errorText(e);
      case 'BUSINESS_DAY_NOT_FOUND':
        return d['business_day_id'] == null ? t('inventory.close.err.no_day') : errorText(e);
      case 'INVENTORY_SHEET_NOT_FOUND':
        return t('inventory.close.err.sheet_not_found');
      default:
        return errorText(e);
    }
  }

  // ------------------------------------------------------------------------------------------------ §6.7 close
  // §8.2: a closed day without a sheet (Dp-7: an out-of-date day is not closed again in the pilot)
  const closable = canClose && v.day_state === 'closed' && v.sheet === null && result === null;
  const everyItem = [...v.a_items, ...v.cooked_items];
  const missing = everyItem.filter((x) => x.count === null || x.count.qty_stock_units === null).map((x) => x.stock_item_id);
  const after = everyItem.filter((x) => x.moves_after_count).map((x) => x.stock_item_id);
  // Dp-4: a cooked item cannot be confirmed — "Close without a recount" only when a raw (A-) item is among them
  const isRaw = (id: string) => v.a_items.some((a) => a.stock_item_id === id);
  const refusedAfter = refused.day === dayId ? refused.ids : [];
  const offerConfirm = after.some(isRaw) || refusedAfter.some(isRaw);

  async function submitClose(): Promise<void> {
    setCloseMsg(null);
    // Dp-7: the day and the S14 confirm only — no `supersedes`, no `note`
    const p: CloseDailySheetPayload = offerConfirm && draft.confirmAfter ? { business_day_id: dayId, confirm_moves_after_count: true } : { business_day_id: dayId };
    const r = await send(`close:${JSON.stringify(p)}`, (id) => api.close(p, id));
    if (r.ok) {
      setResult(r.data);
      setDraft((d) => ({ ...d, confirmAfter: false }));
      if (list.status !== 'hidden') setList({ status: 'hidden' });
      onChanged();
      if (sharedReasons(r.data.items).includes('coverage')) {
        const d = await api.sheet(r.data.business_day_id);
        if (d.ok) setClosedCoverage({ event_id: r.data.event_id, bp: d.data.sheet.coverage_bp });
      }
      return;
    }
    if (r.error.kind === 'api' && r.error.code === 'INVENTORY_MOVES_AFTER_COUNT') {
      const ids = r.error.details['stock_item_ids'];
      setRefused({ day: dayId, ids: Array.isArray(ids) ? ids.map(String) : [] });
    }
    if (!aborted(r.error)) setCloseMsg(closeErrorText(r.error));
    // Dp-7: the day has a sheet now (or a later day has one): read the day again, so Close goes away
    if (r.error.kind === 'api' && r.error.code === 'INVENTORY_DAY_NOT_ALLOWED' && (r.error.details['reason'] === 'has_sheet' || r.error.details['reason'] === 'later_sheet')) onChanged();
  }

  // --------------------------------------------------------------------------------------- Dp-4 leftover prompt
  const leftover = draft.leftover;
  const setLeftover = (f: Leftover | null) => setDraft((d) => ({ ...d, leftover: f }));
  const leftoverPreview = (f: Leftover): string | null => {
    if (f.sent !== null) {
      const q = f.sent.count.entries[0]?.qty;
      return q === null || q === undefined ? null : fracText({ qty_num: q.qty_num, qty_den: q.qty_den ?? 1 }, q.unit_name);
    }
    const c = cookedOf(f.stock_item_id);
    const q = parseQty(f.qty);
    const whole = q === null ? null : wholeUnits(q);
    if (c === undefined || c.count === null || c.count.qty_stock_units === null || whole === null) return null;
    const rc = recountQty(c.count.qty_stock_units, { qty_num: whole, qty_den: 1 });
    return rc === null ? null : fracText(rc, c.stock_unit);
  };

  async function submitLeftover(f: Leftover): Promise<void> {
    setLeftoverMsg(null);
    let sent = f.sent;
    if (sent === null) {
      const c = cookedOf(f.stock_item_id);
      if (c === undefined || c.count === null || c.count.qty_stock_units === null) return setLeftoverMsg(t('inventory.err.validation'));
      const typed = parseQty(f.qty);
      if (typed === null || typed.qty_num === 0) return setLeftoverMsg(t('inventory.qty_invalid'));
      const whole = wholeUnits(typed);
      if (whole === null) return setLeftoverMsg(fill(t('inventory.leftover.whole_only'), { unit: t(`inventory.unit.${c.stock_unit}`) }));
      const q: Frac = { qty_num: whole, qty_den: 1 };
      if (f.reason === null) return setLeftoverMsg(t('inventory.err.validation'));
      const rc = recountQty(c.count.qty_stock_units, q);
      if (rc === null) return setLeftoverMsg(fill(t('inventory.leftover.more_than_count'), { qty: qtyText(c.count.qty_stock_units, c.stock_unit) }));
      const waste: RecordWasteRequest = { stage: 'cooked', business_day_id: dayId, stock_item_id: c.stock_item_id, unit_name: c.stock_unit, qty_num: q.qty_num, qty_den: q.qty_den, reason: f.reason };
      if (f.note !== '' || f.reason === 'other') waste.note = f.note;
      const count: RecordCountRequest = { business_day_id: dayId, entries: [{ stock_item_id: c.stock_item_id, qty: { unit_name: c.stock_unit, ...rc }, is_estimated: c.count.is_estimated }] };
      const frozen: Sent = { waste, count };
      sent = frozen;
      setDraft((d) => ({ ...d, leftover: { ...f, sent: frozen } }));
    }
    await runLeftover(f, sent);
  }

  /** Dp-4: the waste, then the recount, as one action; both ids kept until both are answered */
  async function runLeftover(f: Leftover, sent: Sent): Promise<void> {
    const wk = `waste:${JSON.stringify(sent.waste)}`;
    const ck = `count:${JSON.stringify(sent.count)}`;
    const again = (next: Sent) => () => {
      setDraft((d) => ({ ...d, leftover: { ...(d.leftover ?? f), sent: next } }));
      void runLeftover(f, next);
    };
    const w = await send(wk, (id) => inventory.waste(sent.waste, id), true);
    if (!w.ok) {
      if (w.error.kind === 'network') {
        if (!aborted(w.error)) setLeftoverMsg(errorText(w.error));
        return;
      }
      forget(wk);
      if (w.error.kind === 'api' && w.error.code === 'INVENTORY_LARGE_QUANTITY') return largeFrom(w.error.details, again({ ...sent, waste: { ...sent.waste, confirm_large: true } }));
      // a definite refusal: nothing stored, the prompt can be changed again
      setDraft((d) => ({ ...d, leftover: d.leftover === null ? null : { ...d.leftover, sent: null } }));
      return setLeftoverMsg(errorText(w.error));
    }
    // the waste is stored: from here a Cancel warns that the recount is still needed
    setDraft((d) => ({ ...d, leftover: d.leftover === null ? null : { ...d.leftover, sent, waste_saved: true } }));
    const c = await send(ck, (id) => inventory.count(sent.count, id), true);
    if (!c.ok) {
      if (c.error.kind === 'network') {
        if (!aborted(c.error)) setLeftoverMsg(errorText(c.error));
        return;
      }
      forget(ck);
      if (c.error.kind === 'api' && c.error.code === 'INVENTORY_LARGE_QUANTITY') {
        return largeFrom(c.error.details, again({ ...sent, count: { ...sent.count, entries: sent.count.entries.map((e) => ({ ...e, confirm_large: true })) } }));
      }
      // the waste is stored: the prompt keeps both payloads, so a retry re-sends the stored waste (same id) and the recount
      return setLeftoverMsg(errorText(c.error));
    }
    forget(wk);
    forget(ck);
    setLeftoverMsg(null);
    setCancelWarn(false);
    setLeftover(null);
    onChanged();
  }

  function largeFrom(d: Record<string, unknown>, retry: () => void): void {
    setLarge({ stock_item_id: String(d['stock_item_id']), qty_stock_units: Number(d['qty_stock_units']), max_seen: Number(d['max_seen']), retry });
  }

  /** Cancel: once the waste is stored, warn first (the recount is still needed; "Retry the recount" stays offered) */
  function cancelLeftover(): void {
    if (leftover !== null && leftover.sent !== null && leftover.waste_saved === true && !cancelWarn) return setCancelWarn(true);
    closeLeftover();
  }
  function retryRecount(): void {
    setCancelWarn(false);
    if (leftover !== null && leftover.sent !== null) void runLeftover(leftover, leftover.sent);
  }
  function closeLeftover(): void {
    setCancelWarn(false);
    if (leftover !== null && leftover.sent !== null) {
      forget(`waste:${JSON.stringify(leftover.sent.waste)}`);
      forget(`count:${JSON.stringify(leftover.sent.count)}`);
    }
    setLeftoverMsg(null);
    setLeftover(null);
  }

  // -------------------------------------------------------------------------------- Dp-9 §6.8 / §6.9 sheet list
  async function showList(): Promise<void> {
    setSheetsMsg(null);
    setDetail(null);
    setList({ status: 'loading' });
    const r = await api.sheets();
    if (r.ok) {
      const sheets = [...r.data.sheets].sort((a, b) => (a.business_date < b.business_date ? 1 : a.business_date > b.business_date ? -1 : 0)).slice(0, LIST_MAX);
      return setList({ status: 'ready', sheets });
    }
    setList({ status: 'hidden' });
    if (!aborted(r.error)) setSheetsMsg(closeErrorText(r.error));
  }
  function hideList(): void {
    setList({ status: 'hidden' });
    setDetail(null);
    setSheetsMsg(null);
  }
  async function openSheet(id: string): Promise<void> {
    setSheetsMsg(null);
    const r = await api.sheet(id);
    if (r.ok) return setDetail(r.data);
    if (!aborted(r.error)) setSheetsMsg(closeErrorText(r.error));
  }

  const leftoverItem = leftover === null ? undefined : cookedOf(leftover.stock_item_id);
  const lastNight = canClose && v.day_state === 'open' ? v.closable_day : null;
  const preview = leftover === null ? null : leftoverPreview(leftover);
  const unitOf = (id: string) => cookedOf(id)?.stock_unit ?? v.a_items.find((a) => a.stock_item_id === id)?.stock_unit ?? '';

  return (
    <section className="inv__close">
      {(canClose || lastNight !== null) && (
        <div className="card inv__closecard">
          <h2>{t('inventory.close.title')}</h2>
          {canClose && <p className="inv-hint inv__reopened">{t('inventory.close.reopened')}</p>}
          {lastNight !== null && (
            <button type="button" className="btn btn--lg inv__closelast" onClick={() => onOpenDay(lastNight.business_day_id)}>
              {fill(t('inventory.close.last_night'), { date: lastNight.business_date })}
            </button>
          )}
          {canClose && !closable && lastNight === null && result === null && v.sheet === null && <p className="inv-hint inv-hint--b inv__notyet">{t('inventory.close.err.not_closed')}</p>}
          {closable && (
            <div className="inv__closepart">
              {missing.length > 0 && <StateLine tone="warn" className="inv__missing" text={fill(t('inventory.close.missing'), { names: namesOf(missing) })} />}
              {after.length > 0 && (
                <ul className="inv__list">
                  {after.map((id) => (
                    <li key={id} className="inv__li inv__afterrow">
                      {fill(t('inventory.close.after_row'), { name: nameOf(id) })}
                    </li>
                  ))}
                </ul>
              )}
              {canLeftover && (
                <ul className="inv__list">
                  {v.cooked_items
                    .filter((c) => c.count !== null && c.count.qty_stock_units !== null)
                    .map((c) => (
                      <li key={c.stock_item_id} className="inv__li inv__leftover" data-leftover={c.stock_item_id}>
                        <span className="inv__name" dir="auto">
                          {nameOf(c.stock_item_id)}
                        </span>
                        <button type="button" className="btn" onClick={() => setLeftover({ stock_item_id: c.stock_item_id, qty: '', reason: null, note: '', sent: null })}>
                          {t('inventory.leftover.action')}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
              {offerConfirm && <Toggle checked={draft.confirmAfter} label={t('inventory.close.confirm_after')} onChange={(confirmAfter) => setDraft((d) => ({ ...d, confirmAfter }))} />}
              {closeMsg !== null && <StateLine tone="danger" className="inv__closemsg" text={closeMsg} />}
              <SendButton className="btn--lg inv__closebtn" label={t('inventory.close.action')} busy={busy} running={busyAt === 'close'} onClick={() => void submitClose()} />
            </div>
          )}
        </div>
      )}

      {result !== null && result.business_day_id === dayId && (
        <div className="inv__closed">
          <h2>{t('inventory.close.closed')}</h2>
          <SheetItems items={result.items} sum={result.flag_summary} coverageBp={closedCoverage !== null && closedCoverage.event_id === result.event_id ? closedCoverage.bp : null} nameOf={nameOf} />
        </div>
      )}

      {canList && (
        <div className="inv__sheets">
          <button type="button" className="btn btn--lg inv__showsheets" aria-expanded={list.status !== 'hidden'} onClick={() => (list.status === 'hidden' ? void showList() : hideList())}>
            <Ico name="note" />
            {list.status === 'hidden' ? t('inventory.sheets.show') : t('inventory.sheets.hide')}
          </button>
          {sheetsMsg !== null && <StateLine tone="warn" className="inv__sheetsmsg" text={sheetsMsg} />}
          {list.status === 'loading' && <p className="inv-hint">{t('inventory.sheets.loading')}</p>}
          {list.status === 'ready' && detail === null && (
            <>
              <h2>{t('inventory.sheets.title')}</h2>
              {list.sheets.length === 0 && <p className="inv-hint">{t('inventory.sheets.empty')}</p>}
              <ul className="inv__list">
                {list.sheets.map((s) => (
                  <li key={s.business_day_id} className="inv__sheet" data-day={s.business_day_id}>
                    <button type="button" className="btn inv__sheetbtn" onClick={() => void openSheet(s.business_day_id)}>
                      <b dir="ltr">{s.business_date}</b>
                      <span className="inv__summary">
                        {fill(t('inventory.sheets.summary'), { over: String(s.flag_summary.over), under: String(s.flag_summary.under), unreliable: String(s.flag_summary.unreliable), ok: String(s.flag_summary.ok) })}
                      </span>
                      {s.out_of_date && <span className="st c-warn inv__outofdate">{t('inventory.sheets.out_of_date')}</span>}
                      <Ico name="chev" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {list.status === 'ready' && detail !== null && (
            <div className="inv__detail">
              <button type="button" className="btn inv__sheetback" onClick={() => setDetail(null)}>
                <Ico name="back" />
                {t('inventory.sheets.back')}
              </button>
              <h2 className="inv__sheetday">
                {detail.closed_by === null
                  ? fill(t('inventory.sheets.day_noname'), { date: detail.sheet.business_date, time: timeText(detail.closed_at, offset) })
                  : fill(t('inventory.sheets.day'), { date: detail.sheet.business_date, name: detail.closed_by, time: timeText(detail.closed_at, offset) })}
              </h2>
              <SheetItems items={detail.sheet.items} sum={list.sheets.find((x) => x.business_day_id === detail.sheet.business_day_id)?.flag_summary ?? null} coverageBp={detail.sheet.coverage_bp} nameOf={nameOf} />
            </div>
          )}
        </div>
      )}

      {leftover !== null && leftoverItem !== undefined && (
        <FormDialog
          title={fill(t('inventory.leftover.title'), { name: nameOf(leftover.stock_item_id) })}
          onClose={cancelLeftover}
          error={leftoverMsg}
          cancel={t('common.cancel')}
          submit={<SendButton label={t('inventory.leftover.save')} busy={busy} running={busyAt === 'leftover'} onClick={() => void submitLeftover(leftover)} />}
        >
          <p className="inv-hint">{t('inventory.leftover.help')}</p>
          <p className="inv-hint">{t('inventory.waste.cooked_hint')}</p>
          <Field label={fill(t('inventory.leftover.qty'), { unit: t(`inventory.unit.${leftoverItem.stock_unit}`) })}>
            <input className="inp" name="leftover-qty" inputMode="decimal" autoComplete="off" disabled={leftover.sent !== null} value={leftover.qty} onChange={(e) => setLeftover({ ...leftover, qty: e.target.value })} />
          </Field>
          {preview !== null && <p className="inv__recount">{fill(t('inventory.leftover.recount'), { qty: preview })}</p>}
          <ReasonChips value={leftover.reason} onPick={(reason) => leftover.sent === null && setLeftover({ ...leftover, reason })} />
          <Field label={t('inventory.f.note')}>
            <input className="inp" name="leftover-note" maxLength={200} disabled={leftover.sent !== null} value={leftover.note} onChange={(e) => setLeftover({ ...leftover, note: e.target.value })} />
          </Field>
        </FormDialog>
      )}
      {cancelWarn && leftover !== null && (
        <FormDialog
          title={t('inventory.leftover.saved_title')}
          onClose={() => setCancelWarn(false)}
          error={null}
          cancel={t('inventory.leftover.close_anyway')}
          onCancel={closeLeftover}
          submit={<SendButton label={t('inventory.leftover.retry')} busy={busy} running={busyAt === 'leftover'} onClick={retryRecount} />}
        >
          <p className="inv__cancelwarn">{t('inventory.leftover.saved_body')}</p>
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
    </section>
  );
}
