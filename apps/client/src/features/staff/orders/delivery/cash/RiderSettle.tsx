import { useEffect, useMemo, useRef, useState } from 'react';
import type { HubError } from '../../../../../api/hub-admin';
import { newUlid } from '../../../../../app/ulid';
import { t, type MessageKey } from '../../../../../i18n';
import { errorKey, fill } from '../../../../../i18n/en';
import { carriedTag } from '../../../../../i18n/token-label';
import { timeText } from '../../../../alerts/labels';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { CloseX, Dialog } from '../../../../alerts/ui';
import { activeModes, buyerIssue } from '../../../../billing/BillScreen';
import { BuyerSheet, type BuyerIssue } from '../../../../billing/BillSheets';
import type { BillView } from '../../../../billing/contracts';
import { minorOf } from '../../../../desk/format';
import { NoteGrid, useNoteCount } from '../../../../desk/note-count';
// ⚠️ 12 v1.6 pre-pilot 4: the settle sheet's own width and note-count columns
import '../../../../../../../../packages/ui-kit/components/staff-12-delivery-settle.css';
import { Chip, Money } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PERMIT_POLL_MS, permitStateOf } from '../intake/use-intake';
import { DoorSettle, type OwnSettle } from './DoorSettle';
import { useHeldPlace } from './use-held-place';
import { cashModes, type RiderCash } from './model';
import { openFromApp, riderAppOn } from '../shared/rider-app';
import { doorModesOf, settleCount, settlePayload, settleReady, SHORT_REASONS, type SettleReady, type SettleTaps, type ShortReason } from './settle-model';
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
// (same attempt, same count); take back = WithdrawRequest and count again. A came-back bag is marked from the board /
// drawer (#4), not here (Q2 carries no trip). Refused-item returns on a delivered key are not offered here.
// ⚠️ 05 v1.0.101 FB-7 / v1.0.103 FB-12: the "Final with PRA / Final bill" choice above the footer — one choice per
// settle, sent as `fiscalize` (12 v1.6 FB-D1); greyed while a door payment's mode has no authority code (05-Q4).

const R_KEY: Record<ShortReason, MessageKey> = { counted_wrong: 'ds.r.counted_wrong', change_given: 'ds.r.change_given', lost: 'ds.r.lost', other: 'ds.r.other' };
const NEED_KEY: Record<Exclude<SettleReady, 'ok'>, MessageKey> = {
  nothing: 'ds.need.nothing',
  count: 'ds.need.count',
  short_reason: 'ds.need.short_reason',
  short_note: 'ds.need.short_note',
  door_reference: 'ds.need.door_reference',
};

// ⚠️ 05 v1.0.103 FB-13 (1): `final` = the wait / approve is the Final bill request (sent back as approval_alert_id)
type Phase = { k: 'count' } | { k: 'waiting'; alert_id: string; waiting_for: string[]; final?: true } | { k: 'approved'; alert_id: string; final?: true } | { k: 'done'; given_minor: number; orders: number; short_minor: number; owed: boolean };

function errText(e: HubError, r: RiderCash, threshold: string): string {
  if (e.kind !== 'api') return t('errors.UNKNOWN');
  if (e.code === 'DELIVERY_NOT_SETTLEABLE') {
    const d = e.details as { order_id?: string; blocker?: string } | undefined;
    const label = r.deliveries.find((x) => x.order_id === d?.order_id)?.token_label;
    const token = label !== undefined ? carriedTag(label) : (d?.order_id ?? ''); // ⚠️ 12 v1.6 D-28 (R3-15)
    return fill(t('ds.not_settleable'), { token, why: fill(d?.blocker !== undefined ? t(errorKey(d.blocker)) : t(errorKey(e.code)), { threshold }) });
  }
  return t(errorKey(e.code));
}

type SettleProps = { rider: RiderCash; next: RiderCash | null; onClose(): void; onNext(staff_id: string): void; onChanged(): void };

/**
 * ⚠️ 12r v0.12 SW-3, SW-4: with the rider app on, or while something of it is open for this rider, DoorSettle.tsx; else the
 * settle of 12 v1.7 below, on the rider as he was when it opened. Once there is something open it stays DoorSettle.
 */
export function RiderSettle(p: SettleProps & { onOwnSettle?(s: OwnSettle | null): void }) {
  const [opened] = useState(p.rider);
  const door = useRef(false);
  door.current ||= riderAppOn(useShell().config.snapshot()) || openFromApp(p.rider);
  if (door.current) return <DoorSettle {...p} />;
  return <PlainSettle rider={opened} next={p.next} onClose={p.onClose} onNext={p.onNext} onChanged={p.onChanged} />;
}

function PlainSettle(p: SettleProps) {
  const shell = useShell();
  const r = p.rider;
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
  const [taps, setTaps] = useState<SettleTaps>({ door_paid: {}, buyers: {} });
  const [fix, setFix] = useState<string | null>(null);
  const [reason, setReason] = useState<ShortReason | null>(null);
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<Phase>({ k: 'count' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // one attempt per count: the approval re-send must carry the same attempt and the same sets (S-7)
  const ids = useRef({ settlement_id: newUlid(), attempt_id: newUlid() });
  const finalChoice = useFinalChoice(useMemo(() => billingApi(shell.api), [shell.api]));
  const [finalPick, setFinalPick] = useState<boolean | null>(null);
  const finals = finalButtons(finalChoice, 'delivery', [...(cash === null ? [] : [cash.mode_id]), ...Object.values(taps.door_paid).map((x) => x.mode_id)]);
  const finalNow = pickFinal(finals, finalPick);
  const finalPermit = useRef<string | null>(null); // ⚠️ 05 v1.0.103 FB-13 (1)

  // ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75): the deliveries whose bill needs the buyer's details (Q2's blocker, or a refusal), as
  // the desk asks (BD-1): Settle opens the form first, one delivery after the other; the details live in memory only (B19)
  const [needs, setNeeds] = useState<readonly string[]>(() => r.deliveries.filter((d) => !d.paid && d.blocker === 'BUYER_ID_REQUIRED').map((d) => d.order_id));
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [form, setForm] = useState<{ order_id: string; bill: BillView; error: BuyerIssue | null; chain: boolean } | null>(null);
  const bills = useMemo(() => billingApi(shell.api), [shell.api]);
  const readBill = async (order_id: string): Promise<BillView | null> => {
    const res = await bills.bill({ order_id }).catch(() => null);
    if (res === null || !res.ok || (res.data as Partial<BillView>).buyer === undefined) return null;
    if (res.data.buyer.threshold_minor !== null) setThreshold(res.data.buyer.threshold_minor);
    return res.data;
  };
  const firstNeed = needs[0];
  useEffect(() => {
    if (firstNeed !== undefined && threshold === null) void readBill(firstNeed); // one read: the amount is the branch's
  }, [firstNeed]);
  const answered = (order_id: string) => taps.buyers[order_id] !== undefined || skipped.includes(order_id);
  /** the form of `queue`'s first delivery that still needs one (a bill that needs none any more is passed over) */
  const askBuyer = async (queue: readonly string[], chain: boolean, error: BuyerIssue | null = null): Promise<void> => {
    for (const order_id of queue) {
      const bill = await readBill(order_id);
      if (bill === null) return setErr(t('errors.UNKNOWN'));
      if (bill.buyer.required && !bill.buyer.waived) return setForm({ order_id, bill, error, chain });
      if (bill.buyer.waived) setSkipped((x) => (x.includes(order_id) ? x : [...x, order_id]));
      else setNeeds((x) => x.filter((id) => id !== order_id));
    }
    setForm(null);
  };
  const formAfter = (order_id: string) => {
    setErr(null);
    const rest = form?.chain === true ? needs.filter((id) => id !== order_id && !answered(id)) : [];
    setForm(null);
    if (rest.length > 0) void askBuyer(rest, true);
  };
  // a manager's yes to Skip reaches the open form: the bill read again at the request's close, a reconnect and every 15 s
  const formOf = form?.order_id ?? null;
  useEffect(() => {
    if (formOf === null) return;
    let on = true;
    const read = async () => {
      const bill = await readBill(formOf);
      if (!on || bill === null) return;
      if (bill.buyer.waived) setSkipped((x) => (x.includes(formOf) ? x : [...x, formOf]));
      setForm((f) => (f === null || f.order_id !== formOf ? f : { ...f, bill }));
    };
    const timer = setInterval(() => void read(), PERMIT_POLL_MS);
    const off = shell.live.subscribe((msg) => {
      if (msg.kind === 'reconnect') void read();
    });
    const offClosed = onRequestClosed(() => void read());
    return () => {
      on = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [formOf, bills, shell.live]);

  const given = typed !== null ? minorOf(Number(typed === '' ? 0 : typed)) : nc.total_minor;
  // ⚠️ 12r QA R-48 (owner, 1 January 2027): no note row moves while she counts, or the next tap counts another note
  const box = useRef<HTMLDivElement>(null);
  useHeldPlace(box, phase.k === 'count' && typed === null, given > 0, r);
  const { should_minor, verdict } = settleCount(r, taps, given);
  const ready = settleReady(r, taps, given, { reason, note });
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);
  const modeName = (id: string) => modes.find((x) => x.mode_id === id)?.name ?? id;

  const send = async (approval?: string) => {
    if (busy || cash === null || ready !== 'ok') return;
    if (finalNow === null && finals[0]?.fiscalize !== undefined) return setErr(finals[0].disabled_reason); // 05-Q4
    const open = needs.filter((id) => !answered(id));
    if (open.length > 0) {
      setBusy(true);
      setErr(null);
      await askBuyer(open, true);
      return setBusy(false);
    }
    setBusy(true);
    setErr(null);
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
      const e = res.error as HubError;
      const issue = buyerIssue(e);
      const d = e.kind === 'api' && e.code === 'DELIVERY_NOT_SETTLEABLE' ? (e.details as { order_id?: string; blocker?: string }) : null;
      let limit = threshold;
      if (d?.blocker === 'BUYER_ID_REQUIRED' && d.order_id !== undefined) {
        // the bill went above the amount after this sheet was read
        const order_id = d.order_id;
        const bill = await readBill(order_id);
        limit = bill?.buyer.threshold_minor ?? limit;
        setNeeds((x) => (x.includes(order_id) ? x : [...x, order_id]));
        setSkipped((x) => x.filter((id) => id !== order_id));
        if (bill !== null) setForm({ order_id, bill, error: null, chain: true });
      } else if (issue !== null) {
        // the hub names no delivery: every typed one is asked again
        const typedFor = needs.filter((id) => taps.buyers[id] !== undefined);
        setTaps((x) => ({ ...x, buyers: Object.fromEntries(Object.entries(x.buyers).filter(([id]) => !typedFor.includes(id))) }));
        if (typedFor.length > 0) void askBuyer(typedFor, true, issue);
      }
      return setErr(errText(e, r, limit === null ? '' : money(limit)));
    }
    if (res.data.pending !== undefined) {
      const final = asksFinalPermit(finalChoice, 'delivery', finalNow, finalPermit.current !== null);
      return setPhase({ k: 'waiting', alert_id: res.data.pending.alert_id, waiting_for: [], ...(final ? { final: true as const } : {}) });
    }
    setTaps((x) => ({ ...x, buyers: {} })); // B19: sent, never kept
    setPhase({ k: 'done', given_minor: given, orders: r.deliveries.length, short_minor: res.data.short_minor ?? 0, owed: res.data.receivable_id !== undefined });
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

  const counting = phase.k === 'count';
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

  // the form stands in the sheet's place; what was counted and tapped stays
  if (form !== null)
    return (
      <BuyerSheet
        key={form.order_id}
        bill={form.bill}
        orderId={form.order_id}
        error={form.error}
        onUse={(b) => {
          buyer(form.order_id, { name: b.name, type: b.tax_id.type, value: b.tax_id.value });
          formAfter(form.order_id);
        }}
        onWaived={(o) => {
          if (o === 'pending' || o === 'withdrawn') return;
          if (o === 'waived') setSkipped((x) => (x.includes(form.order_id) ? x : [...x, form.order_id]));
          else setNeeds((x) => x.filter((id) => id !== form.order_id));
          formAfter(form.order_id);
        }}
        onClose={() => (form.bill.buyer.waived ? formAfter(form.order_id) : setForm(null))}
      />
    );

  return (
    <Dialog key="count" sheet={shell.phone || shell.portrait} labelledBy="ds-t" onClose={p.onClose} className="dl-settle-dlg dl-count-dlg">
      <div data-settle={r.staff_id} ref={box}>
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id="ds-t">{fill(t('ds.title'), { name: r.name })}</h2>
            <div className="ac__who">{t('ds.only_tap')}</div>
          </div>
          <CloseX onClose={p.onClose} />
        </div>
        <div className="dk-list">
          {r.deliveries.map((d) => {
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
                  <small>{d.state === 'out' ? t('ds.marked_out') : paidAt !== undefined ? fill(t('ds.paid_by'), { mode: modeName(paidAt.mode_id) }) : t('ds.delivered')}</small>
                  {needs.includes(d.order_id) && (
                    <span className={`tk-banner ${skipped.includes(d.order_id) ? 'tk-banner--info' : b !== undefined ? 'tk-banner--ok' : 'tk-banner--warn'} dl-settle-buyer`} data-settle-buyer={skipped.includes(d.order_id) ? 'waived' : b !== undefined ? 'added' : 'needed'}>
                      <span className="grow">{skipped.includes(d.order_id) ? t('billing.buyer.waived') : b !== undefined ? t('billing.buyer.added') : fill(t('billing.buyer.needed'), { threshold: threshold === null ? '' : money(threshold) })}</span>
                      {phase.k !== 'waiting' && !skipped.includes(d.order_id) && (
                        <button type="button" className="tk-btn" onClick={() => (buyer(d.order_id, null), void askBuyer([d.order_id], false))}>
                          {t(b !== undefined ? 'billing.buyer.change' : 'billing.buyer.add')}
                        </button>
                      )}
                    </span>
                  )}
                  {fix === d.order_id && counting && (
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
                      {!needs.includes(d.order_id) && (
                        <>
                          <span className="tk-field">
                            <label>{t('ds.buyer_name')}</label>
                            <input dir="auto" maxLength={60} data-settle-buyer-name="" value={b?.name ?? ''} onChange={(e) => (e.currentTarget.value === '' && (b?.value ?? '') === '' ? buyer(d.order_id, null) : buyer(d.order_id, { name: e.currentTarget.value }))} />
                          </span>
                          <span className="tk-field">
                            <label>{t('ds.buyer_id')}</label>
                            <input dir="ltr" maxLength={40} data-settle-buyer-id="" value={b?.value ?? ''} onChange={(e) => (e.currentTarget.value === '' && (b?.name ?? '') === '' ? buyer(d.order_id, null) : buyer(d.order_id, { value: e.currentTarget.value }))} />
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </span>
                <span className="dk-row__r row dk-x-gap6">
                  {d.paid ? <Chip tone="ok" icon="check">{t('ds.paid')}</Chip> : <Money m={paidAt !== undefined ? 0 : d.cash_due_minor} />}
                  {counting && (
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
        {counting && ready !== 'ok' && ready !== 'count' && <div className="tk-hint">{t(NEED_KEY[ready])}</div>}
        {err !== null && (
          <div className="tk-banner tk-banner--warn" role="alert">
            {err}
          </div>
        )}

        {phase.k !== 'waiting' && <FinalChoiceRow buttons={finals} chosen={finalNow} onPick={setFinalPick} />}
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
                {phase.k === 'count' && verdict.kind === 'short' ? (
                  t('ds.ask')
                ) : plainFinal(finals) ? (
                  // ⚠️ 05 FB-8 (owner D-12 2026-12-21; QA R3-16): no adapter → Final bill, the count small; ⚠️ 12 v1.6 (owner
                  // minor R3-25): action first, "Settle · Final bill"
                  <FinalBillLabel main={t('ds.settle_final')} sub={fill(t(r.deliveries.length === 1 ? 'ds.orders_one' : 'ds.orders_n'), { n: String(r.deliveries.length) })} />
                ) : (
                  fill(t('ds.settle_n'), { n: String(r.deliveries.length) })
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

