import { useEffect, useRef } from 'react';
import type { OwnerLeakKind, OwnerLeakKindView, OwnerLeaksView, OwnerShift } from '@pos/domain';
import { Icon } from '../../components/Icon';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { dt } from '../desk/i18n';
import type { OwnerApi } from './api';
import { clock, dataAt, datesBetween, dayMonth, localDate, times, weekdayName } from './format';
import { KIND_ICON, kindLabel, reasonLabel, staffName } from './labels';
import type { OwnerFocus, OwnerRange } from './OwnerView';
import { Amt, BuildingCard, Card, DeltaChip, dimsOpen, Ltr, Missing, NoDataCard, NotLiveBanner, Rs, scrollInContent, Tile, Tx, useLanding } from './parts';
import { RangeChips } from './RangeChips';
import { spanLabel, type RangeHead } from './rangeLabel';
import { useHead, useRead } from './useRead';

// 07 v0.9.3 §3.4, §3.5, §8 Leakage tab; frames CF-Leakage*: the total (with its help: void value is not on the day
// report), one row per kind in a fixed order (kinds with nothing sit last, "None today"), each opening its detail:
// asked by / approved by in name order with the team median (never ranked), the reasons with "Other", and every
// evidence row newest first (≤ 50 per kind and day). Then cash per shift, payments to check (open day only) and
// waste by stock item. A Needs-your-eye tap lands here on its kind with its row marked (A2); a row older than the
// newest 50 opens the kind with "Older than the newest 50 rows".

const isLeakKind = (k: string | null | undefined): k is OwnerLeakKind =>
  k === 'discount' || k === 'comp' || k === 'reopen' || k === 'return' || k === 'void' || k === 'unpaid_handover' || k === 'cash_short' || k === 'not_received' || k === 'waste';

export function Leakage({
  api,
  range,
  today,
  yesterday,
  onRange,
  focus,
  onFocus,
  onHead,
}: {
  api: OwnerApi;
  range: OwnerRange;
  today: string;
  /** v0.9.6 §20: the business date before today */
  yesterday: string;
  onRange: (r: OwnerRange) => void;
  focus: OwnerFocus | null;
  onFocus: (f: OwnerFocus | null) => void;
  onHead?: (head: RangeHead | null) => void;
}) {
  const [state, retry] = useRead(`${range.from}..${range.to}`, () => api.leaks(range.from, range.to));
  useHead(state, onHead);
  const open = isLeakKind(focus?.kind) ? focus!.kind : null;
  // Q07-11: leaving a drill re-reads the list at once
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current !== null && open === null) retry();
    wasOpen.current = open;
  }, [open, retry]);
  return (
    <div className="ov-leakage">
      {open === null && <RangeChips range={range} today={today} yesterday={yesterday} onRange={onRange} refused={state.status === 'error' && state.error.kind === 'range'} />}
      {state.status === 'loading' && <p className="ov-loading">{t('owner_view.loading')}</p>}
      {state.status === 'error' && state.error.kind === 'no_data' && <NoDataCard />}
      {state.status === 'ok' && state.data.building && <BuildingCard left={state.data.left} />}
      {state.status === 'error' && state.error.kind !== 'range' && state.error.kind !== 'no_data' && (
        <section className="ov-card ov-error" role="alert" data-state="error">
          <h2>{t('owner_view.error.title')}</h2>
          <p>{t(api.where === 'cloud' ? 'owner_view.error.body_cloud' : 'owner_view.error.body_hub')}</p>
          <button type="button" className="pos-btn pos-btn--primary" onClick={retry}>
            {t('owner_view.retry')}
          </button>
        </section>
      )}
      {state.status === 'ok' &&
        !state.data.building &&
        (open !== null ? (
          <KindDetail view={state.data.view} vs={vsLabel(state.data.view, range)} kind={open} span={spanLabel(range)} dated={range.from !== range.to} focus={focus!} stale={state.stale} onBack={() => onFocus(null)} />
        ) : (
          <LeakList view={state.data.view} vs={vsLabel(state.data.view, range)} isToday={range.from === today && range.to === today} dated={range.from !== range.to} stale={state.stale} focus={focus} onOpen={(kind) => onFocus({ kind, ref: null, older: false })} />
        ))}
    </div>
  );
}

/** Q07-21: one date → "vs a usual whole Friday"; several → "vs usual for these 7 days" (G-10: the usual sums each
 * date's whole-day mean, so it is the range's usual, never one weekday's). */
function vsLabel(view: OwnerLeaksView, range: OwnerRange): string {
  const n = datesBetween(range.from, range.to);
  if (n > 1) return fill(t('owner_view.vs_range'), { n: String(n) });
  return fill(t('owner_view.vs_day'), { wd: weekdayName(view.baselines[0]?.weekday ?? 0) });
}

function LeakList({
  view,
  vs,
  isToday,
  dated,
  stale,
  focus,
  onOpen,
}: {
  view: OwnerLeaksView;
  /** What the usual is (Q07-21). */
  vs: string;
  /** QA1 MINOR: "None today" only when the range is today; "None" for any other range. */
  isToday: boolean;
  dated: boolean;
  stale: boolean;
  focus: OwnerFocus | null;
  onOpen: (k: OwnerLeakKind) => void;
}) {
  // Q07-61: nothing leaked yet → no "× usual" chip, only the usual beside "Rs 0"
  const x = view.total_minor === null || view.total_minor === 0 ? null : times(view.total_minor, view.total_usual_minor);
  const kinds = view.kinds;
  const shown = kinds === null ? [] : [...kinds.filter((k) => k.value_minor !== 0 || k.count !== 0), ...kinds.filter((k) => k.value_minor === 0 && k.count === 0)];
  const asOf = clock(dataAt(view), view.utc_offset_ms);
  return (
    <div className={stale || dimsOpen(view) ? 'is-stale' : undefined}>
      <NotLiveBanner head={view} />
      <section className="ov-hero ov-hero--leak" data-card="leak-total">
        <header className="ov-hero__h">
          <span>{t('owner_view.kpi.leakage')}</span>
          <span className="ov-pill">{fill(t('owner_view.as_of'), { t: asOf })}</span>
        </header>
        <p className="ov-hero__v">{view.total_minor === null ? <Missing reason={t('owner_view.missing_old')} /> : <Rs minor={view.total_minor} />}</p>
        <div className="ov-hero__cmp">
          {x !== null ? (
            <>
              <DeltaChip lowerIsGood d={{ dir: Number(x) > 1 ? 'up' : Number(x) < 1 ? 'down' : 'same', p: 0 }}>{fill(t('owner_view.delta.times'), { x })}</DeltaChip>{' '}
              <span>
                {vs} · <Rs minor={view.total_usual_minor!} />
              </span>
            </>
          ) : view.total_usual_minor !== null && (view.total_usual_minor === 0 || view.total_minor === 0) ? (
            // Q07-41: a usual of Rs 0 is a usual (no × to show against it); Q07-61: nor against Rs 0 today
            <span data-usual-zero={view.total_usual_minor === 0 ? '' : undefined}>
              {vs} · <Rs minor={view.total_usual_minor} />
            </span>
          ) : (
            <span>{t('owner_view.no_history')}</span>
          )}
        </div>
        <p className="ov-hero__s">{t('owner_view.leak.help')}</p>
      </section>

      {kinds === null ? (
        <Card name="kinds">
          <Missing reason={t('owner_view.missing_old')} />
        </Card>
      ) : (
        <Card name="kinds">
          <ul className="ov-kinds">
            {shown.map((k) => {
              const none = k.value_minor === 0 && k.count === 0;
              if (none) {
                return (
                  <li key={k.kind} className="ov-kind is-zero" data-kind={k.kind}>
                    <span>{kindLabel(k.kind)}</span>
                    <span>{t(isToday ? 'owner_view.leak.none_today' : 'owner_view.leak.none')}</span>
                  </li>
                );
              }
              const kx = times(k.value_minor, k.usual_minor);
              return (
                <li key={k.kind}>
                  <button type="button" className="ov-kind" data-kind={k.kind} onClick={() => onOpen(k.kind)}>
                    <Tile icon={KIND_ICON[k.kind]} tone={k.kind === 'cash_short' ? 'urgent' : 'plain'} />
                    <span className="ov-kind__t">
                      <b>{kindLabel(k.kind)}</b>{' '}
                      <span className="ov-kind__s">
                        {fill(t('owner_view.k.n'), { n: String(k.count) })}
                        {kx !== null && ` · ${fill(t('owner_view.delta.times'), { x: kx })}`}
                        {k.kind === 'void' && (k.after_print_count ?? 0) > 0 && ` · ${fill(t('owner_view.k.after_print_n'), { n: String(k.after_print_count) })}`}
                      </span>
                    </span>
                    <span className="ov-kind__v">
                      <Amt minor={k.value_minor} />
                    </span>
                    <Icon name="chevron" flip />
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <CashShifts view={view} hl={focus?.kind === 'cash' ? focus.ref : null} landed={focus?.kind === 'cash' && focus.section === true} dated={dated} />

      <Card name="to-verify" title={dt('mgr.verify')} landed={focus?.kind === 'to_verify' && focus.section === true}>
        {view.to_verify === null ? (
          <Missing reason={t('owner_view.verify_closed')} />
        ) : (
          <>
            <p className="ov-big">
              <Rs minor={view.to_verify.value_minor} />
            </p>
            <p className="ov-card__p">
              {fill(t('owner_view.verify_n'), { n: String(view.to_verify.count), t: view.to_verify.oldest_at === null ? '—' : clock(view.to_verify.oldest_at, view.utc_offset_ms) })}
            </p>
          </>
        )}
      </Card>

      <Card name="waste" title={t('owner_view.waste_items')}>
        {view.waste === null ? (
          <Missing reason={t('owner_view.missing_old')} />
        ) : Object.keys(view.waste.by_item).length === 0 && ((view.waste as { unvalued_count?: number }).unvalued_count ?? 0) === 0 ? (
          <p className="ov-card__p" data-waste-none>
            {t('owner_view.leak.none')}
          </p>
        ) : (
          <>
            <ul className="ov-rows">
              {Object.entries(view.waste.by_item)
                .sort((a, b) => b[1] - a[1])
                .map(([id, v]) => (
                  <li key={id} className="ov-row">
                    <Ltr>{view.names.stock_items[id] ?? `…${id.slice(-4)}`}</Ltr>
                    <Amt minor={v} />
                  </li>
                ))}
            </ul>
            {/* G-7: cooked waste froze no cost: counted, never shown as Rs 0 */}
            {((view.waste as { unvalued_count?: number }).unvalued_count ?? 0) > 0 && (
              <p className="ov-card__p" data-unvalued>
                {fill(t('owner_view.waste_unvalued'), { n: String((view.waste as { unvalued_count?: number }).unvalued_count) })}
              </p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function shiftLine(view: OwnerLeaksView, s: OwnerShift) {
  const off = view.utc_offset_ms;
  const from = s.opened_at === null ? '—' : clock(s.opened_at, off);
  if (s.closed_at === null) return fill(t('owner_view.shift_open'), { t: from });
  return (
    <Tx
      k="owner_view.shift_line"
      v={{
        // Q07-84 (v0.9.8 §22): the range is one LTR run; two isolates in Urdu text read right to left (to–from)
        range: <Ltr>{`${from}–${clock(s.closed_at, off)}`}</Ltr>,
        e: s.expected_minor === null ? '—' : <Rs minor={s.expected_minor} />,
        c: s.counted_minor === null ? '—' : <Rs minor={s.counted_minor} />,
      }}
    />
  );
}

/** final kit Q07-100: the hub labels a weighed line "<name> · weighed" (no count; kg deferred, §12.3); the tag is translated. */
const WEIGHED = ' · weighed';
function EvidenceLabel({ label }: { label: string }) {
  if (!label.endsWith(WEIGHED)) return <Ltr>{label}</Ltr>;
  return (
    <>
      <Ltr>{label.slice(0, -WEIGHED.length)}</Ltr> · {t('owner_view.weighed')}
    </>
  );
}

function ShiftChip({ s }: { s: OwnerShift }) {
  if (s.closed_at === null || s.variance_minor === null) return <span className="ov-tag">{t('owner_view.shift_still_open')}</span>; // final kit Q07-103: one shift (ur ابھی کھلی)
  if (s.variance_minor === 0)
    return (
      <span className="ov-tag ov-tag--good">
        <Icon name="check" />
        {t('owner_view.exact')}
      </span>
    );
  const short = s.variance_minor < 0;
  return (
    <span className={`ov-tag ${short ? 'ov-tag--bad' : 'ov-tag--good'}`}>
      {dt(short ? 'shift.short' : 'shift.over')} <Rs minor={Math.abs(s.variance_minor)} />
    </span>
  );
}

/** `dated` (QA1 MINOR): over several dates a shift row says its date (the hub's day of its opening). */
/** Q07-8: the shift's sign-off state as the API sends it (the day report's `signoff_state`), never derived here.
 * An unknown state shows as sent. */
function signoffLabel(state: string): string {
  if (state === 'pending sign-off') return t('owner_view.signoff_wait');
  if (state === 'approved') return t('owner_view.signed_off');
  if (state === 'disputed') return t('owner_view.signoff_disputed');
  return state;
}

function CashShifts({ view, hl, landed = false, dated = false }: { view: OwnerLeaksView; hl: string | null; landed?: boolean; dated?: boolean }) {
  const ref = useScrollTo(hl);
  return (
    <Card name="cash" title={t('owner_view.cash_shifts')} aside={dt('shift.diff')} landed={landed}>
      {view.cash === null ? (
        <Missing reason={t('owner_view.missing_old')} />
      ) : (
        <ul className="ov-shifts">
          {view.cash.shifts.map((s) => {
            const marked = hl === `shift:${s.shift_id}`;
            return (
              <li key={s.shift_id} ref={marked ? ref : undefined} className={`ov-shift${marked ? ' is-hl' : ''}`} data-ref={`shift:${s.shift_id}`} aria-current={marked ? 'true' : undefined}>
                <div className="ov-shift__h">
                  <b>
                    <Ltr>{staffName(view.names, s.staff_id)}</Ltr>
                  </b>
                  <ShiftChip s={s} />
                </div>
                <p className="ov-card__p">
                  {dated && s.opened_at !== null && (
                    <>
                      <Ltr>
                        <span data-shift-date>{dayMonth(localDate(s.opened_at, view.utc_offset_ms))}</span>
                      </Ltr>
                      {' · '}
                    </>
                  )}
                  {shiftLine(view, s)}
                  {s.reason_code !== null && <> · {reasonLabel(view.names, 'cash', s.reason_code)}</>}
                  {s.state !== null && (
                    <>
                      {' · '}
                      <span data-signoff>{signoffLabel(s.state)}</span>
                    </>
                  )}
                  {s.not_received_minor > 0 && (
                    <>
                      {' · '}
                      {t('desk.s5.wallet_not_received')} <Rs minor={s.not_received_minor} />
                    </>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function useScrollTo(active: string | null) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active !== null && ref.current !== null) scrollInContent(ref.current, 'center'); // Q07-58
  }, [active]);
  return ref;
}

/** Team median of the people's figures (the line in "who asked / who approved"). */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : Math.round((v[mid - 1]! + v[mid]!) / 2);
}

/** The kinds a manager approves: their value with no approver is a "No approver" row (QA1 MINOR). */
const APPROVED: ReadonlySet<OwnerLeakKind> = new Set(['discount', 'comp', 'reopen', 'return', 'void', 'unpaid_handover']);

/** Attributed value (all but "Other") that no named approver holds; compose leaves a null approver out of `by_approver`. */
function noApproverMinor(k: OwnerLeakKindView): number {
  if (!APPROVED.has(k.kind)) return 0;
  const named = Object.values(k.by_approver).reduce((a, b) => a + b, 0);
  return Math.max(0, k.value_minor - k.unattributed_minor - named);
}

function People({ view, title, rows, none = 0 }: { view: OwnerLeaksView; title: string; rows: Record<string, number>; none?: number }) {
  const list = Object.entries(rows).sort((a, b) => staffName(view.names, a[0]).localeCompare(staffName(view.names, b[0])));
  if (list.length === 0 && none === 0) return null;
  const med = median(list.map(([, v]) => v));
  return (
    <div className="ov-people">
      <h3>{title}</h3>
      <ul className="ov-rows">
        {list.map(([id, v]) => (
          <li key={id} className="ov-row">
            <Ltr>{staffName(view.names, id)}</Ltr>
            <Amt minor={v} />
          </li>
        ))}
        {none > 0 && (
          <li className="ov-row" data-no-approver>
            <span>{t('owner_view.no_ok')}</span>
            <Amt minor={none} />
          </li>
        )}
        {/* QA1 MINOR: "The line is the team median" — a ruled row, after the names (never a rank) */}
        {med !== null && list.length > 1 && (
          <li className="ov-row ov-row--median" data-median>
            <span>
              <Tx k="owner_view.median" v={{ rs: <Rs minor={med} /> }} />
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}

function KindDetail({
  view,
  vs,
  kind,
  span,
  dated,
  focus,
  stale,
  onBack,
}: {
  view: OwnerLeaksView;
  vs: string;
  kind: OwnerLeakKind;
  /** Q07-6: the dates shown, named in the header ("Thu 10 Dec", "5 Dec – 11 Dec"). */
  span: string;
  dated: boolean;
  focus: OwnerFocus;
  stale: boolean;
  onBack: () => void;
}) {
  const k: OwnerLeakKindView | undefined = view.kinds?.find((x) => x.kind === kind);
  const hl = focus.ref;
  const found = hl !== null && k !== undefined && k.evidence.some((e) => e.ref === hl);
  // A2: a marked row that the newest 50 don't hold (ref null on E6, or a ref not in the list)
  const older = focus.older || (hl !== null && !found && kind !== 'not_received');
  const landed = hl !== null || focus.older;
  const markRef = useScrollTo(found ? hl : null);
  const section = focus.section === true && focus.kind === kind;
  const sectionRef = useLanding<HTMLElement>(section);
  const reasons = k === undefined ? [] : Object.entries(k.by_reason).sort((a, b) => b[1] - a[1]);
  return (
    <div className={stale ? 'is-stale' : undefined} data-detail={kind}>
      <button type="button" className="ov-back" onClick={onBack}>
        <Icon name="back" />
        {t('owner_view.back_leak')}
      </button>
      {k === undefined ? (
        <Card name="kind">
          <Missing reason={t('owner_view.missing_old')} />
        </Card>
      ) : (
        <>
          <section ref={sectionRef} className={`ov-hero ov-hero--leak${section ? ' is-hl' : ''}`} data-card="kind" data-landed-section={section ? '' : undefined}>
            <header className="ov-hero__h">
              <span>{kindLabel(kind)}</span>
              <span className="ov-pill" data-span>
                <Ltr>{span}</Ltr>
              </span>
            </header>
            <p className="ov-hero__v">
              <Rs minor={k.value_minor} />
            </p>
            <p className="ov-hero__s">
              {fill(t('owner_view.k.n'), { n: String(k.count) })}
              {k.usual_minor !== null ? (
                <>
                  {' · '}
                  {vs} <Rs minor={k.usual_minor} />
                </>
              ) : (
                <> · {t('owner_view.no_history')}</>
              )}
              {kind === 'void' && (k.after_print_count ?? 0) > 0 && <> · {fill(t('owner_view.k.after_print_n'), { n: String(k.after_print_count) })}</>}
            </p>
            {kind === 'void' && (
              <p className="ov-hero__s" data-void-help>
                {t('owner_view.void_help')}
              </p>
            )}
          </section>
          {landed && (
            <p className="ov-landed" role="status" data-landed>
              {t('owner_view.landed')}
            </p>
          )}
          {older && (
            <p className="ov-note" role="status" data-older>
              {t('owner_view.older_rows')}
            </p>
          )}

          {kind === 'not_received' && <CashShifts view={{ ...view, cash: view.cash === null ? null : { shifts: view.cash.shifts.filter((s) => s.not_received_minor > 0) } }} hl={hl} dated={dated} />}

          {(Object.keys(k.by_requester).length > 0 || Object.keys(k.by_approver).length > 0 || noApproverMinor(k) > 0) && (
            <Card name="people">
              <p className="ov-card__p">{t('owner_view.name_order')}</p>
              <People view={view} title={dt('trail.col.asked')} rows={k.by_requester} />
              <People view={view} title={dt('trail.col.ok')} rows={k.by_approver} none={noApproverMinor(k)} />
            </Card>
          )}

          {(reasons.length > 0 || k.unattributed_minor > 0) && (
            <Card name="reasons" title={t('owner_view.reasons')}>
              <ul className="ov-rows">
                {reasons.map(([code, v]) => (
                  <li key={code} className="ov-row">
                    <span>{reasonLabel(view.names, kind, code)}</span>
                    <Amt minor={v} />
                  </li>
                ))}
                {k.unattributed_minor > 0 && (
                  <li className="ov-row" data-other>
                    <span>{t('owner_view.other')}</span>
                    <Amt minor={k.unattributed_minor} />
                  </li>
                )}
              </ul>
            </Card>
          )}

          {k.evidence.length > 0 && (
            <Card name="evidence" title={t('owner_view.evidence')}>
              <ul className="ov-ev">
                {k.evidence.map((e) => {
                  const marked = e.ref === hl;
                  return (
                    <li key={`${e.ref}:${e.at}`} ref={marked ? markRef : undefined} className={`ov-evr${marked ? ' is-hl' : ''}`} data-ref={e.ref} aria-current={marked ? 'true' : undefined}>
                      <div className="ov-evr__h">
                        <Ltr>{clock(e.at, view.utc_offset_ms)}</Ltr>
                        <span className="ov-evr__label">
                          <EvidenceLabel label={e.label} />
                        </span>
                        <Amt minor={e.value_minor} />
                      </div>
                      <p className="ov-card__p">
                        {e.reason_code !== null && <>{reasonLabel(view.names, kind, e.reason_code)} · </>}
                        <Tx
                          k="owner_view.who_line"
                          v={{
                            a: <Ltr>{staffName(view.names, e.requester_id)}</Ltr>,
                            b: <Ltr>{staffName(view.names, e.approver_id)}</Ltr>,
                          }}
                        />
                      </p>
                      <p className="ov-evr__chips">
                        {e.after_print === true && <span className="ov-tag ov-tag--bad">{dt('trail.f.after_print')}</span>}
                        {e.approver_id !== null && e.approver_id === e.requester_id && <span className="ov-tag">{t('owner_view.self_ok')}</span>}
                        {e.approver_id === null && <span className="ov-tag">{t('owner_view.no_ok')}</span>}
                      </p>
                    </li>
                  );
                })}
              </ul>
              {k.count > k.evidence.length && <p className="ov-card__p">{fill(t('owner_view.evidence_cap'), { n: String(k.evidence.length), m: String(k.count) })}</p>}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
