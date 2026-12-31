import { useContext, type ReactNode } from 'react';
import { dt, DtText, TText } from './i18n';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { billLabel, carriedTag, withShortDate } from '../../i18n/token-label';
import { Chip, Ico, Kbd, Money, Num, Rs, Sec, Tm } from './parts';
import { ageClass, ageOf, groupRows, isLongId, payLaterKey, toPayCount, toPayRows, isPlate, partPaid, placeNumber, type AgeKind } from './model';
import type { DeskRow } from './data/types';
import { SendingCtx } from './sending';
import type { DeskIcon } from './icons.gen';

// 05 v1.0.43 DU-2 – DU-5 (frames DeskHome, DeskRush, DeskSearch, DeskSearchPhone, DeskEmpty, DeskError, DeskOffline):
// the rail — search, To pay / Paid today, the grouped rows, the takings strip and the tools dock (gen/core.py `rail`).

export const TYPE_ICON: Record<string, DeskIcon> = { dine_in: 'tables', takeaway: 'bag', parking: 'car', delivery: 'bike' };

export const rowKey = (r: Pick<DeskRow, 'bill_id' | 'seating_id' | 'order_id'>) => r.seating_id ?? r.order_id ?? r.bill_id ?? '';

/** "Table 7" / "Family 2" / "Token 50" / "Car LEA 4471" */
export function RowTitle({ r }: { r: Pick<DeskRow, 'order_type' | 'identifier' | 'place_name'> }) {
  if (r.order_type === 'dine_in')
    return r.place_name !== null ? <>{r.place_name}</> : <DtText k="bill.table" v={{ n: <Num>{placeNumber(r.identifier)}</Num> }} />;
  if (r.order_type === 'takeaway') return <DtText k="bill.token" v={{ n: <Num>{shownId(r.identifier)}</Num> }} />;
  // ⚠️ 12 v1.6 (QA) bug 20 (12 §4.3 BL-6): a delivery key reads "Delivery D12", never the parking "Car DELIVERY D12"
  if (r.order_type === 'delivery')
    return (
      <>
        {dt('desk.type.delivery')} <Num>{shownId(r.identifier)}</Num>
      </>
    );
  return <DtText k="bill.car" v={{ n: <Num>{shownId(r.identifier)}</Num> }} />;
}

export function IdBadge({ r }: { r: Pick<DeskRow, 'order_type' | 'identifier'> }) {
  // ⚠️ 08e QA P9-71: a carried bill's day stands small under its number, so the chip never pushes the amount out of the row
  // nor the name out of the bill's head ("D1" over "8 Mar"; the name beside it says "Carried")
  const id = r.identifier.replace(/^DELIVERY\s+/, '');
  const text = r.order_type === 'takeaway' || r.order_type === 'delivery' ? withShortDate(plateOf(id)).replace(/^#/, '') : shownId(r.identifier);
  const at = r.order_type === 'takeaway' || r.order_type === 'delivery' ? text.indexOf(' · ') : -1;
  return (
    <span className={`dk-id${isPlate(r) ? ' dk-id--plate' : ''}${isLongId(r.identifier) ? ' dk-id--long' : ''}${at > 0 ? ' dk-id--day' : ''}`} dir="ltr">
      {at > 0 ? (
        <>
          {text.slice(0, at)}
          <span className="dk-id__dot"> · </span>
          <small dir="auto">{text.slice(at + 3)}</small>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/** the hub writes a token "#12" and a parking key "PARKING LEA 4471 SEDAN" (open-bills `deskIdentifier`); the desk badge
 *  and title show "12" and the plate "LEA 4471" (frames DeskHome, PaidToday; build-shots A-4) */
// ⚠️ 05 v1.0.84 QA22-10: an earlier day's token "7 · 11 Dec", never "7 2026-12-11"
// ⚠️ 12 v1.6 (QA) bug 20: a delivery key "DELIVERY D12" shows "D12" (its title adds "Delivery")
// ⚠️ 12 v1.6 D-28 (R3-15): a carried delivery key "DELIVERY D1 2026-12-21" shows "D1 · Carried · 21 Dec"
export const shownId = (identifier: string) =>
  /^DELIVERY\s+/.test(identifier) ? carriedTag(identifier.replace(/^DELIVERY\s+/, '')) : withShortDate(plateOf(identifier)).replace(/^#/, '');
/** the plate of the hub's parking label "PARKING LEA 4471 SEDAN" → "LEA 4471"; any other identifier as it is */
export const plateOf = (identifier: string) => identifier.replace(/^PARKING\s+(.*?)\s*\S+$/, '$1');
/** ⚠️ 05 v1.0.55 QA5-18 (R5-18): a bill's name in a list (the manager's phone, To verify, day close, Today so far) —
 *  "Token 7" (never "#7"), a plate, a table code as it is; the one shared helper */
export const idName = (identifier: string) => billLabel(plateOf(identifier)) ?? '—';

function AgeText({ kind, min }: { kind: AgeKind; min: number }) {
  if (min === 0) return <>{dt('desk.just_now')}</>;
  const k = kind === 'asked' ? 'desk.asked' : kind === 'counter' ? 'desk.at_counter' : 'desk.open_for';
  return <DtText k={k} v={{ n: <Num>{min}</Num> }} />;
}

export interface RowExtras {
  /** lane U2: minutes since this desk asked a manager (the waiting chip); absent = the row's age */
  waitedMin?: number;
  extraChip?: ReactNode;
  /** ⚠️ 05 v1.0.47 QA-29 (F7): the picked method's due on the open bill's row (the hub's figure); absent = the row's */
  amount?: number;
  /** ⚠️ 05 v1.0.71 QA13-19a: a closed (paid) bill's row in the search results — no age ("open N min"); its chip says when it was paid */
  closed?: boolean;
}

/** ⚠️ 05 v1.0.72 QA14-21 (MINOR): the carried group's title — "From DR-0001" when every row came from one same-date day
 *  (the hub's `from_dr`), else "From yesterday" (another date, mixed days, or an older hub) */
export function carriedLabel(rows: ReadonlyArray<{ from_dr?: string }>): string {
  const dr = rows[0]?.from_dr;
  return dr !== undefined && rows.every((r) => r.from_dr === dr) ? fill(t('q.from_dr'), { dr }) : t('q.yesterday');
}

export function BillRow({ r, now, sel, quiet, dense, extras, onPick }: { r: DeskRow; now: number; sel: boolean; quiet?: boolean; dense?: boolean; extras?: RowExtras; onPick: () => void }) {
  const age = ageOf(r, now);
  const sending = useContext(SendingCtx);
  const chips: ReactNode[] = [];
  if (partPaid(r)) chips.push(<Chip key="p" tone="info" icon="split">{dt('desk.badge.partly')}</Chip>);
  if (r.has_open_request)
    chips.push(
      <Chip key="w" tone="info" icon="clock">
        {dt('desk.badge.waiting')} · <Num>{`${extras?.waitedMin ?? age.min}′`}</Num>
      </Chip>,
    );
  // ⚠️ 05 v1.0.76 QA17-9: the row says it is back (it keeps its place, no jump)
  if (r.approved) chips.push(<Chip key="a" tone="ok" icon="check">{t('billing.desk.badge_back')}</Chip>);
  if (r.block_reasons.includes('void_pending')) chips.push(<Chip key="v" tone="warn" icon="warn">{dt('desk.badge.void')}</Chip>);
  else if (r.block_reasons.length > 0) chips.push(<Chip key="b" tone="warn" icon="warn">{dt('desk.badge.blocked')}</Chip>);
  if (r.ready) chips.push(<Chip key="r" tone="ok" icon="check">{dt('desk.badge.ready')}</Chip>);
  // ⚠️ 05 v1.0.90 QA25-10 (lead ruling): an unpaid takeaway whose food is still being made is To pay too — said on its row
  // ⚠️ 05 v1.0.91 QA26-11: a counter-only token reads "Pay later · ready" (its slip and the Pass: Ready now)
  const later = payLaterKey(r);
  if (later !== null) chips.push(<Chip key="l" tone={later === 'billing.desk.pay_later_ready' ? 'ok' : 'info'} icon={later === 'billing.desk.pay_later_ready' ? 'check' : 'clock'}>{t(later)}</Chip>);
  // ⚠️ 05 v1.0.64 D2: a round sent after the ask shows before the cashier takes money (clears on a check bill)
  if (r.new_items === true) chips.push(<Chip key="n" tone="warn" icon="plus">{dt('desk.badge.new_items')}</Chip>);
  // 02q S-1a: worth five seconds before a card is charged
  if (r.seating_id !== null && sending.has(r.seating_id)) chips.push(<Chip key="s" tone="warn" icon="clock">{t('billing.desk.guest_sending')}</Chip>);
  // 02q X-9: chosen by the guests on their phone; the cashier takes the payment as always
  if (r.asked_mode !== undefined) chips.push(<Chip key="q" tone="info" icon="bill">{fill(t('billing.desk.asked_mode'), { mode: r.asked_mode })}</Chip>);
  if (extras?.extraChip) chips.push(<span key="x">{extras.extraChip}</span>);
  const cls = `dk-row dk-t--${r.order_type}${sel ? ' is-sel' : ''}${r.has_open_request ? ' dk-row--wait' : ''}${quiet ? ' dk-row--quiet' : ''}`;
  return (
    <button type="button" className={cls} onClick={onPick} data-row={rowKey(r)}>
      <IdBadge r={r} />
      <span className="dk-row__m">
        <b>
          <RowTitle r={r} />
          {r.who_name !== null && <> · {r.who_name}</>}
        </b>
        <small>
          <Ico n={TYPE_ICON[r.order_type] ?? 'bill'} />
          {dt(`desk.type.${r.order_type}`)}
          {extras?.closed !== true && (
            <>
              {' · '}
              <span className={ageClass(age)}>
                <AgeText {...age} />
              </span>
            </>
          )}
        </small>
        {chips.length > 0 && (
          <span className="row dk-x-gap6">
            {chips}
          </span>
        )}
      </span>
      <span className="dk-row__r">
        {/* 02q QA P1-33 (05 §3.5 (7)): more is paid than the bill costs now — what goes back, never a minus */}
        {extras?.amount === undefined && r.due_minor < 0 ? (
          <>
            <Money m={-r.due_minor} />
            <small data-row-give-back="">{dt('reopen.give_back')}</small>
          </>
        ) : (
          <Money m={extras?.amount ?? r.due_minor} />
        )}
        {partPaid(r) && !dense && (
          <small>
            {dt('bill.paid_part')} <Rs m={r.paid_minor} />
          </small>
        )}
        {dense && chips[0]}
      </span>
    </button>
  );
}

export type RailMode = 'normal' | 'empty' | 'error' | 'offline' | 'loading';
export type RailSeg = 'pay' | 'paid';

export interface RailProps {
  rows: readonly DeskRow[];
  /** search results (null = no search typed) */
  search: { q: string; hits: readonly DeskRow[]; phone: string | null; paidToday?: ReactNode; paidAny?: boolean; paidCount?: number } | null;
  mode: RailMode;
  rush: boolean;
  now: number;
  asOf: string | null;
  selKey: string | null;
  seg: RailSeg;
  paidCount: number | null;
  /** the Paid today list (U2), drawn under the segment */
  paidList?: ReactNode;
  /** ⚠️ 05 v1.0.47 QA-29 (F7): the picked bill's row shows this method's due */
  selAmount?: number | null;
  /** ⚠️ 05 v1.0.47 QA-22: card-kind modes only; `wallet_minor` the static-QR modes (null = no wallet mode); `unverified`
   *  the shift's wallet payments not yet verified (null = none) */
  takings: { card_minor: number | null; wallet_minor?: number | null; unverified?: { count: number; amount_minor: number } | null; bills: number | null; due_minor: number | null };
  onPick: (r: DeskRow) => void;
  onSeg: (s: RailSeg) => void;
  onRetry: () => void;
  onSearchFocus: () => void;
  /** ⚠️ 05 v1.0.48 QB-5: the search field's text and its keys (Enter / Esc / arrows) */
  query?: string;
  onQuery?: (q: string) => void;
  onQueryKey?: (k: 'Enter' | 'Escape' | 'ArrowDown' | 'ArrowUp') => void;
  onTool: (tool: 'drawer' | 'petty' | 'drop' | 'shift') => void;
  /** lane U2: row key → minutes since this desk asked a manager */
  waitedMin?: Record<string, number>;
  /** ⚠️ 05 v1.0.47 QA-29 (F23): my own requests still waiting, with Take back (above the takings strip) */
  mine?: ReactNode;
  /** ⚠️ 05 v1.0.70 QA12-3: the approved returns still to give back — always first on To pay (never hidden) */
  giveBacks?: ReactNode;
  /** ⚠️ 05 v1.0.71 QA13-18: the give-backs listed now (the search's matches) and all waiting (the To pay badge counts them) */
  giveBackCount?: { shown: number; waiting: number };
  /** ⚠️ 12 v1.5 §8 desk Riders (task 11b): the Riders section (Q2 `rider-cash`), on To pay after the give-backs */
  riders?: ReactNode;
  /** ⚠️ 14 v0.3 P-21 */
  suppliers?: (seg: RailSeg) => ReactNode;
}

export function Rail(p: RailProps) {
  const groups = groupRows(p.rows);
  // ⚠️ 05 v1.0.76 QA17-9 (was D-2 "back at the top"): an approved bill keeps its place — one order on every counter
  // (oldest asked first by its original time); its "Back · approved" badge says it is back
  const ex = (r: DeskRow): RowExtras => ({
    ...(p.waitedMin?.[rowKey(r)] !== undefined ? { waitedMin: p.waitedMin[rowKey(r)] } : {}),
    ...(p.selAmount != null && p.selKey === rowKey(r) ? { amount: p.selAmount } : {}),
  });
  const row = (r: DeskRow, o: { quiet?: boolean; dense?: boolean; extraChip?: ReactNode } = {}) => (
    <BillRow key={rowKey(r)} r={r} now={p.now} sel={p.selKey === rowKey(r)} quiet={o.quiet} dense={o.dense} extras={{ ...ex(r), extraChip: o.extraChip }} onPick={() => p.onPick(r)} />
  );

  // ⚠️ 05 v1.0.74 QA16-22 (MINOR): the bills not asked yet — a table is "Still eating · no bill asked"
  // ⚠️ 05 v1.0.90 QA25-10 (lead ruling; was QA16-22's "Takeaway · being made" heading here): a takeaway / parking token
  // not paid is To pay whatever its food (groupRows) — only tables are left here
  const notAsked = (rows: readonly DeskRow[], dense: boolean): ReactNode =>
    rows.length > 0 && (
      <>
        <Sec icon="tables" count={rows.length}>
          {dt('desk.g.not_asked')}
        </Sec>
        {rows.map((r) => row(r, { quiet: true, ...(dense ? { dense: true } : {}) }))}
      </>
    );

  let body: ReactNode;
  if (p.seg === 'paid' && p.paidList !== undefined) body = p.paidList;
  else if (p.mode === 'error')
    body = (
      <div className="tk-empty dk-x-pt110">
        <div className="tk-empty__ic dk-x-icdanger">
          <Ico n="warn" />
        </div>
        <b>{dt('desk.failed')}</b>
        {p.asOf !== null && <p><DtText k="desk.as_of" v={{ t: <Tm>{p.asOf}</Tm> }} /></p>}
        <button type="button" className="tk-btn tk-btn--lg" onClick={p.onRetry}>
          <Ico n="repeat" />
          {dt('desk.retry')}
        </button>
      </div>
    );
  // ⚠️ 05 v1.0.62 QA9-15 (R9-15): the first read is not back yet — "Loading…", never "No bills to pay" for 2 s
  else if (p.mode === 'loading' && p.rows.length === 0)
    body = (
      <div className="tk-empty dk-x-pt120" data-rail-loading>
        <b>{t('common.loading')}</b>
      </div>
    );
  else if (p.mode === 'empty' || (p.mode === 'normal' && p.rows.length === 0))
    body = (
      <div className="tk-empty dk-x-pt120">
        <div className="tk-empty__ic">
          <Ico n="bill" />
        </div>
        <b>{dt('desk.empty_t')}</b>
        <p>{dt('desk.empty_p')}</p>
      </div>
    );
  else if (p.search !== null) {
    const s = p.search;
    body = (
      <>
        {s.phone !== null ? (
          <Sec icon="phone" count={s.hits.length}>
            <DtText k="desk.found_phone" v={{ n: <Num>{s.phone}</Num> }} />
          </Sec>
        ) : (
          <Sec icon="search">
            <DtText k="desk.found" v={{ n: <Num>{s.hits.length + (s.paidCount ?? 0) + (p.giveBackCount?.shown ?? 0)}</Num> }} />
          </Sec>
        )}
        {s.hits.length === 0 && s.paidAny !== true && (p.giveBackCount?.shown ?? 0) === 0 && <div className="tk-hint">{dt('desk.nothing')}</div>}
        {s.hits.map((r) => row(r, { extraChip: s.phone !== null ? <Chip icon="phone">{`•••• ${s.phone}`}</Chip> : undefined }))}
        {s.paidToday}
        <div className="tk-hint">
          <Ico n="info" cls="ico ico--sm" />
          {s.phone !== null ? (
            dt('desk.phone_hint')
          ) : (
            <>
              <Kbd k="Enter" /> {dt('desk.keys.open')} · <Kbd k="↓" /> <Kbd k="↑" />
            </>
          )}
        </div>
      </>
    );
  } else if (p.rush) {
    // ⚠️ 05 v1.0.70 QA7-2 flake (root cause): a rush lists EVERY bill, dense — no "{n} more" cut. The desk turns rush on
    // by itself at 12 asked bills, and the cut hid every asked bill past the 13th, oldest first: a new token on a busy
    // counter was not on the rail at all.
    const all = toPayRows(groups);
    body = (
      <>
        <Sec icon="clock" count={groups.asked.length} tone="danger">
          {dt('desk.g.asked')}
        </Sec>
        {all.map((r) => row(r, { dense: true }))}
        {/* ⚠️ 05 v1.0.68 QA7-2 flake (root cause, with QA11-1): in a rush the "not asked" bills (a pay-later token whose food
            is not ready) were never listed — the row was there while searched and gone once the search was cleared. Every
            open bill is on the rail when the search is empty; the not-asked ones follow the asked list. */}
        {notAsked(groups.eating, true)}
      </>
    );
  } else
    body = (
      <>
        {p.mode === 'offline' && p.asOf !== null && (
          <div className="tk-hint dk-x-icdanger">
            <Ico n="wifioff" cls="ico ico--sm" />
            <DtText k="desk.as_of" v={{ t: <Tm>{p.asOf}</Tm> }} />
          </div>
        )}
        <Sec icon="clock" count={groups.asked.length} tone="danger">
          {dt('desk.g.asked')}
        </Sec>
        {groups.asked.map((r) => row(r))}
        {groups.manager.length > 0 && (
          <>
            <Sec icon="shield" count={groups.manager.length} tone="info">
              {dt('desk.g.manager')}
            </Sec>
            {groups.manager.map((r) => row(r))}
          </>
        )}
        {/* ⚠️ 05 v1.0.65 QA10-6 (R10-6): an earlier day's unpaid bills, apart ("From yesterday"), never mixed into today's */}
        {groups.yesterday.length > 0 && (
          <div data-from-yesterday="">
            <Sec icon="clock" count={groups.yesterday.length} tone="warn">
              {carriedLabel(groups.yesterday)}
            </Sec>
            {groups.yesterday.map((r) => row(r))}
          </div>
        )}
        {notAsked(groups.eating, false)}
      </>
    );

  return (
    <aside className="dk-rail">
      {/* ⚠️ 05 v1.0.51 QE-1 (R3-16, R3-15): the alert strip's slot — one fixed-height line, always there (the shell fills
          it, alerts/DeskStrip.tsx), so nothing floats over the desk and the rail never jumps */}
      <div className="dk-alerts" data-alert-strip="" />
      <div className="dk-rail__top">
        {/* ⚠️ 05 v1.0.48 QB-5 (R2-4): a real text field — a click focuses it and what is typed is its text (never a
            desk hotkey or "Customer gave"); Enter opens the top hit, Esc clears it and gives the keys back */}
        <div className="tk-search is-focus" onClick={(e) => (e.currentTarget.querySelector('input')?.focus(), p.onSearchFocus())} role="search">
          <Ico n="search" />
          <input
            type="search"
            dir="ltr"
            data-q
            className="dk-x-typed"
            aria-label={dt('desk.search')}
            placeholder={dt('desk.search')}
            autoComplete="off"
            value={p.query ?? p.search?.q ?? ''}
            onChange={(e) => p.onQuery?.(e.target.value.slice(0, 40))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (e.key === 'Escape') e.currentTarget.blur();
                p.onQueryKey?.(e.key);
              }
            }}
          />
          <Kbd k="Esc" />
        </div>
        <div className="dk-seg">
          <button type="button" className={p.seg === 'pay' ? 'is-sel' : ''} onClick={() => p.onSeg('pay')}>
            {dt('desk.to_pay')}
            <span className="tk-chip tk-chip--brand num">{p.mode === 'error' ? 0 : toPayCount(groups) + (p.giveBackCount?.waiting ?? 0)}</span>
          </button>
          <button type="button" className={p.seg === 'paid' ? 'is-sel' : ''} onClick={() => p.onSeg('paid')}>
            {t('billing.desk.paid_my_shift')}
            <span className="tk-chip  num">{p.paidCount ?? 0}</span>
          </button>
        </div>
      </div>
      <div className={`dk-list${p.rush && p.search === null ? ' dk-list--dense' : ''}`}>
        {p.seg === 'pay' && p.mode !== 'error' && p.giveBacks}
        {p.seg === 'pay' && p.mode !== 'error' && p.riders}
        {p.search === null && p.mode !== 'error' && p.suppliers?.(p.seg)}
        {body}
        {/* ⚠️ 08e QA P9-72: while the search is open the bills it found stand on top, the suppliers under them */}
        {p.search !== null && p.mode !== 'error' && p.suppliers?.(p.seg)}
      </div>
      {p.mine}
      {/* ⚠️ 05 v1.0.114 BD-6 (08e QA P9-80): from Rs 100,000 on the figures are set smaller, so no digit is cut */}
      <div className={`dk-take${p.takings.wallet_minor != null ? ' dk-take--4' : ''}${Math.max(p.takings.card_minor ?? 0, p.takings.wallet_minor ?? 0, p.takings.due_minor ?? 0) >= 10_000_000 ? ' dk-take--big' : ''}`}>
        <div>
          <small>{dt('desk.take.card')}</small>
          {p.takings.card_minor === null ? <span className="money">—</span> : <Money m={p.takings.card_minor} />}
        </div>
        {p.takings.wallet_minor != null && (
          <div>
            <small>{t('billing.desk.take_wallets')}</small>
            <Money m={p.takings.wallet_minor} />
            {p.takings.unverified != null && (
              <small className="dk-take__verify" data-unverified>
                <TText k="billing.desk.take_to_verify" v={{ amount: <Rs m={p.takings.unverified.amount_minor} />, n: <Num>{p.takings.unverified.count}</Num> }} />
              </small>
            )}
          </div>
        )}
        <div>
          <small>{dt('desk.take.bills')}</small>
          <Num>{p.takings.bills ?? '—'}</Num>
        </div>
        <div>
          <small>{dt('desk.take.due')}</small>
          {p.takings.due_minor === null ? <span className="money">—</span> : <Money m={p.takings.due_minor} />}
        </div>
      </div>
      <div className="dk-dock">
        <button type="button" className="tk-btn" onClick={() => p.onTool('drawer')}>
          <Ico n="drawer" />
          {dt('desk.tool.drawer')}
        </button>
        <button type="button" className="tk-btn" onClick={() => p.onTool('petty')}>
          <Ico n="cash" />
          {dt('desk.tool.petty')}
        </button>
        {/* ⚠️ 05 v1.0.50 R3-Q4 (MUST RUN 6): Cash to safe always, not only above the drawer limit */}
        <button type="button" className="tk-btn" onClick={() => p.onTool('drop')} data-tool="drop">
          <Ico n="lock" />
          {t('billing.drop.title')}
        </button>
        <button type="button" className="tk-btn" onClick={() => p.onTool('shift')}>
          <Ico n="user" />
          {dt('desk.tool.shift')}
        </button>
      </div>
    </aside>
  );
}
