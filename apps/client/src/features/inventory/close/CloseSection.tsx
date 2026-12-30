import type { BranchConfig, CloseDailySheetPayload, CloseDailySheetResult, DailySheetItem, DailySheetResponse, DailySheetsResponse, InventoryDayResponse, RecordCountRequest, RecordWasteRequest, UncalculatedEntry } from '@pos/events';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../../api/hub-admin';
import { newUlid } from '../../../app/ulid';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { shortDate } from '../../../i18n/token-label';
import { UNRELIABLE_BELOW_BP } from '@pos/domain';
import { timeText } from '../../alerts/labels';
import { Ico } from '../../alerts/ui';
import { useShell } from '../../staff/shell/hooks';
import type { InventoryApi } from '../api';
import { draftKey, loadPending, savePending } from '../draft';
import { EntryFirst, Field, FormDialog, HubAway, Info, LargeDialog, Moneyed, Page, ReasonChips, SendButton, StateLine, Toggle, useCanSend } from '../parts';
import { brokenPieces, errorText, fillLine, isolated, parseQty, qtyText, readErrorText, sheetQty } from '../qty';
import { useStoredDraft } from '../use-stored-draft';
import type { Outcome } from '../entry';
import { closeApi, type CloseApi } from './api';
import { actualText, leftOutText, mayBeLeftOut, numbersText, openingText, openingWhy, usedAfterWhy, valueText, varianceText, wordsOf } from './figures';
import { rowReasons, sharedReasons, type RowReason } from './reasons';
import { closeDraftKey, EMPTY_CLOSE_DRAFT, loadCloseDraft, saveCloseDraft, type CloseDraft, type Leftover } from './draft';
import { unitWord } from '../../../i18n/units';

// 08 v1.4 Part D §8.2 (Close, on the Inventory screen, `close-daily-sheet` holders), §6.7 – §6.9, S13, S14, S18, with
// the v1.0.1 patch: Dp-4 (the cooked-leftover prompt = RecordWaste { stage: cooked, business_day_id: D } then
// RecordCount { business_day_id: D, qty = count − wasted } as one screen action, the recount computed, never typed),
// Dp-7 (no re-close, no note: an out-of-date mark only as the wire gives it), Dp-9 (no hub admin report pages: the
// Close section lists the last 14 sheets and opens one, for `close-daily-sheet` or `view-reports` holders), Dp-10 /
// G-11 (unknown day), Dp-17 ("Staff meal (voided)"). G-16 (a): "costs from the first close" is 08d-3's. Owner rulings
// G-7 / G-10: the hub's numbers are shown as sent, in the row's `stock_unit`, never summed or converted. §6 command_id
// idempotency: one id per sent payload, kept on the device (beside the draft) until a definite answer.
// ⚠️ 08 v1.4.4 §8.3 (08e S-1a): the design, in the Pulse staff kit (S1a-1, S1a-8 – S1a-11); requests and rules unchanged.
// ⚠️ 08 v1.4.6 §8.5 E3-17 – E3-19: count-only items never hold the close; a range, its doubts, and what is left out.

type Large = { stock_item_id: string; qty_stock_units: number; max_seen: number; retry: () => void };
type Frac = { qty_num: number; qty_den: number };
type Sent = NonNullable<Leftover['sent']>;
type ListState = { status: 'hidden' } | { status: 'loading' } | { status: 'ready'; sheets: DailySheetsResponse['sheets'] };

/**
 * S1a-3: what of the Close section shows: its cards on the Inventory page (null), nothing (a form page is open), or
 * one of its own pages (`sheet` = the one just closed, `detail` = one from the list).
 */
/** 08 v1.4.5 S1b-8: what the card's "Try again" got for a close that had no answer */
export type CloseAnswer = { day: string; outcome: Outcome<CloseDailySheetResult> };
export type ClosePage = null | 'close' | 'sheet' | 'list' | 'detail';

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

const unitName = (unit: string): string => (unit === 'piece' ? t('inventory.unit.piece') : unitWord(unit));

/** a typed quantity back as text: 115 / 10 pieces → "11.5 pieces" (the den is a power of ten, ../qty.ts parseQty) */
function fracText(q: Frac, unit: string): string {
  if (q.qty_den === 1) return qtyText(q.qty_num, unit);
  const digits = String(q.qty_den).length - 1;
  const part = String(q.qty_num % q.qty_den).padStart(digits, '0');
  // S1a-6 shows whole stock units in kg / L; a fraction (an older draft) stays in the stock unit
  return `${Math.floor(q.qty_num / q.qty_den).toLocaleString('en-US')}.${part} ${unitName(unit)}`;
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

const FLAG_TONE = { over: 'danger', under: 'info', ok: 'ok', unreliable: 'mute' } as const;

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

/**
 * S1a-15 D-7: is there a sheet older than this day's? From the last 14 (newest first): one listed after it → yes; it is
 * the last of fewer than 14 → no; else not known (null).
 */
function olderSheet(sheets: DailySheetsResponse['sheets'] | null, dayId: string): boolean | null {
  const at = sheets === null ? -1 : sheets.findIndex((x) => x.business_day_id === dayId);
  if (sheets === null || at < 0) return null;
  if (at < sheets.length - 1) return true;
  return sheets.length < LIST_MAX ? false : null;
}

/** newest first, at most 14 (Dp-9) */
const lastSheets = (r: DailySheetsResponse): DailySheetsResponse['sheets'] => [...r.sheets].sort((a, b) => (a.business_date < b.business_date ? 1 : a.business_date > b.business_date ? -1 : 0)).slice(0, LIST_MAX);

/** S1a-11: a reason every row carries, once, with what to do */
function sharedText(r: RowReason, coverageBp: number | null, older: boolean | null): string {
  if (r === 'baseline') return t(older === null ? 'inventory.shared.baseline_unknown' : older ? 'inventory.shared.baseline_missed' : 'inventory.shared.baseline');
  if (r !== 'coverage') return t(`inventory.shared.${r}` as MessageKey);
  const need = wholePct(UNRELIABLE_BELOW_BP);
  return coverageBp === null ? fill(t('inventory.shared.coverage_unknown'), { need }) : fill(t('inventory.shared.coverage'), { pct: wholePct(coverageBp), need });
}

/** E3-19: shown before "Show all" */
const LEFT_OUT_FIRST = 6;

/** E3-19: what the recipes could not turn into items, above the rows */
function LeftOut({ entries: given }: { entries: readonly UncalculatedEntry[] }) {
  const [all, setAll] = useState(false);
  // tonight's dishes, then the prepared items, then what was used after the last count (picture 16)
  const entries = (['dish', 'prepared', 'dish_before'] as const).flatMap((k) => given.filter((u) => u.kind === k));
  return (
    <section className="inv-lo">
      <h2>{t('inventory.left_out.title')}</h2>
      <ul>
        {(all ? entries : entries.slice(0, LEFT_OUT_FIRST)).map((u, i) => {
          const x = leftOutText(u);
          return (
            <li key={i} data-left-out={u.kind}>
              {u.kind === 'dish_before' && `${t('inventory.left_out.before')} `}
              <bdi>{x.what}</bdi> ({x.why})
            </li>
          );
        })}
      </ul>
      {entries.length > LEFT_OUT_FIRST && (
        <button type="button" className="inv-link" aria-expanded={all} onClick={() => setAll((x) => !x)}>
          {all ? t('inventory.entries.fewer') : fill(t('inventory.entries.all'), { n: String(entries.length) })}
        </button>
      )}
      <p>{t('inventory.left_out.note')}</p>
    </section>
  );
}

/**
 * S13 per A-item: the list flag, `variance_flag` beside the reasons, every figure in the row's unit, the value by source.
 * ⚠️ 08 v1.4.4 S1a-10 / S1a-11: a table on a wide page and cards otherwise, the difference in words beside the flag; the
 * hub's counts on top; a reason every row carries is said once, above the rows; the other figures open under the item.
 */
function SheetItems({ items, sum, coverageBp, older, leftOut, nameOf }: { items: readonly DailySheetItem[]; leftOut: readonly UncalculatedEntry[] | undefined; sum: CloseDailySheetResult['flag_summary'] | null; coverageBp: number | null; /** an older sheet exists (null = not known) */ older: boolean | null; nameOf: (id: string) => string }) {
  const shared = sharedReasons(items);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(items.slice(0, 1).map((x) => x.stock_item_id)));
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const heads: MessageKey[] = ['inventory.f.item', 'inventory.sheet.opening', 'inventory.received', 'inventory.waste', 'inventory.sheet.closing', 'inventory.sheet.actual', 'inventory.sheet.theoretical', 'inventory.sheet.result'];
  return (
    <>
      <div className="inv__sum">
        {sum !== null && <FlagTiles sum={sum} />}
        <p className="inv-info">
          <b>{t('inventory.sheet.actual')}</b> {t('inventory.sheet.used_is')} <b>{t('inventory.sheet.theoretical')}</b> {t('inventory.sheet.recipes_is')}
        </p>
      </div>
      {shared.length > 0 && (
        <div className="msg c-warn inv__shared" role="status">
          <Ico name="warn" />
          <span>
            <b>{t('inventory.shared.title')}</b>
            {shared.map((r) => (
              <span key={r} className="inv__sharedline" data-shared={r}>
                {sharedText(r, coverageBp, older)}
              </span>
            ))}
          </span>
        </div>
      )}
      {leftOut !== undefined && leftOut.length > 0 && <LeftOut entries={leftOut} />}
      <div className="inv-sheet">
        <div className="inv-sr inv-sr--h" aria-hidden="true">
          {heads.map((h) => (
            <span key={h}>{t(h)}</span>
          ))}
        </div>
        <ul>
          {items.map((it) => {
            const id = it.stock_item_id;
            const u = it.stock_unit;
            const own = rowReasons(it).filter((r) => !shared.includes(r));
            const why = openingWhy(it);
            const chip = shared.length === 0 || own.length > 0 || why !== null;
            const isOpen = open.has(id);
            return (
              <li key={id} className={`inv-sr${isOpen ? ' is-open' : ''}`} data-sheet-item={id}>
                <button type="button" className="inv__name" aria-expanded={isOpen} onClick={() => toggle(id)}>
                  <span dir="auto">{nameOf(id)}</span>
                  <Ico name="down" />
                </button>
                <Figure cls="inv__opening is-more" label={t('inventory.sheet.opening')} value={openingText(it)} />
                <Figure cls="inv__received is-more" label={t('inventory.received')} value={sheetQty(it.received, u)} />
                <Figure cls="inv__waste is-more" label={t('inventory.waste')} value={sheetQty(it.user_waste, u)} />
                <Figure cls="inv__closing is-more" label={t('inventory.sheet.closing')} value={sheetQty(it.closing, u)} />
                <Figure cls="inv__actual" label={t('inventory.sheet.actual')} value={actualText(it)} />
                <Figure cls="inv__theoretical" label={t('inventory.sheet.theoretical')} value={sheetQty(it.theoretical_usage, u)} />
                <div className="inv-sr__r">
                  {chip && <span className={`st inv__flag c-${FLAG_TONE[it.flag]}`}>{t(`inventory.sheet.flag.${it.flag}`)}</span>}
                  <span className="inv-sr__w">
                    <b className={`inv__words is-${it.flag}`}>{wordsOf(it).split(/(Rs [\d,.]+)/).map((x, i) => (i % 2 === 1 ? <span key={i} className="inv__rs">{x}</span> : x))}</b>
                    {why !== null && <small className="inv__reason">{why}</small>}
                    {own.map((r) => (
                      <small key={r} className="inv__reason">
                        {r === 'sales_after_count' ? usedAfterWhy(it) : t(`inventory.why.${r}` as MessageKey)}
                      </small>
                    ))}
                    {it.unpriced_qty !== undefined && <small className="inv__reason inv__unpriced">{fill(t('inventory.sheet.unpriced'), { qty: qtyText(it.unpriced_qty, u) })}</small>}
                    {leftOut !== undefined && leftOut.length > 0 && mayBeLeftOut(it) && <small className="inv__reason inv__maybe">{t('inventory.left_out.maybe')}</small>}
                  </span>
                </div>
                <div className="inv__figs inv-sr__d" hidden={!isOpen}>
                  <Figure cls="inv__sold" label={t('inventory.sheet.sold')} value={sheetQty(it.sold, u)} />
                  <Figure cls="inv__comp" label={t('inventory.sheet.comp')} value={sheetQty(it.comp, u)} />
                  <Figure cls="inv__voidwaste" label={t('inventory.sheet.void_waste')} value={sheetQty(it.void_waste, u)} />
                  <Figure cls="inv__staffmeal" label={t('inventory.sheet.staff_meal')} value={sheetQty(it.staff_meal, u)} />
                  <Figure cls="inv__transfer" label={t('inventory.transfer_in')} value={sheetQty(it.transfer_in, u)} />
                  <Figure cls="inv__variance" label={t('inventory.sheet.variance')} value={varianceText(it)} />
                  <Figure cls="inv__vflag" label={t('inventory.sheet.numbers')} value={numbersText(it)} />
                  <span className="inv__value">
                    <b dir="ltr">{valueText(it)}</b>
                  </span>
                </div>
                <button type="button" className="inv-link inv-sr__m" aria-hidden="true" tabIndex={-1} onClick={() => toggle(id)}>
                  {t('inventory.sheet.details')} <Ico name="down" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

/** S1a-15 D-4: no day to show: nothing to close or count, only the past sheets */
const NO_DAY: InventoryDayResponse = { business_day_id: '', business_date: '', day_state: 'closed', sheet: null, closable_day: null, required_frozen: false, no_longer_tracked: [], a_items: [], cooked_items: [], other_items: [], weekly_items: [], next_day_open: false, dropped: 0, my_entries: [] };

/**
 * `onOpenDay`: the Inventory screen shows another day by its id (G-18 (a): last night's day, `closable_day`), so the
 * Close section is that day's.
 */
export function CloseSection({
  view,
  inventory,
  page,
  onPage,
  onHome,
  onChanged,
  onOpenDay,
  onCount,
  api: given,
  busy: otherBusy = false,
  onBusy = () => {},
  closing,
  onClose,
  answer = null,
  noBill = null,
}: {
  /** null = the hub has no day to show */
  view: InventoryDayResponse | null;
  inventory: Pick<InventoryApi, 'waste' | 'count'>;
  page: ClosePage | 'hidden';
  onPage: (p: ClosePage) => void;
  /** leave the Close sheet or sheet page for the Inventory page of the hub's default day (S1a-3) */
  onHome: () => void;
  onChanged: () => void;
  /** false = that day could not be read */
  onOpenDay: (businessDayId: string) => Promise<boolean>;
  /** the shown day's count, at this item; null without `count-inventory` */
  onCount: ((stockItemId: string) => void) | null;
  api?: CloseApi;
  /** S1a-8: the screen is sending; and tell it when this section is */
  busy?: boolean;
  onBusy?: (v: boolean) => void;
  /** ⚠️ 08 v1.4.5 S1b-6: the screen stores and sends the close; null = nothing was sent */
  closing: boolean;
  onClose: (p: CloseDailySheetPayload) => Promise<Outcome<CloseDailySheetResult> | null>;
  answer?: CloseAnswer | null;
  /** ⚠️ 08 v1.4.8 E5-19: tonight's ingredients that came without an amount, in words; `onAdd` null = may not add one */
  noBill?: { items: string; onAdd: (() => void) | null } | null;
}) {
  const shell = useShell();
  const api = useMemo(() => given ?? closeApi(shell.api), [given, shell.api]);
  const perm = shell.permissions;
  const v = view ?? NO_DAY;
  const mayClose = perm.allowed('close-daily-sheet');
  const canClose = mayClose && view !== null;
  // Dp-9 / §6.8: `close-daily-sheet` or `view-reports` (the hub also takes a view-reports `requires_approval`)
  const canList = mayClose || perm.allowed('view-reports') || perm.requiresApproval('view-reports');
  // Dp-4: the leftover is a cooked waste and a recount: their two keys too
  const canLeftover = canClose && perm.allowed('record-waste') && perm.allowed('count-inventory');
  const offset = shell.clock.utcOffsetMs;
  const dayId = v.business_day_id;
  const draftsAt = closeDraftKey(draftKey(shell.meta.branchId, dayId, shell.me?.staff_id ?? ''));
  const key = view === null ? null : draftsAt;

  const [draft, setDraft] = useStoredDraft<CloseDraft>(key, EMPTY_CLOSE_DRAFT, loadCloseDraft, saveCloseDraft);
  const canSend = useCanSend();

  const [result, setResult] = useState<CloseDailySheetResult | null>(null);
  // S1a-8 (QA P1-25): a refusal over named items (`of`) stands while the day still has that fault
  const [closeMsg, setCloseMsg] = useState<{ text: string; of?: { fault: 'after' | 'missing'; ids: readonly string[] } } | null>(null);
  const [leftoverSaved, setLeftoverSaved] = useState(false);
  const [leftoverMsg, setLeftoverText] = useState<string | null>(null);
  // S1a-8 (QA P1-06): the box the line is about; changing it takes the line away
  const [leftoverAt, setLeftoverAt] = useState<'qty' | 'reason' | 'note' | null>(null);
  const setLeftoverMsg = (text: string | null, at: 'qty' | 'reason' | 'note' | null = null) => (setLeftoverText(text), setLeftoverAt(at));
  const [cancelWarn, setCancelWarn] = useState(false);
  const [refused, setRefused] = useState<{ day: string; ids: readonly string[] }>({ day: '', ids: [] });
  const [large, setLarge] = useState<Large | null>(null);
  // S1a-8: which button is sending ("Saving…"); every send button of the page is off meanwhile
  const [busyAt, setBusyAt] = useState<'leftover' | null>(null);
  const busy = busyAt !== null || otherBusy || closing;
  // S1a-11: the sheet just closed as the detail query gives it (`coverage_bp` is not in the close reply)
  const [closedDetail, setClosedDetail] = useState<DailySheetResponse | null>(null);
  // S1a-15 D-7: the last sheets, read once after a close whose every row has no opening
  const [closedList, setClosedList] = useState<DailySheetsResponse['sheets'] | null>(null);
  const [list, setList] = useState<ListState>({ status: 'hidden' });
  const [detail, setDetail] = useState<DailySheetResponse | null>(null);
  const [sheetsMsg, setSheetsMsg] = useState<string | null>(null);
  // S1a-9 (QA P1-11): a list or sheet read the hub did not answer is made again when the hub is back, while the list shows
  const readAgain = useRef<(() => void) | null>(null);
  const live = shell.live as typeof shell.live | undefined;
  useEffect(() => (page === 'list' ? live?.subscribe((m) => m.kind === 'reconnect' && readAgain.current?.()) : undefined), [live, page]);

  // the day read again: only the items still at fault are named, none left → the line and the offer go
  useEffect(() => {
    const items = [...v.a_items, ...v.cooked_items];
    const still = (fault: 'after' | 'missing', ids: readonly string[]) =>
      ids.filter((id) => items.some((x) => x.stock_item_id === id && (fault === 'after' ? x.moves_after_count : x.count === null || x.count.qty_stock_units === null)));
    setCloseMsg((c) => {
      if (c?.of === undefined) return c;
      const ids = still(c.of.fault, c.of.ids);
      return ids.length === 0 ? null : { ...c, of: { ...c.of, ids } };
    });
    setRefused((r) => (r.ids.length === 0 ? r : { ...r, ids: still('after', r.ids) }));
  }, [v]);
  // "Saved" is seen: the prompt closed over the page, wherever that was scrolled
  useEffect(() => {
    if (leftoverSaved) document.querySelector('.inv .inv__leftsaved')?.scrollIntoView?.({ block: 'center' });
  }, [leftoverSaved]);
  // S1a-8 (QA P2-01): it speaks of what was just done here: gone when the page is left
  useEffect(() => {
    if (page !== 'close') setLeftoverSaved(false);
  }, [page]);

  const answered = useRef<CloseAnswer | null>(null);
  useEffect(() => {
    if (answer === null || answered.current === answer) return;
    answered.current = answer;
    if (canClose) closeAnswered(answer.day, answer.outcome);
  }, [answer]);

  if (!canClose && !canList) return null;

  const names = snapshotNames(shell.config.snapshot());
  const cookedOf = (id: string) => v.cooked_items.find((c) => c.stock_item_id === id);
  const nameOf = (id: string): string => {
    const a = v.a_items.find((x) => x.stock_item_id === id);
    if (a !== undefined) return a.name;
    const c = cookedOf(id);
    if (c !== undefined) return c.name;
    return names.get(id) ?? id;
  };
  const namesOf = (ids: unknown): string => (Array.isArray(ids) ? ids.map((x) => isolated(nameOf(String(x)))).join(', ') : '');

  const forget = (pk: string) => {
    const p = loadPending(draftsAt);
    if (p[pk] === undefined) return;
    savePending(draftsAt, Object.fromEntries(Object.entries(p).filter(([k]) => k !== pk)));
  };
  /**
   * One hub call of Dp-4's pair: the command_id kept for this exact payload when its answer was lost, else a new one;
   * the caller forgets it (2xx or a refusal).
   */
  async function send<T>(pk: string, call: (commandId: string) => Promise<HubResult<T>>): Promise<HubResult<T>> {
    const pending = loadPending(draftsAt);
    let commandId = pending[pk];
    if (commandId === undefined) {
      commandId = newUlid();
      savePending(draftsAt, { ...pending, [pk]: commandId });
    }
    setBusyAt('leftover');
    onBusy(true);
    const r = await call(commandId);
    setBusyAt(null);
    onBusy(false);
    return r;
  }
  const aborted = (e: HubError) => e.kind === 'network' && e.aborted === true;

  // Dp-4: a prepared item cannot be confirmed, so without a raw item among them only the recount is offered
  const afterText = (ids: unknown): string =>
    fill(t(Array.isArray(ids) && ids.some((x) => v.a_items.some((a) => a.stock_item_id === x)) ? 'inventory.close.err.moves_after_count' : 'inventory.close.err.recount_only'), { names: namesOf(ids) });
  const missingText = (ids: unknown): string => fill(t('inventory.close.err.count_missing'), { names: namesOf(ids) });

  /** §6.7 / §6.9 / §9 refusals by name; G-11: no day at all → a clear line */
  function closeErrorText(e: HubError): string {
    if (e.kind !== 'api') return errorText(e);
    const d = e.details;
    switch (e.code) {
      case 'INVENTORY_COUNT_MISSING':
        return missingText(d['stock_item_ids']);
      case 'INVENTORY_MOVES_AFTER_COUNT':
        return afterText(d['stock_item_ids']);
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
  // the kept answer holds back only its own day, until that is read again: a page stays open for days (QA P3-03)
  const closable = canClose && v.day_state === 'closed' && v.sheet === null && result?.business_day_id !== dayId;
  const everyItem = [...v.a_items, ...v.cooked_items];
  const uncounted = (x: (typeof everyItem)[number]) => x.count === null || x.count.qty_stock_units === null;
  // E3-17: a count-only item is in N of M, and never holds the close
  const notNeeded = v.cooked_items.filter((x) => x.count_only !== null && uncounted(x));
  const missing = everyItem.filter((x) => uncounted(x) && !notNeeded.some((n) => n === x)).map((x) => x.stock_item_id);
  const after = everyItem.filter((x) => x.moves_after_count).map((x) => x.stock_item_id);
  // Dp-4: a cooked item cannot be confirmed — "Close without a recount" only when a raw (A-) item is among them
  const isRaw = (id: string) => v.a_items.some((a) => a.stock_item_id === id);
  const refusedAfter = refused.day === dayId ? refused.ids : [];
  const offerConfirm = after.some(isRaw) || refusedAfter.some(isRaw);

  async function submitClose(): Promise<void> {
    setCloseMsg(null);
    setLeftoverSaved(false);
    // Dp-7: the day and the S14 confirm only — no `supersedes`, no `note`
    const p: CloseDailySheetPayload = offerConfirm && draft.confirmAfter ? { business_day_id: dayId, confirm_moves_after_count: true } : { business_day_id: dayId };
    const o = await onClose(p);
    if (o !== null) closeAnswered(dayId, o);
  }
  /** S1b-7: no answer → the card says it, nothing here */
  function closeAnswered(day: string, o: Outcome<CloseDailySheetResult>): void {
    if (o.k === 'kept') return;
    // stored before a new pairing: the sheet is there, its numbers are not in the answer
    if (o.k === 'saved' && o.data === null) {
      onChanged();
      return void openSheet(day);
    }
    if (o.k === 'saved') {
      const r = { data: o.data! };
      setResult(r.data);
      setDraft((d) => ({ ...d, confirmAfter: false }));
      onPage('sheet');
      onChanged();
      const shared = sharedReasons(r.data.items);
      if (shared.includes('coverage')) void api.sheet(r.data.business_day_id).then((d) => d.ok && setClosedDetail(d.data));
      if (shared.includes('baseline')) void api.sheets().then((l) => l.ok && setClosedList(lastSheets(l.data)));
      return;
    }
    const e = o.error;
    onPage('close');
    const ids = e.details['stock_item_ids'];
    if (e.code === 'INVENTORY_MOVES_AFTER_COUNT') setRefused({ day, ids: Array.isArray(ids) ? ids.map(String) : [] });
    const fault = e.code === 'INVENTORY_MOVES_AFTER_COUNT' ? 'after' : e.code === 'INVENTORY_COUNT_MISSING' ? 'missing' : null;
    setCloseMsg({ text: closeErrorText(e), ...(fault !== null && Array.isArray(ids) && { of: { fault, ids: ids.map(String) } }) });
    // Dp-7: the day has a sheet now (or a later day has one): read the day again, so Close goes away
    if (e.code === 'INVENTORY_DAY_NOT_ALLOWED' && (e.details['reason'] === 'has_sheet' || e.details['reason'] === 'later_sheet')) onChanged();
  }
  // --------------------------------------------------------------------------------------- Dp-4 leftover prompt
  const leftover = draft.leftover;
  const withoutKept = (d: CloseDraft, id: string) => Object.fromEntries(Object.entries(d.kept).filter(([x]) => x !== id));
  const setLeftover = (f: Leftover | null) => setDraft((d) => ({ ...d, leftover: f, kept: f === null && d.leftover !== null ? withoutKept(d, d.leftover.stock_item_id) : d.kept }));
  /** S1a-4: the item's kept prompt, else a new one; while a sent waste / recount pair is unfinished, only that one */
  function openLeftover(id: string): void {
    setLeftoverMsg(null);
    setLeftoverSaved(false);
    setDraft((d) => {
      const unfinished = Object.values(d.kept).find((f) => f.sent !== null);
      return { ...d, leftover: unfinished ?? d.kept[id] ?? { stock_item_id: id, qty: '', reason: null, note: '', sent: null } };
    });
  }
  /** S1a-4: Back keeps what was typed; once the waste is stored it warns first, as Cancel does */
  function backLeftover(): void {
    if (leftover === null) return;
    if (leftover.sent !== null && leftover.waste_saved === true) return setCancelWarn(true);
    setLeftoverMsg(null);
    setDraft((d) => (d.leftover === null ? d : { ...d, leftover: null, kept: { ...d.kept, [d.leftover.stock_item_id]: d.leftover } }));
  }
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
      if (typed === null || typed.qty_num === 0) return setLeftoverMsg(fillLine(t(typed === null ? 'inventory.count.bad_number' : 'inventory.f.qty_zero'), { name: nameOf(f.stock_item_id) }), 'qty');
      if (brokenPieces(typed, c, c.stock_unit)) return setLeftoverMsg(fillLine(t('inventory.f.whole_pieces'), { name: c.name }), 'qty');
      const whole = wholeUnits(typed);
      if (whole === null) return setLeftoverMsg(fill(t('inventory.leftover.whole_only'), { unit: t(`inventory.unit.${c.stock_unit}`) }), 'qty');
      const q: Frac = { qty_num: whole, qty_den: 1 };
      if (f.reason === null) return setLeftoverMsg(t('inventory.f.reason_missing'), 'reason');
      if (f.reason === 'other' && f.note.trim() === '') return setLeftoverMsg(t('inventory.undo.note_missing'), 'note'); // S1a-15 D-3
      const rc = recountQty(c.count.qty_stock_units, q);
      if (rc === null) return setLeftoverMsg(fill(t('inventory.leftover.more_than_count'), { qty: qtyText(c.count.qty_stock_units, c.stock_unit) }), 'qty');
      const waste: RecordWasteRequest = { stage: 'cooked', business_day_id: dayId, stock_item_id: c.stock_item_id, unit_name: c.stock_unit, qty_num: q.qty_num, qty_den: q.qty_den, reason: f.reason };
      if (f.note !== '') waste.note = f.note;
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
    const w = await send(wk, (id) => inventory.waste(sent.waste, id));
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
    const c = await send(ck, (id) => inventory.count(sent.count, id));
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
    setLeftoverSaved(true);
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
    onPage('list');
    setSheetsMsg(null);
    readAgain.current = null;
    setDetail(null);
    setList({ status: 'loading' });
    const r = await api.sheets();
    if (r.ok) return setList({ status: 'ready', sheets: lastSheets(r.data) });
    setList({ status: 'hidden' });
    readFailed(r.error, () => void showList());
  }
  function readFailed(e: HubError, again: () => void): void {
    if (aborted(e)) return;
    setSheetsMsg(e.kind === 'network' ? readErrorText(e) : closeErrorText(e));
    if (e.kind === 'network') readAgain.current = again;
  }
  async function openSheet(id: string): Promise<void> {
    setSheetsMsg(null);
    readAgain.current = null;
    const r = await api.sheet(id);
    if (r.ok) {
      setDetail(r.data);
      return onPage('detail');
    }
    readFailed(r.error, () => void openSheet(id));
  }

  const leftoverItem = leftover === null ? undefined : cookedOf(leftover.stock_item_id);
  const lastNight = canClose && v.day_state === 'open' ? v.closable_day : null;
  const preview = leftover === null ? null : leftoverPreview(leftover);
  const unitOf = (id: string) => cookedOf(id)?.stock_unit ?? v.a_items.find((a) => a.stock_item_id === id)?.stock_unit ?? '';

  const day = view === null ? '' : shortDate(v.business_date);
  const headName = (x: { closed_by: string | null; closed_at: number }) =>
    x.closed_by === null ? fill(t('inventory.sheets.closed_at'), { time: timeText(x.closed_at, offset) }) : fillLine(t('inventory.sheets.closed_by'), { name: x.closed_by, time: timeText(x.closed_at, offset) });

  /** S1a-3: the Close sheet page of the day `id` (null = the shown day) */
  async function openClose(id: string | null): Promise<void> {
    setCloseMsg(null);
    setResult(null);
    setClosedDetail(null);
    setClosedList(null);
    if (id === null || (await onOpenDay(id))) onPage('close');
  }

  const cards = (
    <section className="inv inv-cards">
      {canClose && (
        <div className="inv-card inv-rowcard inv__closecard">
          <div>
            <h2>{t('inventory.close.title')}</h2>
            <p className="inv-hint">
              {lastNight !== null
                ? fill(t('inventory.close.last_night_text'), { date: shortDate(lastNight.business_date) })
                : closable
                  ? fill(t('inventory.close.this_day_text'), { date: day })
                  : t(v.sheet !== null ? 'inventory.sheet_closed' : 'inventory.close.err.not_closed')}
            </p>
            {lastNight === null && !closable && <p className="inv-hint inv__reopened">{t('inventory.close.reopened')}</p>}
          </div>
          {(lastNight !== null || closable) && (
            <button type="button" className="btn inv__closeopen" disabled={busy} onClick={() => void openClose(lastNight === null ? null : lastNight.business_day_id)}>
              {fill(t('inventory.close.open'), { date: lastNight === null ? day : shortDate(lastNight.business_date) })}
              <Ico name="chev" />
            </button>
          )}
        </div>
      )}
      {canList && (
        <div className="inv-card inv-rowcard inv__sheets">
          <div>
            <h2>{t('inventory.sheets.title')}</h2>
            <p className="inv-hint">{t('inventory.sheets.last14')}</p>
          </div>
          <button type="button" className="btn inv__showsheets" aria-label={`${t('inventory.sheets.title')}: ${t('inventory.sheets.show')}`} onClick={() => void showList()}>
            {t('inventory.sheets.show')}
            <Ico name="chev" />
          </button>
        </div>
      )}
    </section>
  );

  const counted = everyItem.length - missing.length - notNeeded.length;
  const thrown = canLeftover ? v.cooked_items.filter((c) => c.count !== null && c.count.qty_stock_units !== null) : [];
  const closeView = (
    <Page
      title={fill(t('inventory.close.page'), { date: day })}
      onBack={onHome}
      busy={busy}
      right={<span className={`inv-pill inv__progress${counted === everyItem.length ? ' is-all' : ''}`}>{fill(t('inventory.counted_of'), { n: String(counted), m: String(everyItem.length) })}</span>}
    >
      <div className="inv-pg">
        <div className="inv-col">
          {missing.length > 0 && (
            <div className="inv-warn inv__missing">
              <div>
                <b className="inv__missingnames">{fill(t('inventory.close.missing'), { names: namesOf(missing) })}</b>
                <p>{t('inventory.close.missing_do')}</p>
              </div>
              {onCount !== null && (
                <button type="button" className="inv-sbtn inv__countmissing" disabled={busy} onClick={() => onCount(missing[0]!)}>
                  {t('inventory.close.count')}
                </button>
              )}
            </div>
          )}
          {notNeeded.length > 0 && (
            <div className="inv-warn inv__notneeded">
              <div>
                <b>{fill(t('inventory.close.not_needed'), { names: notNeeded.map((x) => isolated(x.name)).join(', ') })}</b>
                <p>{t(notNeeded.length === 1 ? `inventory.close.not_needed.${notNeeded[0]!.count_only!}` : 'inventory.close.not_needed.many')}</p>
              </div>
              {onCount !== null && (
                <button type="button" className="inv-sbtn" disabled={busy} onClick={() => onCount(notNeeded[0]!.stock_item_id)}>
                  {t('inventory.close.count')}
                </button>
              )}
            </div>
          )}
          {noBill !== null && (
            <div className="inv-warn inv__nobill">
              <div>
                <b><Moneyed text={fill(t('inventory.close.no_bill'), { items: noBill.items })} /></b>
                <p>{t('inventory.close.no_bill_sub')}</p>
              </div>
              {noBill.onAdd !== null && (
                <button type="button" className="inv-sbtn" disabled={busy} onClick={noBill.onAdd}>
                  {t('inventory.dl.add')}
                </button>
              )}
            </div>
          )}
          {(after.length > 0 || offerConfirm) && (
            <section className="inv-card">
              <h2>{t('inventory.close.after_title')}</h2>
              {after.map((id) => (
                <div key={id} className="inv-li inv__afterrow" data-after={id}>
                  <b dir="auto">{nameOf(id)}</b>
                  {onCount !== null && (
                    <button type="button" className="inv-sbtn" disabled={busy} onClick={() => onCount(id)}>
                      {t('inventory.close.count_again')}
                    </button>
                  )}
                </div>
              ))}
              {offerConfirm && <Toggle checked={draft.confirmAfter} label={t('inventory.close.confirm_after')} onChange={(confirmAfter) => setDraft((d) => ({ ...d, confirmAfter }))} />}
            </section>
          )}
          {thrown.length > 0 && (
            <section className="inv-card">
              <h2>{t('inventory.leftover.section')}</h2>
              {thrown.map((c) => (
                <div key={c.stock_item_id} className="inv-li inv__leftover" data-leftover={c.stock_item_id}>
                  <div>
                    <b dir="auto">{c.name}</b>
                    <p className="inv-hint">{fill(t('inventory.leftover.counted'), { qty: qtyText(c.count!.qty_stock_units!, c.stock_unit) })}</p>
                  </div>
                  <button type="button" className="inv-sbtn" disabled={busy} onClick={() => openLeftover(c.stock_item_id)}>
                    {t('inventory.leftover.action')}
                  </button>
                </div>
              ))}
            </section>
          )}
          {leftoverSaved && <StateLine tone="ok" className="inv__leftsaved" text={t('inventory.saved')} />}
          {closeMsg !== null && <StateLine tone="danger" className="inv__closemsg" text={closeMsg.of === undefined ? closeMsg.text : closeMsg.of.fault === 'after' ? afterText(closeMsg.of.ids) : missingText(closeMsg.of.ids)} />}
          {!canSend && <HubAway />}
          <EntryFirst />
          {closable ? (
            <SendButton className="btn--lg inv__closebtn" label={t('inventory.close.action')} busy={busy} running={closing} onClick={() => void submitClose()} />
          ) : (
            <p className="inv-hint inv-hint--b">{t(v.sheet !== null ? 'inventory.sheet_closed' : 'inventory.close.err.not_closed')}</p>
          )}
        </div>
        <section className="inv-card">
          <h2>{t('inventory.close.what_title')}</h2>
          <p className="inv-hint">{t('inventory.close.what')}</p>
          <p className="inv-hint inv__reopened">{t('inventory.close.reopened')}</p>
        </section>
      </div>
    </Page>
  );

  const closedBy = closedDetail !== null && closedDetail.sheet.business_day_id === result?.business_day_id ? closedDetail : null;
  const sheetView = result !== null && (
    <Page title={fill(t('inventory.sheets.page'), { date: day })} onBack={onHome} className="inv__closed" right={<span>{closedBy === null ? t('inventory.close.closed') : headName(closedBy)}</span>}>
      <div className="inv-pg inv-pg--one">
        <SheetItems items={result.items} leftOut={result.uncalculated} sum={result.flag_summary} coverageBp={closedBy === null ? null : closedBy.sheet.coverage_bp} older={olderSheet(closedList, result.business_day_id)} nameOf={nameOf} />
      </div>
    </Page>
  );

  const listView = (
    <Page title={t('inventory.sheets.title')} onBack={() => onPage(null)} right={<span>{t('inventory.sheets.last14')}</span>}>
      <div className="inv-pg inv-pg--one">
        {sheetsMsg !== null && <StateLine tone="warn" className="inv__sheetsmsg" text={sheetsMsg} />}
        {list.status === 'loading' && <p className="inv-hint">{t('inventory.sheets.loading')}</p>}
        {list.status === 'hidden' && (
          <button type="button" className="btn" onClick={() => void showList()}>
            {t('inventory.retry')}
          </button>
        )}
        {list.status === 'ready' && list.sheets.length === 0 && <p className="inv-hint">{t('inventory.sheets.empty')}</p>}
        {list.status === 'ready' && list.sheets.length > 0 && (
          <ul className="inv-card">
            {list.sheets.map((s) => (
              <li key={s.business_day_id} className="inv__sheet" data-day={s.business_day_id}>
                <button type="button" className="inv__sheetbtn" onClick={() => void openSheet(s.business_day_id)}>
                  <b>{shortDate(s.business_date)}</b>
                  <span className="inv__summary">
                    {fill(t('inventory.sheets.summary'), { over: String(s.flag_summary.over), under: String(s.flag_summary.under), unreliable: String(s.flag_summary.unreliable), ok: String(s.flag_summary.ok) })}
                  </span>
                  {s.out_of_date && <span className="st c-warn inv__outofdate">{t('inventory.sheets.out_of_date')}</span>}
                  <Ico name="chev" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  );

  const detailView = detail !== null && (
    <Page
      key={detail.sheet.business_day_id}
      title={fill(t('inventory.sheets.page'), { date: shortDate(detail.sheet.business_date) })}
      onBack={() => onPage('list')}
      backLabel={t('inventory.sheets.back')}
      className="inv__detail"
      right={<span className="inv__sheetday">{headName(detail)}</span>}
    >
      <div className="inv-pg inv-pg--one">
        <SheetItems items={detail.sheet.items} leftOut={detail.sheet.uncalculated} sum={list.status === 'ready' ? (list.sheets.find((x) => x.business_day_id === detail.sheet.business_day_id)?.flag_summary ?? null) : null} coverageBp={detail.sheet.coverage_bp} older={olderSheet(list.status === 'ready' ? list.sheets : null, detail.sheet.business_day_id)} nameOf={nameOf} />
      </div>
    </Page>
  );

  return (
    <>
      {page === null && cards}
      {page === 'close' && closeView}
      {page === 'sheet' && sheetView}
      {page === 'list' && listView}
      {page === 'detail' && detailView}

      {leftover !== null && leftoverItem !== undefined && (
        <FormDialog
          title={fillLine(t('inventory.leftover.title'), { name: nameOf(leftover.stock_item_id) })}
          onClose={backLeftover}
          onCancel={cancelLeftover}
          error={leftoverMsg}
          cancel={t('common.cancel')}
          busy={busy}
          lost={leftover.sent !== null}
          submit={<SendButton label={t('inventory.leftover.save')} busy={busy} running={busyAt === 'leftover'} lost={leftover.sent !== null} onClick={() => void submitLeftover(leftover)} />}
        >
          <p className="inv-hint">{t('inventory.leftover.help')}</p>
          <Info text={t('inventory.waste.cooked_hint')} />
          <Field label={fill(t('inventory.leftover.qty'), { unit: t(`inventory.unit.${leftoverItem.stock_unit}`) })}>
            <input className="inp" name="leftover-qty" aria-invalid={leftoverAt === 'qty' || undefined} inputMode="decimal" autoComplete="off" disabled={leftover.sent !== null} value={leftover.qty} onChange={(e) => {
              if (leftoverAt === 'qty') setLeftoverMsg(null);
              setLeftover({ ...leftover, qty: e.target.value });
            }} />
          </Field>
          {preview !== null && <p className="inv__recount">{fill(t('inventory.leftover.recount'), { qty: preview })}</p>}
          <ReasonChips raw={false} value={leftover.reason} bad={leftoverAt === 'reason'} onPick={(reason) => {
              if (leftover.sent !== null) return;
              if (leftoverAt === 'reason' || leftoverAt === 'note') setLeftoverMsg(null);
              setLeftover({ ...leftover, reason });
            }} />
          <Field label={t('inventory.f.note')}>
            <input className="inp" name="leftover-note" aria-invalid={leftoverAt === 'note' || undefined} maxLength={200} disabled={leftover.sent !== null} value={leftover.note} onChange={(e) => {
              if (leftoverAt === 'note') setLeftoverMsg(null);
              setLeftover({ ...leftover, note: e.target.value });
            }} />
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
          busy={busy}
          lost
          submit={<SendButton label={t('inventory.leftover.retry')} busy={busy} running={busyAt === 'leftover'} lost onClick={retryRecount} />}
        >
          <p className="inv__cancelwarn">{t('inventory.leftover.saved_body')}</p>
        </FormDialog>
      )}
      {large !== null && (
        <LargeDialog
          name={nameOf(large.stock_item_id)}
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
