import { useEffect, useMemo, useRef, useState } from 'react';
import type { HubError } from '../../../../../api/hub-admin';
import { newUlid } from '../../../../../app/ulid';
import { t, type MessageKey } from '../../../../../i18n';
import { errorKey, fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { CloseX, Dialog } from '../../../../alerts/ui';
import { activeModes } from '../../../../billing/BillScreen';
import { minorOf } from '../../../../desk/format';
import { NoteGrid, useNoteCount } from '../../../../desk/note-count';
// ⚠️ 12 v1.6 pre-pilot 4: the settle sheet's own width and note-count columns
import '../../../../../../../../packages/ui-kit/components/staff-12-delivery-settle.css';
import { Chip, Ico, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PERMIT_POLL_MS, permitStateOf } from '../intake/use-intake';
import { deliveryDetailApi } from '../detail/api';
import { CAME_BACK_REASONS } from '../detail/model';
import { CameBackRow } from './CameBackRow';
import { cashModes, type RiderCash } from './model';
import { cameBackStops, doorModesOf, settleCount, settledHere, settlePayload, settleReady, SHORT_REASONS, type SettleReady, type SettleTaps, type ShortReason, type StopAnswer } from './settle-model';
import { billingApi } from '../../../../billing/api';
import { asksFinalPermit, finalButtons, fiscalizeField, pickFinal, plainFinal } from '../../../../billing/final-choice';
import { FinalBillLabel, FinalChoiceRow } from '../../../../billing/FinalChoiceRow';
import { useFinalChoice } from '../../../../billing/useFinalChoice';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (§11 task 11b; frames RiderReturn, RiderReturnFix,
// SettleExact, SettleShort, SettleWaiting, SettleApproved, SettleDone, BuyerId): settling a rider at the desk (owner
// 12-Q40 (19): desk only, tablet later). "Only tap what went wrong": a key paid another way at the door (S-12, the
// modes Q2 lists for it) or a buyer ID (S-5); the cash is counted by notes (the shared NoteCount) or typed. Exact /
// extra settle at once; a short asks a manager with its reason (S-6: every short, owner 12-Q37 — the canvas's
// "over Rs 100" line is not used) and the rider keeps the cash until the answer (owner 12-Q17); the answer shows at
// once (01d `alert_closed`, the 15 s my-requests read as the fallback); approved → settle again with the approval
// (same attempt, same count); take back = WithdrawRequest and count again. Refused-item returns on a delivered key are not offered here.
// ⚠️ 12r v0.10 RC-5, RC-8 (frames RiderBag, RiderNoBag): the bags that came back and every OUT stop are asked before the
// total. "Came back" is marked with #4 when she presses Settle, then #8 without it; Q2 is read again while she counts (his
// phone's taps, an answer about a bag), and what she typed stays.
// ⚠️ 05 v1.0.101 FB-7 / v1.0.103 FB-12: the "Final with PRA / Final bill" choice above the footer — one choice per
// settle, sent as `fiscalize` (12 v1.6 FB-D1); greyed while a door payment's mode has no authority code (05-Q4).

const R_KEY: Record<ShortReason, MessageKey> = { counted_wrong: 'ds.r.counted_wrong', change_given: 'ds.r.change_given', lost: 'ds.r.lost', other: 'ds.r.other' };
const NEED_KEY: Record<Exclude<SettleReady, 'ok'>, MessageKey> = {
  bags: 'ds.need.bags',
  stops: 'ds.need.stops',
  stop_reason: 'ds.need.stop_reason',
  stop_note: 'ds.need.short_note',
  nothing: 'ds.need.nothing',
  count: 'ds.need.count',
  short_reason: 'ds.need.short_reason',
  short_note: 'ds.need.short_note',
  door_reference: 'ds.need.door_reference',
};

// ⚠️ 05 v1.0.103 FB-13 (1): `final` = the wait / approve is the Final bill request (sent back as approval_alert_id)
type Phase = { k: 'count' } | { k: 'waiting'; alert_id: string; waiting_for: string[]; final?: true } | { k: 'approved'; alert_id: string; final?: true } | { k: 'done'; given_minor: number; orders: number; short_minor: number; owed: boolean };

function errText(e: HubError, r: RiderCash): string {
  if (e.kind !== 'api') return t('errors.UNKNOWN');
  if (e.code === 'DELIVERY_NOT_SETTLEABLE') {
    const d = e.details as { order_id?: string; blocker?: string } | undefined;
    const label = r.deliveries.find((x) => x.order_id === d?.order_id)?.token_label;
    const token = label !== undefined ? carriedTag(label) : (d?.order_id ?? ''); // ⚠️ 12 v1.6 D-28 (R3-15)
    return fill(t('ds.not_settleable'), { token, why: d?.blocker !== undefined ? t(errorKey(d.blocker)) : t(errorKey(e.code)) });
  }
  return t(errorKey(e.code));
}

export function RiderSettle(p: { rider: RiderCash; next: RiderCash | null; onClose(): void; onNext(staff_id: string): void; onChanged(): void }) {
  const shell = useShell();
  const [r, setR] = useState(p.rider);
  const snapshot = shell.config.snapshot();
  const modes = activeModes(snapshot);
  const cash = cashModes(modes)[0] ?? null;
  const nc = useNoteCount();
  const [typed, setTyped] = useState<string | null>(null);
  // ⚠️ 12 v1.6 (QA R3-18): "Type amount" puts the cursor in the Amount field once it shows — the digits typed next are
  // its own (the tapped button kept the focus, so they went to the desk's search behind the sheet)
  const typedBox = useRef<HTMLInputElement>(null);
  const typing = typed !== null;
  useEffect(() => {
    if (typing) typedBox.current?.focus();
  }, [typing]);
  const [taps, setTaps] = useState<SettleTaps>({ door_paid: {}, buyers: {}, stops: {} });
  const [fix, setFix] = useState<string | null>(null);
  const [reason, setReason] = useState<ShortReason | null>(null);
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<Phase>({ k: 'count' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // one attempt per count: the approval re-send must carry the same attempt and the same sets (S-7)
  const ids = useRef({ settlement_id: newUlid(), attempt_id: newUlid() });
  // 12r RC-5: a fresh Q2 is taken only while she counts; a waiting or approved request keeps the sets it was asked for (S-7)
  const counting = phase.k === 'count';
  useEffect(() => {
    if (counting && !busy) setR(p.rider);
  }, [counting, busy, p.rider]);
  const [noBag, setNoBag] = useState<string | null>(null);
  /** the stops #4 has marked in this sheet: a second try never sends them again */
  const marked = useRef(new Set<string>());
  const finalChoice = useFinalChoice(useMemo(() => billingApi(shell.api), [shell.api]));
  const [finalPick, setFinalPick] = useState<boolean | null>(null);
  const finals = finalButtons(finalChoice, 'delivery', [...(cash === null ? [] : [cash.mode_id]), ...Object.values(taps.door_paid).map((x) => x.mode_id)]);
  const finalNow = pickFinal(finals, finalPick);
  const finalPermit = useRef<string | null>(null); // ⚠️ 05 v1.0.103 FB-13 (1)

  const given = typed !== null ? minorOf(Number(typed === '' ? 0 : typed)) : nc.total_minor;
  const { should_minor, verdict } = settleCount(r, taps, given);
  const ready = settleReady(r, taps, given, { reason, note });
  const here = settledHere(r, taps);
  const backs = cameBackStops(r, taps);
  const onlyBacks = backs.length > 0 && here.length === 0 && r.floats.length === 0;
  const canBack = shell.permissions.allowed('dispatch-delivery');
  const openBag = r.came_back.find((c) => c.order_id === noBag && c.bag === 'waiting');
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);
  const modeName = (id: string) => modes.find((x) => x.mode_id === id)?.name ?? id;

  const send = async (approval?: string) => {
    if (busy || cash === null || ready !== 'ok') return;
    if (!onlyBacks && finalNow === null && finals[0]?.fiscalize !== undefined) return setErr(finals[0].disabled_reason); // 05-Q4
    setBusy(true);
    setErr(null);
    // 12r RC-5: the stops that came back first; one that fails stops here, before any money
    for (const d of backs) {
      const a = taps.stops[d.order_id];
      if (marked.current.has(d.order_id) || a?.kind !== 'came_back' || a.reason === null) continue;
      const back = await deliveryDetailApi(shell.api)
        .cameBack({ order_id: d.order_id, trip_id: d.trip_id, came_back_id: newUlid(shell.clock.nowMs()), reason: a.reason, ...(a.note.trim() === '' ? {} : { note: a.note.trim() }) })
        .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
      if (!back.ok) {
        setBusy(false);
        setErr(`${carriedTag(d.token_label)}: ${t(back.error.kind === 'api' ? errorKey(back.error.code) : 'errors.UNKNOWN')}`);
        return p.onChanged();
      }
      marked.current.add(d.order_id);
    }
    if (onlyBacks) {
      p.onChanged();
      return p.onClose();
    }
    // ⚠️ 05 v1.0.103 FB-13 (1): an approved Final bill request is this settle's permit (kept for a short asked after it)
    const forFinal = phase.k === 'approved' && phase.final === true;
    if (forFinal && approval !== undefined) finalPermit.current = approval;
    const short = approval !== undefined && !forFinal ? { short_approval_alert_id: approval } : {};
    const body = settlePayload(r, taps, given, { reason, note }, { ...ids.current, mode_id: cash.mode_id, ...short });
    const permit = finalPermit.current === null ? {} : { approval_alert_id: finalPermit.current };
    const res = await shell.api
      .command<{ settlement_id?: string; short_minor?: number; receivable_id?: string; pending?: { alert_id: string } }>('SettleRider', { ...body, ...fiscalizeField(finalNow), ...permit })
      .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(false);
    if (!res.ok) {
      setErr(errText(res.error as HubError, r));
      return p.onChanged(); // 12r pseudocode 02: read Q2 again, what she typed stays
    }
    if (res.data.pending !== undefined) {
      const final = asksFinalPermit(finalChoice, 'delivery', finalNow, finalPermit.current !== null);
      return setPhase({ k: 'waiting', alert_id: res.data.pending.alert_id, waiting_for: [], ...(final ? { final: true as const } : {}) });
    }
    setPhase({ k: 'done', given_minor: given, orders: here.length, short_minor: res.data.short_minor ?? 0, owed: res.data.receivable_id !== undefined });
    p.onChanged();
  };

  // the wait (SettleWaiting): my-requests on open, every 15 s, on a reconnect and at once on the request's close
  const waiting = phase.k === 'waiting' ? phase.alert_id : null;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    if (waiting === null) return;
    let live = true;
    const read = async () => {
      const res = await shell.api.query<{ requests?: unknown }>('/queries/my-requests').catch(() => null);
      const cur = phaseRef.current;
      if (!live || res === null || !res.ok || cur.k !== 'waiting' || cur.alert_id !== waiting) return;
      const rows = Array.isArray(res.data?.requests) ? res.data.requests : [];
      const next = permitStateOf(rows, waiting, { alert_id: waiting, state: 'pending', waiting_for: cur.waiting_for });
      if (next.state === 'approved') setPhase({ k: 'approved', alert_id: waiting, ...(cur.final === true ? { final: true as const } : {}) });
      else if (next.state === 'pending') {
        if (next.waiting_for.join() !== cur.waiting_for.join()) setPhase({ ...cur, waiting_for: next.waiting_for });
      } else {
        setPhase({ k: 'count' });
        setErr(t(next.state === 'rejected' ? 'ds.rejected' : 'ds.gone'));
        ids.current = { settlement_id: newUlid(), attempt_id: newUlid() };
        finalPermit.current = null;
      }
    };
    void read();
    const timer = setInterval(() => void read(), PERMIT_POLL_MS);
    const off = shell.live.subscribe((msg) => {
      if (msg.kind === 'reconnect') void read();
    });
    const offClosed = onRequestClosed((id) => {
      if (id === waiting) void read();
    });
    return () => {
      live = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [waiting, shell.api, shell.live]);

  const takeBack = async () => {
    if (phase.k !== 'waiting') return;
    const res = await shell.api.command('WithdrawRequest', { alert_id: phase.alert_id }).catch(() => null);
    if (res === null || !res.ok) return setErr(t('ds.take_back_failed'));
    nc.reset();
    setTyped(null);
    setReason(null);
    setNote('');
    ids.current = { settlement_id: newUlid(), attempt_id: newUlid() };
    finalPermit.current = null;
    setPhase({ k: 'count' });
  };

  const answer = (order_id: string, a: StopAnswer) => setTaps((x) => ({ ...x, stops: { ...x.stops, [order_id]: a } }));
  const door = (order_id: string, patch: Partial<{ mode_id: string; reference: string }> | null) =>
    setTaps((x) => {
      const { [order_id]: was, ...rest } = x.door_paid;
      if (patch === null) return { ...x, door_paid: rest };
      return { ...x, door_paid: { ...rest, [order_id]: { mode_id: patch.mode_id ?? was?.mode_id ?? '', reference: patch.reference ?? was?.reference ?? '' } } };
    });
  const buyer = (order_id: string, patch: Partial<{ name: string; type: string; value: string }> | null) =>
    setTaps((x) => {
      const { [order_id]: was, ...rest } = x.buyers;
      if (patch === null) return { ...x, buyers: rest };
      return { ...x, buyers: { ...rest, [order_id]: { name: patch.name ?? was?.name ?? '', type: patch.type ?? was?.type ?? 'NTN', value: patch.value ?? was?.value ?? '' } } };
    });

  if (phase.k === 'done')
    return (
      <Dialog sheet={shell.phone || shell.portrait} labelledBy="ds-done-t" onClose={p.onClose}>
        <div data-settle-done="">
          <div className="dlg__h">
            <div className="dlg__t">
              <h2 id="ds-done-t">{fill(t('ds.done'), { name: r.name })}</h2>
              <div className="ac__who">{fill(t('ds.done_line'), { n: String(phase.orders), amount: money(phase.given_minor) })}</div>
            </div>
            <CloseX onClose={p.onClose} />
          </div>
          {phase.owed && phase.short_minor > 0 && <div className="tk-hint">{fill(t('ds.done_owes'), { name: r.name, amount: money(phase.short_minor) })}</div>}
          <div className="dlg__f">
            <button type="button" className="tk-btn tk-btn--lg" onClick={p.onClose}>
              {t('ds.close')}
            </button>
            {p.next !== null && (
              <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-settle-next={p.next.staff_id} onClick={() => p.onNext(p.next!.staff_id)}>
                {fill(t('ds.next'), { name: p.next.name })}
              </button>
            )}
          </div>
        </div>
      </Dialog>
    );

  return (
    <Dialog sheet={shell.phone || shell.portrait} labelledBy="ds-t" onClose={p.onClose} className="dl-settle-dlg">
      <div data-settle={r.staff_id}>
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id="ds-t">{fill(t('ds.title'), { name: r.name })}</h2>
            <div className="ac__who">{t('ds.only_tap')}</div>
          </div>
          <CloseX onClose={p.onClose} />
        </div>
        {r.phone_has_trip && r.deliveries.some((d) => d.state === 'out') && counting && (
          <div className="tk-banner tk-banner--warn" role="status" data-settle-phone="">
            {fill(t('ds.phone_has'), { name: r.name })}
          </div>
        )}
        <div className="dk-list">
          {r.came_back.map((c) => (
            <CameBackRow key={c.order_id} rider={r.name} c={c} noBag={noBag === c.order_id} onNoBag={(on) => setNoBag(on ? c.order_id : null)} locked={!counting || busy} onChanged={p.onChanged} />
          ))}
          {r.deliveries.map((d) => {
            const stop = d.state === 'out' ? taps.stops[d.order_id] : undefined;
            const back = stop?.kind === 'came_back';
            const paidAt = taps.door_paid[d.order_id];
            const b = taps.buyers[d.order_id];
            const dm = doorModesOf(d);
            return (
              <div key={d.order_id} className="dk-row" data-settle-row={d.order_id}>
                <span className="dk-id" dir="ltr">
                  {carriedTag(d.token_label) /* ⚠️ 12 v1.6 D-28 (R3-15): "D3 · Carried · 21 Dec" */}
                </span>
                <span className="dk-row__m">
                  <b>{d.area_name}</b>
                  <small>{back ? t('dc.came_back') : d.state === 'out' && stop === undefined ? t('ds.stop.q') : paidAt !== undefined ? fill(t('ds.paid_by'), { mode: modeName(paidAt.mode_id) }) : t('ds.delivered')}</small>
                  {d.state === 'out' && counting && (
                    <span className="dl-ask" role="group" aria-label={t('ds.stop.q')}>
                      <button type="button" className="tk-btn" data-settle-stop="delivered" aria-pressed={stop?.kind === 'delivered'} disabled={busy || marked.current.has(d.order_id)} onClick={() => answer(d.order_id, { kind: 'delivered' })}>
                        <Ico n="check" />
                        {t('ds.delivered')}
                      </button>
                      <button type="button" className="tk-btn" data-settle-stop="came_back" aria-pressed={back} disabled={busy || !canBack} onClick={() => !back && answer(d.order_id, { kind: 'came_back', reason: null, note: '' })}>
                        <Ico n="repeat" />
                        {t('dd.came_back')}
                      </button>
                    </span>
                  )}
                  {stop?.kind === 'came_back' && counting && (
                    <span className="dl-ask" role="group" aria-label={fill(t('dd.cb.title'), { d: carriedTag(d.token_label) })}>
                      {CAME_BACK_REASONS.map((x) => (
                        <button key={x} type="button" className="tk-btn" data-settle-stop-reason={x} aria-pressed={stop.reason === x} disabled={busy} onClick={() => answer(d.order_id, { ...stop, reason: x })}>
                          {t(`dd.reason.${x}`)}
                        </button>
                      ))}
                      <span className="tk-field">
                        <label>{t(stop.reason === 'other' ? 'ds.note_required' : 'ds.note')}</label>
                        <input dir="auto" maxLength={200} data-settle-stop-note="" value={stop.note} disabled={busy} onChange={(e) => answer(d.order_id, { ...stop, note: e.currentTarget.value })} />
                      </span>
                    </span>
                  )}
                  {fix === d.order_id && counting && !back && (
                    <span className="dk-fix">
                      {!d.paid && dm.length > 0 && (
                        <span className="bchips" role="group" aria-label={t('ds.paid_other')}>
                          {dm.map((id) => (
                            <button key={id} type="button" className={`bchip${paidAt?.mode_id === id ? ' is-sel' : ''}`} data-settle-door-mode={id} aria-pressed={paidAt?.mode_id === id} onClick={() => door(d.order_id, paidAt?.mode_id === id ? null : { mode_id: id })}>
                              {modeName(id)}
                            </button>
                          ))}
                        </span>
                      )}
                      {paidAt !== undefined && (
                        <span className="tk-field">
                          <label>{t('ds.reference')}</label>
                          <input dir="ltr" maxLength={40} data-settle-door-ref="" value={paidAt.reference} onChange={(e) => door(d.order_id, { reference: e.currentTarget.value })} />
                        </span>
                      )}
                      <span className="tk-field">
                        <label>{t('ds.buyer_name')}</label>
                        <input dir="auto" maxLength={60} data-settle-buyer-name="" value={b?.name ?? ''} onChange={(e) => (e.currentTarget.value === '' && (b?.value ?? '') === '' ? buyer(d.order_id, null) : buyer(d.order_id, { name: e.currentTarget.value }))} />
                      </span>
                      <span className="tk-field">
                        <label>{t('ds.buyer_id')}</label>
                        <input dir="ltr" maxLength={40} data-settle-buyer-id="" value={b?.value ?? ''} onChange={(e) => (e.currentTarget.value === '' && (b?.name ?? '') === '' ? buyer(d.order_id, null) : buyer(d.order_id, { value: e.currentTarget.value }))} />
                      </span>
                    </span>
                  )}
                </span>
                <span className="dk-row__r row dk-x-gap6">
                  {d.paid ? <Chip tone="ok" icon="check">{t('ds.paid')}</Chip> : <Money m={back || paidAt !== undefined ? 0 : d.cash_due_minor} />}
                  {counting && !back && (
                    <button type="button" className="tk-btn" data-settle-fix="" aria-expanded={fix === d.order_id} onClick={() => setFix((f) => (f === d.order_id ? null : d.order_id))}>
                      {t('ds.fix')}
                    </button>
                  )}
                </span>
              </div>
            );
          })}
          {r.floats.map((f) => (
            <div key={f.trip_id} className="dk-row" data-settle-float={f.trip_id}>
              <span className="dk-row__m">
                <small>{fill(t('ds.float'), { t: at(f.dispatched_at) })}</small>
              </span>
              <span className="dk-row__r">
                <Money m={f.float_minor} />
              </span>
            </div>
          ))}
          <div className="dk-sum" data-settle-should="">
            <span>{t('ds.should')}</span>
            <Money m={should_minor} />
          </div>
        </div>

        {counting && (
          <>
            <div className="bchips" role="group">
              <button type="button" className={`bchip${typed === null ? ' is-sel' : ''}`} aria-pressed={typed === null} onClick={() => setTyped(null)}>
                {t('ds.count_notes')}
              </button>
              <button type="button" className={`bchip${typed !== null ? ' is-sel' : ''}`} data-settle-typed-toggle="" aria-pressed={typed !== null} onClick={() => setTyped((x) => x ?? '')}>
                {t('ds.type_amount')}
              </button>
            </div>
            {typed === null ? (
              <NoteGrid nc={nc} coinsLabel={t('ds.coins')} />
            ) : (
              <div className="tk-field">
                <label>{t('ds.amount')}</label>
                <input ref={typedBox} dir="ltr" inputMode="numeric" data-settle-typed="" value={typed} onChange={(e) => setTyped(e.currentTarget.value.replace(/[^0-9]/g, '').slice(0, 7))} />
              </div>
            )}
          </>
        )}

        <div className="dk-sum">
          <span>{t('ds.gave')}</span>
          <Money m={given} />
        </div>
        <div className="dk-sum" data-settle-verdict="">
          <span>{t(verdict.kind === 'left' ? 'ds.left_to_count' : verdict.kind === 'exact' ? 'ds.exact' : verdict.kind === 'short' ? 'ds.short_by' : 'ds.extra')}</span>
          {verdict.kind === 'exact' ? <Money m={0} /> : <Money m={verdict.minor} />}
        </div>

        {verdict.kind === 'short' && counting && (
          <>
            <div className="tk-hint">{fill(t('ds.short_manager'), { name: r.name, amount: money(verdict.minor) })}</div>
            <label>{t('ds.why_short')}</label>
            <div className="bchips" role="group" aria-label={t('ds.why_short')}>
              {SHORT_REASONS.map((x) => (
                <button key={x} type="button" className={`bchip${reason === x ? ' is-sel' : ''}`} data-settle-reason={x} aria-pressed={reason === x} onClick={() => setReason(x)}>
                  {t(R_KEY[x])}
                </button>
              ))}
            </div>
            <div className="tk-field">
              <label>{t(reason === 'other' ? 'ds.note_required' : 'ds.note')}</label>
              <input dir="auto" maxLength={200} data-settle-note="" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
            </div>
          </>
        )}

        {phase.k === 'waiting' && (
          <div className="tk-banner" role="status" data-settle-waiting="">
            <b>{phase.waiting_for.length > 0 ? fill(t('ds.waiting'), { names: phase.waiting_for.join(', ') }) : t('ds.waiting_any')}</b>
            <span>{phase.final === true ? t('ds.final_waiting') : fill(t('ds.give_back'), { name: r.name })}</span>
          </div>
        )}
        {phase.k === 'approved' && (
          <div className="tk-banner tk-banner--ok" role="status" data-settle-approved="">
            {t(phase.final === true ? 'ds.final_approved' : 'ds.approved')}
          </div>
        )}
        {counting && ready !== 'ok' && ready !== 'count' && <div className="tk-hint" data-settle-need="">{ready === 'bags' && openBag !== undefined ? fill(t('ds.need.bag_open'), { d: carriedTag(openBag.token_label) }) : t(NEED_KEY[ready])}</div>}
        {err !== null && (
          <div className="tk-banner tk-banner--warn" role="alert">
            {err}
          </div>
        )}

        {phase.k !== 'waiting' && !onlyBacks && <FinalChoiceRow buttons={finals} chosen={finalNow} onPick={setFinalPick} />}
        <div className="dlg__f" data-settle-fiscal-slot="">
          {phase.k === 'waiting' ? (
            <button type="button" className="tk-btn tk-btn--lg" data-settle-take-back="" onClick={() => void takeBack()}>
              {t('ds.take_back')}
            </button>
          ) : (
            <>
              <button type="button" className="tk-btn tk-btn--lg" onClick={p.onClose}>
                {t('ds.back')}
              </button>
              <button
                type="button"
                className="tk-btn tk-btn--lg tk-btn--primary"
                data-settle-go=""
                aria-disabled={busy || ready !== 'ok' || cash === null}
                onClick={() => void send(phase.k === 'approved' ? phase.alert_id : undefined)}
              >
                {onlyBacks ? (
                  fill(t('ds.save_backs'), { n: String(backs.length) })
                ) : phase.k === 'count' && verdict.kind === 'short' ? (
                  t('ds.ask')
                ) : plainFinal(finals) ? (
                  // ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): no adapter → Final bill, the count small; ⚠️ 12 v1.6 (owner
                  // minor R3-25): action first, "Settle · Final bill"
                  <FinalBillLabel main={t('ds.settle_final')} sub={fill(t(here.length === 1 ? 'ds.orders_one' : 'ds.orders_n'), { n: String(here.length) })} />
                ) : (
                  fill(t('ds.settle_n'), { n: String(here.length) })
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** who to settle next: the next rider of the rail who is back, else the next one (SettleDone "Next: Naveed") */
export function nextRider(riders: readonly RiderCash[], settled: string): RiderCash | null {
  const rest = riders.filter((x) => x.staff_id !== settled && (x.deliveries.length > 0 || x.floats.length > 0));
  return rest.find((x) => x.out_now === 0) ?? rest[0] ?? null;
}

