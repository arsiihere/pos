import { seedName } from '../../../../../i18n/seed-names';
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
import { doorError } from './door-list-model';
import { DoorPayments } from './DoorRow';
import { pictureDue, usePictureDue } from './use-picture-due';
import { DoorCheck, ExtraSheet, isMuch, MoreThanOrder, MuchSheet, PictureSheet, selectsAll } from './DoorSheets';
import { RefusedItems } from './RefusedItems';
import { useHeldPlace } from './use-held-place';
import { useSettleBuyers } from './use-settle-buyers';
import { CompSheet } from '../../actions/CompSheet';
import type { SeatingLine } from '../../contracts';
import type { LineOrder } from '../../view/LineActions';
import { cashModes, type RiderCash } from './model';
import {
  asksOf,
  cameBackStops,
  cashFor,
  doorAnswer,
  doorDue,
  doorModesOf,
  extraChoices,
  extraFor,
  laterStops,
  NO_TAPS,
  openDoor,
  settleCount,
  settledHere,
  settlePayload,
  settleReady,
  wrongNumber,
  SHORT_REASONS,
  tickOf,
  type DoorAsk,
  type DoorTick,
  type SettleReady,
  type SettleTaps,
  type ShortReason,
  type StopAnswer,
} from './door-settle-model';
import { billingApi } from '../../../../billing/api';
import { billingErrorKey } from '../../../../billing/errors';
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
// (same attempt, same count); take back = WithdrawRequest and count again.
// ⚠️ 12r QA R-09 (12 §8 extras, CH-5, 12-Q34): Change offers "Refused an item" (RefusedItems.tsx): a dish the customer did not take.
// ⚠️ 12r v0.10 RC-5, RC-8 (frames RiderBag, RiderNoBag): the bags that came back and every OUT stop are asked before the
// total. "Came back" is marked with #4 when she presses Settle, then #8 without it; Q2 is read again while she counts (his
// phone's taps, an answer about a bag), and what she typed stays.
// ⚠️ 12r v0.10 DP-5, DP-14, DP-16, P-13 (frames SettleDoor, DoorCheck, ExtraFor): the door payments of an order are answered under it
// (DoorRow.tsx, DoorSheets.tsx); one checked later is left out, a stop still OUT of those marked Delivered (#3) first; extra cash
// gets an order; "He has no cash" makes 0 counted a short.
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
  door_number: 'errors.PAYMENT_REFERENCE_INVALID',
  doors: 'ds.need.doors',
  took_cash: 'ds.need.took_cash',
  door_amount: 'ds.need.door_amount',
  door_low: 'ds.need.door_low',
  extra: 'ds.need.extra',
};

// ⚠️ 05 v1.0.103 FB-13 (1): `final` = the wait / approve is the Final bill request (sent back as approval_alert_id)
type Phase = { k: 'count' } | { k: 'waiting'; alert_id: string; waiting_for: string[]; final?: true } | { k: 'approved'; alert_id: string; final?: true } | { k: 'done'; given_minor: number; orders: number; short_minor: number; owed: boolean; card_used: string[] };

/** ⚠️ 12r QA R-10: `buyer_above` = the bill's buyer threshold, for BUYER_ID_REQUIRED; `mode` = the names for PAYMENT_MODE_NOT_FISCAL */
function errText(e: HubError, r: RiderCash, buyer_above: number | null = null, mode = ''): string {
  if (e.kind !== 'api') return t('ds.err.no_answer'); // 12r QA R-67
  if (e.code === 'DELIVERY_NOT_SETTLEABLE') {
    const d = e.details as { order_id?: string; blocker?: string; reason?: string } | undefined;
    const label = r.deliveries.find((x) => x.order_id === d?.order_id)?.token_label;
    const token = label !== undefined ? carriedTag(label) : (d?.order_id ?? ''); // ⚠️ 12 v1.6 D-28 (R3-15)
    // 12r v0.10 §9: why a door payment was refused
    if (d?.reason === 'duplicate_reference' || d?.reason === 'rider_said_cash') return fill(t('ds.not_settleable'), { token, why: t(`ds.err.${d.reason}`) });
    return fill(t('ds.not_settleable'), { token, why: fill(t(errorKey(d?.blocker ?? e.code)), { threshold: buyer_above === null ? '' : money(buyer_above), mode }) });
  }
  if (e.code === 'PAYMENT_MODE_NOT_FISCAL') return fill(t(errorKey(e.code)), { mode });
  // ⚠️ 12r QA R-19: about one number: the order it is for, and the mode's rule
  if (e.code === 'PAYMENT_REFERENCE_INVALID') {
    const label = r.deliveries.find((x) => x.order_id === e.details['order_id'])?.token_label;
    const why = t(billingErrorKey(e.code, e.details) as MessageKey);
    return label === undefined ? why : `${carriedTag(label)}: ${why}`;
  }
  return e.code === 'SHIFT_NOT_OPEN' ? doorError(e) : t(errorKey(e.code)); // 12r QA R-66: whose drawer it is
}

/** 12r v0.10: what she was shown has changed: an approval of the old count does not hold (DP-11, RC-8) */
const CHANGED = new Set(['door_payment_changed', 'bag_not_checked']);

/**
 * 12r QA R-57: the settle this counter sends, told to the desk behind the window: from the tap on ('sent', also while the answer is
 * unknown) a bill of it that closes was closed here, not by another counter; null = the hub refused it.
 */
export type OwnSettle = { name: string; order_ids: string[]; state: 'sent' | 'done' };

export function DoorSettle(p: { onOwnSettle?(s: OwnSettle | null): void; rider: RiderCash; next: RiderCash | null; onClose(): void; onNext(staff_id: string): void; onChanged(): void }) {
  const shell = useShell();
  const [r, setR] = useState(p.rider);
  const snapshot = shell.config.snapshot();
  const modes = activeModes(snapshot);
  const cash = cashModes(modes)[0] ?? null;
  const cashIds = cashModes(modes).map((x) => x.mode_id);
  const nc = useNoteCount();
  const [typed, setTyped] = useState<string | null>(null);
  const [sure, setSure] = useState<string[]>([]);
  // ⚠️ 12 v1.6 (QA R3-18): "Type amount" puts the cursor in the Amount field once it shows — the digits typed next are
  // its own (the tapped button kept the focus, so they went to the desk's search behind the sheet)
  const typedBox = useRef<HTMLInputElement>(null);
  const typing = typed !== null;
  useEffect(() => {
    if (typing) typedBox.current?.focus();
  }, [typing]);
  const [taps, setTaps] = useState<SettleTaps>(NO_TAPS);
  const [sheet, setSheet] = useState<{ k: 'check' | 'picture'; order_id: string; ask: DoorAsk } | { k: 'extra' } | { k: 'much' } | { k: 'comp'; line: SeatingLine; order: LineOrder } | null>(null);
  const [fix, setFix] = useState<string | null>(null);
  /** R-09: the order whose dishes are listed under Change */
  const [refused, setRefused] = useState<string | null>(null);
  const [reason, setReason] = useState<ShortReason | null>(null);
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<Phase>({ k: 'count' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** ⚠️ 12r QA R-27: the line of a #8 refused because a free dish waits; it goes when that request is answered */
  const compLine = useRef<string | null>(null);
  const [compRefusals, setCompRefusals] = useState(0);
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
  const finals = finalButtons(finalChoice, 'delivery', [...(cash === null ? [] : [cash.mode_id]), ...r.deliveries.flatMap((d) => tickOf(d, taps)?.mode_id ?? [])]);
  const finalNow = pickFinal(finals, finalPick);
  const finalPermit = useRef<string | null>(null); // ⚠️ 05 v1.0.103 FB-13 (1)

  const given = typed !== null ? minorOf(Number(typed === '' ? 0 : typed)) : nc.total_minor;
  const box = useRef<HTMLDivElement>(null);
  useHeldPlace(box, counting && typed === null, given > 0, r);
  const { should_minor, verdict } = settleCount(r, taps, given);
  // QA R-101: what she types, what he gave and the difference stand above the buttons: from "Type amount" on, at every digit and
  // after the buyer's form; never at anything else, so the list stays where she scrolled it
  const showSum = (): void => {
    const dlg = box.current?.closest('.dlg');
    const sum = box.current?.querySelector('[data-settle-verdict]');
    const foot = box.current?.querySelector('.dl-foot');
    if (dlg != null && sum != null && foot != null) dlg.scrollTop += Math.max(0, sum.getBoundingClientRect().bottom + 8 - foot.getBoundingClientRect().top);
  };
  const ready = settleReady(r, taps, given, { reason, note }, snapshot?.billing?.payment_modes ?? modes);
  const badNumber = wrongNumber(r, taps, snapshot?.billing?.payment_modes ?? modes); // ⚠️ 12r QA R-19
  const here = settledHere(r, taps);
  const backs = cameBackStops(r, taps);
  const laters = laterStops(r, taps);
  const onlyMarks = backs.length + laters.length > 0 && here.length === 0 && r.floats.length === 0;
  // 12r QA R-65: an amount of more than double the price is asked once, before the money is booked
  const muchs = here.flatMap((d) => {
    const tick = tickOf(d, taps);
    const price_minor = tick === null ? null : doorDue(d, tick.mode_id);
    const seen_minor = tick?.seen_minor ?? 0;
    const key = `${d.order_id}:${seen_minor}`;
    return tick !== null && isMuch(seen_minor, price_minor) && !sure.includes(key) ? [{ d, seen_minor, price_minor, key, ask: asksOf(d).find((a) => a.id === tick.door_payment_id) }] : [];
  });
  const much = muchs[0];
  const buyer = (order_id: string, patch: Partial<{ name: string; type: string; value: string }> | null) =>
    setTaps((x) => {
      const { [order_id]: was, ...rest } = x.buyers;
      if (patch === null) return { ...x, buyers: rest };
      return { ...x, buyers: { ...rest, [order_id]: { name: patch.name ?? was?.name ?? '', type: patch.type ?? was?.type ?? 'NTN', value: patch.value ?? was?.value ?? '' } } };
    });
  // ⚠️ 05 v1.0.114 BD-5: the deliveries of this settle whose bill needs the buyer's details
  const buyers = useSettleBuyers({ r, here, buyers: taps.buyers, set: buyer, fail: setErr, clear: () => setErr(null) });
  const asking = buyers.sheet !== null;
  useEffect(() => {
    if (typed !== null && !asking) showSum(); // after the window's own focus on its cross, which scrolls it to the top
  }, [typed, asking]);
  const anyLater = r.deliveries.some((d) => doorAnswer(d, taps) === 'later');
  const firstDoor = openDoor(r, taps);
  const canBack = shell.permissions.allowed('dispatch-delivery');
  const mayComp = shell.permissions.resolution('apply-comp').grant !== 'not_granted';
  const openBag = r.came_back.find((c) => c.order_id === noBag && c.bag === 'waiting');
  const at = (ms: number) => timeText(ms, shell.clock.utcOffsetMs);
  // 12r DP-7: also a mode switched off since the rider's tap
  const modeName = (id: string) => seedName((snapshot?.billing?.payment_modes ?? modes).find((x) => x.mode_id === id)?.name ?? id);

  /** back to counting: a new attempt, no approval */
  const countAgain = () => {
    ids.current = { settlement_id: newUlid(), attempt_id: newUlid() };
    finalPermit.current = null;
    setPhase({ k: 'count' });
  };

  const send = async (approval?: string) => {
    if (busy || cash === null || ready !== 'ok') return;
    if (!onlyMarks && finalNow === null && finals[0]?.fiscalize !== undefined) return setErr(finals[0].disabled_reason); // 05-Q4
    setBusy(true);
    setErr(null);
    // ⚠️ 05 v1.0.114 BD-5: before anything is sent, also before a stop is marked
    const asked = buyers.open();
    if (!onlyMarks && asked.length > 0) {
      await buyers.ask(asked, true);
      return setBusy(false);
    }
    // 12r RC-5: the stops that came back first; one that fails stops here, before any money
    for (const d of backs) {
      const a = taps.stops[d.order_id];
      if (marked.current.has(d.order_id) || a?.kind !== 'came_back' || a.reason === null) continue;
      const back = await deliveryDetailApi(shell.api)
        .cameBack({ order_id: d.order_id, trip_id: d.trip_id, came_back_id: newUlid(shell.clock.nowMs()), reason: a.reason, ...(a.note.trim() === '' ? {} : { note: a.note.trim() }) })
        .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
      if (!back.ok) {
        setBusy(false);
        setErr(`${carriedTag(d.token_label)}: ${t(back.error.kind === 'api' ? errorKey(back.error.code) : 'ds.err.no_answer')}`);
        return p.onChanged();
      }
      marked.current.add(d.order_id);
    }
    // 12r DP-14: checked later, still OUT: marked Delivered, so it waits as delivered and not as a stop on the road
    for (const d of laters) {
      if (marked.current.has(d.order_id)) continue;
      const done = await deliveryDetailApi(shell.api)
        .delivered({ order_id: d.order_id, trip_id: d.trip_id })
        .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
      if (!done.ok) {
        setBusy(false);
        setErr(`${carriedTag(d.token_label)}: ${t(done.error.kind === 'api' ? errorKey(done.error.code) : 'ds.err.no_answer')}`);
        return p.onChanged();
      }
      marked.current.add(d.order_id);
    }
    if (onlyMarks) {
      p.onChanged();
      return p.onClose();
    }
    // ⚠️ 05 v1.0.103 FB-13 (1): an approved Final bill request is this settle's permit (kept for a short asked after it)
    const forFinal = phase.k === 'approved' && phase.final === true;
    if (forFinal && approval !== undefined) finalPermit.current = approval;
    const short = approval !== undefined && !forFinal ? { short_approval_alert_id: approval } : {};
    const body = settlePayload(r, taps, given, { reason, note }, { ...ids.current, mode_id: cash.mode_id, ...short });
    const permit = finalPermit.current === null ? {} : { approval_alert_id: finalPermit.current };
    const own = { name: r.name, order_ids: here.map((d) => d.order_id) };
    p.onOwnSettle?.({ ...own, state: 'sent' });
    const res = await shell.api
      .command<{ settlement_id?: string; short_minor?: number; receivable_id?: string; card_code_used_before?: string[]; pending?: { alert_id: string } }>('SettleRider', { ...body, ...fiscalizeField(finalNow), ...permit })
      .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (res.ok ? res.data.pending !== undefined : res.error.kind === 'api') p.onOwnSettle?.(null);
    else if (res.ok) p.onOwnSettle?.({ ...own, state: 'done' });
    const refused = !res.ok && res.error.kind === 'api' ? (res.error.details as { blocker?: string; order_id?: string; mode_id?: string } | undefined) : undefined;
    const askBill = (refused?.blocker === 'BUYER_ID_REQUIRED' || refused?.blocker === 'PAYMENT_MODE_NOT_FISCAL') && refused.order_id !== undefined;
    const refusedBill = askBill ? await billingApi(shell.api).bill({ order_id: refused.order_id! }) : null;
    // the close names its mode; the blocker is a payment already on the bill, in a mode without a tax code
    const paidIn = refusedBill?.ok === true ? refusedBill.data.splits.filter((x) => x.state === 'open').flatMap((x) => x.payments.map((y) => y.mode_id)) : [];
    const noCode = refused?.mode_id !== undefined ? [refused.mode_id] : [...new Set(paidIn)].filter((id) => !snapshot?.billing?.payment_modes.find((x) => x.mode_id === id)?.authority_codes?.length);
    setBusy(false);
    if (!res.ok) {
      const said = errText(res.error as HubError, r, refusedBill?.ok === true ? refusedBill.data.buyer.threshold_minor : null, noCode.map(modeName).join(', '));
      setErr(said);
      const why = refused?.blocker;
      const issue = buyerIssue(res.error as HubError);
      if (why === 'BUYER_ID_REQUIRED' && refused?.order_id !== undefined) buyers.refused(refused.order_id, refusedBill?.ok === true ? refusedBill.data : null);
      else if (issue !== null) buyers.wrong(issue);
      if (why === 'comp_pending') {
        compLine.current = said;
        setCompRefusals((n) => n + 1);
      }
      if (why !== undefined && CHANGED.has(why)) countAgain();
      return p.onChanged(); // 12r pseudocode 02: read Q2 again, what she typed stays
    }
    if (res.data.pending !== undefined) {
      const final = asksFinalPermit(finalChoice, 'delivery', finalNow, finalPermit.current !== null);
      return setPhase({ k: 'waiting', alert_id: res.data.pending.alert_id, waiting_for: [], ...(final ? { final: true as const } : {}) });
    }
    setTaps((x) => ({ ...x, buyers: {} })); // B19: sent, never kept
    setPhase({ k: 'done', given_minor: given, orders: here.length, short_minor: res.data.short_minor ?? 0, owed: res.data.receivable_id !== undefined, card_used: (res.data.card_code_used_before ?? []).map((id) => r.deliveries.find((d) => d.order_id === id)?.token_label ?? id) });
    p.onChanged();
  };

  usePictureDue(p.rider.deliveries.some((d) => d.door_payments.some(pictureDue)), p.onChanged);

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
        countAgain();
        setErr(t(next.state === 'rejected' ? 'ds.rejected' : 'ds.gone'));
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
    setTaps((x) => ({ ...x, no_cash: false, extra_for: null }));
    countAgain();
  };

  const answer = (order_id: string, a: StopAnswer) => setTaps((x) => ({ ...x, stops: { ...x.stops, [order_id]: a } }));
  /** S-12 / DP-9: paid at the door, typed by hand (no payment is recorded) */
  const door = (order_id: string, patch: Partial<Pick<DoorTick, 'mode_id' | 'reference' | 'seen_minor' | 'filled_minor'>> | null) => {
    setErr(null); // ⚠️ 12r QA R-26 (1): what was refused is not what stands there now
    setTaps((x) => {
      const { [order_id]: was, ...rest } = x.door_paid;
      if (patch === null) return { ...x, door_paid: rest };
      const { filled_minor, ...kept } = was ?? { mode_id: '', reference: '' };
      // QA R-84: an amount she types is hers from then on
      return { ...x, door_paid: { ...rest, [order_id]: { ...kept, ...(filled_minor === undefined || patch.seen_minor !== undefined ? {} : { filled_minor }), ...patch } } };
    });
  };
  /** 12r DP-5: her answer on the order's door payments; `again` = none */
  const doorSay = (order_id: string, say: { tick: DoorTick } | { not_there: string; has_cash?: true } | 'later' | 'again') => {
    setErr(null);
    setTaps((x) => {
      const door_paid = Object.fromEntries(Object.entries(x.door_paid).filter(([id]) => id !== order_id));
      const d = r.deliveries.find((y) => y.order_id === order_id);
      const mine = d === undefined ? [] : asksOf(d).map((a) => a.id);
      const later = x.later.filter((y) => y !== order_id);
      if (say === 'later') return { ...x, door_paid, later: [...later, order_id] };
      if (say === 'again') return { ...x, door_paid, later, passed: x.passed.filter((y) => !mine.includes(y)), has_cash: x.has_cash.filter((y) => !mine.includes(y)) };
      if ('tick' in say) return { ...x, later, door_paid: { ...door_paid, [order_id]: say.tick } };
      return { ...x, door_paid, later, passed: [...x.passed.filter((y) => y !== say.not_there), say.not_there], has_cash: [...x.has_cash.filter((y) => y !== say.not_there), ...(say.has_cash === true ? [say.not_there] : [])] };
    });
  };

  /** R-09: the hub gives no dish free on an order still OUT: her "Delivered" is sent (#3) first, then the dishes */
  const refusedAnItem = async (d: RiderCash['deliveries'][number]) => {
    if (busy) return;
    if (refused === d.order_id) return setRefused(null);
    if (d.state === 'out' && !marked.current.has(d.order_id)) {
      setBusy(true);
      setErr(null);
      const done = await deliveryDetailApi(shell.api)
        .delivered({ order_id: d.order_id, trip_id: d.trip_id })
        .catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
      setBusy(false);
      if (done.ok) marked.current.add(d.order_id);
      else setErr(`${carriedTag(d.token_label)}: ${t(done.error.kind === 'api' ? errorKey(done.error.code) : 'ds.err.no_answer')}`);
      p.onChanged();
      if (!done.ok) return;
    }
    setRefused(d.order_id);
  };

  // the form stands in the sheet's place; what was counted and tapped stays
  if (buyers.sheet !== null && phase.k !== 'done') return buyers.sheet;
  const shut = () => setSheet(null);
  if (counting && sheet?.k === 'comp') return <CompSheet line={sheet.line} order={sheet.order} onClose={shut} onDone={() => (shut(), setRefused(null), p.onChanged())} onChanged={p.onChanged} />;
  if (counting && sheet?.k === 'much' && much !== undefined)
    return (
      <MuchSheet
        seen_minor={much.seen_minor}
        price_minor={much.price_minor}
        onFix={() => (much.ask === undefined ? (setFix(much.d.order_id), shut()) : setSheet({ k: 'check', order_id: much.d.order_id, ask: much.ask }))}
        onYes={() => {
          setSure((x) => [...x, much.key]);
          if (muchs.length > 1) return;
          shut();
          void send();
        }}
      />
    );
  const onSheet = sheet === null || sheet.k === 'extra' || sheet.k === 'much' || sheet.k === 'comp' ? undefined : r.deliveries.find((d) => d.order_id === sheet.order_id);
  if (counting && sheet !== null && sheet.k !== 'extra' && sheet.k !== 'much' && sheet.k !== 'comp' && onSheet !== undefined) {
    // QA R-79: the payment as it is now (its picture may have come), not as it was when the window opened
    const ask = asksOf(onSheet).find((a) => a.id === sheet.ask.id) ?? sheet.ask;
    return sheet.k === 'picture' ? (
      <PictureSheet d={onSheet} ask={ask} onClose={shut} />
    ) : (
      <DoorCheck rider={r.name} d={onSheet} ask={ask} cash={cashIds} modes={snapshot?.billing?.payment_modes ?? modes} modeName={modeName} onClose={shut} onChecked={(tick) => (doorSay(onSheet.order_id, { tick }), shut())} />
    );
  }
  if (counting && sheet?.k === 'extra' && verdict.kind === 'extra')
    return (
      <ExtraSheet
        rider={r.name}
        extra_minor={verdict.minor}
        given_minor={given}
        should_minor={should_minor}
        choices={extraChoices(r, taps)}
        modeOf={(id) => modeName(taps.door_paid[id]?.mode_id ?? '')}
        onClose={shut}
        said={taps.extra_for}
        onSave={(extra_for) => (setTaps((x) => ({ ...x, extra_for })), shut())}
      />
    );

  if (phase.k === 'done')
    return (
      // QA R-70: a window of its own, never the held one of the count
      <Dialog key="done" sheet={shell.phone || shell.portrait} labelledBy="ds-done-t" onClose={p.onClose}>
        <div data-settle-done="">
          <div className="dlg__h">
            <div className="dlg__t">
              <h2 id="ds-done-t">{fill(t('ds.done'), { name: r.name })}</h2>
              <div className="ac__who">{fill(t('ds.done_line'), { n: String(phase.orders), amount: money(phase.given_minor) })}</div>
            </div>
            <CloseX onClose={p.onClose} />
          </div>
          {phase.owed && phase.short_minor > 0 && <div className="tk-hint">{fill(t('ds.done_owes'), { name: r.name, amount: money(phase.short_minor) })}</div>}
          {phase.card_used.map((label) => (
            <div key={label} className="tk-banner tk-banner--warn" role="status" data-settle-card-used="">
              {fill(t('ds.done_card'), { d: carriedTag(label) })}
            </div>
          ))}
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
    <Dialog key="count" sheet={shell.phone || shell.portrait} labelledBy="ds-t" onClose={p.onClose} className="dl-settle-dlg dl-door-dlg dl-count-dlg">
      <div data-settle={r.staff_id} ref={box}>
        <div className="dlg__h">
          <div className="dlg__t">
            <h2 id="ds-t">{fill(t('ds.title'), { name: r.name })}</h2>
            <div className="ac__who">{t(r.deliveries.some((d) => asksOf(d).length > 0) ? 'ds.check_each' : 'ds.only_tap')}</div>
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
            const said = doorAnswer(d, taps);
            const asked = asksOf(d)[0];
            const tick = tickOf(d, taps);
            // typed by hand in the row itself; a recorded payment (or "already paid") has its own block
            const paidAt = asked === undefined ? (tick ?? undefined) : undefined;
            // the door block waits for "Delivered"; DP-9: an open payment is used, never a second one typed
            const doors = !back && (d.state !== 'out' || stop !== undefined) && (asked !== undefined || (!d.paid && d.door_payments.length > 0));
            const atDoor = tick !== null ? (doorDue(d, tick.mode_id) ?? tick.seen_minor ?? 0) : (asked?.payment?.shown_minor ?? d.cash_due_minor);
            const b = taps.buyers[d.order_id];
            const dm = doorModesOf(d, cashIds);
            return (
              <div key={d.order_id} className={`dk-row${doors ? ' dl-doored' : ''}`} data-settle-row={d.order_id}>
                <span className="dk-id" dir="ltr">
                  {carriedTag(d.token_label) /* ⚠️ 12 v1.6 D-28 (R3-15): "D3 · Carried · 21 Dec" */}
                </span>
                <span className="dk-row__m">
                  <b>{d.area_name}</b>
                  <small>{back ? t('dc.came_back') : d.state === 'out' && stop === undefined ? t('ds.stop.q') : paidAt !== undefined ? fill(t('ds.paid_by'), { mode: modeName(paidAt.mode_id) }) : t(d.rider_said === 'cash' && !d.paid ? 'ds.delivered_cash' : 'ds.delivered')}</small>
                  {!back && !d.paid && d.extra_minor > 0 && <small data-settle-in-drawer="">{fill(t('ds.door.in_drawer'), { amount: money(Math.min(d.extra_minor, d.cash_due_minor)) })}</small>}
                  {!back && said !== 'later' && buyers.row(d.order_id, !counting || busy)}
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
                      {!d.paid && asked === undefined && d.door_payments.length === 0 && dm.length > 0 && (
                        <span className="bchips" role="group" aria-label={t('ds.paid_other')}>
                          {dm.map((id) => (
                            <button key={id} type="button" className={`bchip${paidAt?.mode_id === id ? ' is-sel' : ''}`} data-settle-door-mode={id} aria-pressed={paidAt?.mode_id === id} onClick={() => door(d.order_id, paidAt?.mode_id === id ? null : { mode_id: id, seen_minor: doorDue(d, id) ?? 0, filled_minor: doorDue(d, id) ?? 0 })}>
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
                      {paidAt !== undefined && (
                        <span className="tk-field">
                          <label>{t('ds.chk.amount')}</label>
                          <input dir="ltr" inputMode="numeric" maxLength={7} data-settle-door-seen="" {...selectsAll} value={(paidAt.seen_minor ?? 0) === 0 ? '' : String(paidAt.seen_minor! / minorOf(1))} onChange={(e) => door(d.order_id, { seen_minor: minorOf(Number(e.currentTarget.value.replace(/[^0-9]/g, ''))) })} />
                        </span>
                      )}
                      {paidAt !== undefined && <MoreThanOrder seen_minor={paidAt.seen_minor ?? 0} price_minor={doorDue(d, paidAt.mode_id)} />}
                      {!buyers.needs.includes(d.order_id) && (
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
                      {!d.paid && mayComp && (d.state === 'delivered' || stop !== undefined) && (
                        <span className="dl-ask">
                          <button type="button" className="tk-btn" data-settle-refused="" aria-expanded={refused === d.order_id} disabled={busy} onClick={() => void refusedAnItem(d)}>
                            {t('ds.ref.open')}
                          </button>
                        </span>
                      )}
                      {!d.paid && mayComp && d.state === 'out' && stop === undefined && <small data-settle-refused-first="">{t('ds.ref.first')}</small>}
                    </span>
                  )}
                  {counting && d.state === 'delivered' && !d.paid && (
                    <RefusedItems d={d} open={fix === d.order_id && refused === d.order_id} locked={busy} refusals={compRefusals} onPick={(line, order) => setSheet({ k: 'comp', line, order })} onChanged={p.onChanged} onAnswered={() => setErr((x) => (x !== null && x === compLine.current ? null : x))} />
                  )}
                </span>
                <span className="dk-row__r row dk-x-gap6">
                  {d.paid ? <Chip tone="ok" icon="check">{t('ds.paid')}</Chip> : <Money m={back || paidAt !== undefined ? 0 : doors && (said === 'open' || said === 'ticked' || said === 'later') ? atDoor : said === 'none' || said === 'not_there' ? cashFor(d, taps) : d.cash_due_minor} />}
                  {counting && !back && (
                    <button type="button" className="tk-btn" data-settle-fix="" aria-expanded={fix === d.order_id} onClick={() => (setRefused(null), setFix((f) => (f === d.order_id ? null : d.order_id)))}>
                      {t('ds.fix')}
                    </button>
                  )}
                </span>
                {doors && (
                  <DoorPayments
                    rider={r.name}
                    d={d}
                    taps={taps}
                    modeName={modeName}
                    locked={!counting || busy}
                    onPicture={(ask) => setSheet({ k: 'picture', order_id: d.order_id, ask })}
                    onThere={(ask) => setSheet({ k: 'check', order_id: d.order_id, ask })}
                    onNotThere={(ask) => doorSay(d.order_id, { not_there: ask.id })}
                    onHasCash={(ask) => doorSay(d.order_id, { not_there: ask.id, has_cash: true })}
                    onLater={() => doorSay(d.order_id, 'later')}
                    onAgain={() => doorSay(d.order_id, 'again')}
                    onNoCash={() => tick !== null && doorSay(d.order_id, { tick: { ...tick, rider_took_cash: false } })}
                  />
                )}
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
                <input ref={typedBox} dir="ltr" inputMode="numeric" data-settle-typed="" {...selectsAll} value={typed} onChange={(e) => setTyped(e.currentTarget.value.replace(/[^0-9]/g, '').slice(0, 7))} />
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

        {verdict.kind === 'extra' && ready === 'ok' && taps.extra_for !== null && extraChoices(r, taps).length > 0 && (
          <div className="dk-row" data-settle-extra-for="">
            <span className="dk-row__m">
              {extraFor(r, taps, verdict.minor).map((x) => (
                <b key={x.order_id}>{fill(t('ds.ex.for'), { amount: money(x.amount_minor), d: carriedTag(extraChoices(r, taps).find((c) => c.order_id === x.order_id)?.token_label ?? x.order_id) })}</b>
              ))}
              {taps.extra_for.length === 0 && <b>{fill(t('ds.ex.for_none'), { amount: money(verdict.minor) })}</b>}
            </span>
            {counting && (
              <button type="button" className="tk-btn" data-settle-extra-change="" onClick={() => setSheet({ k: 'extra' })}>
                {t('ds.fix')}
              </button>
            )}
          </div>
        )}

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
        {phase.k !== 'waiting' && !onlyMarks && <FinalChoiceRow buttons={finals} chosen={finalNow} onPick={setFinalPick} />}
        {/* 12r: why it cannot go on, and a refusal, stay in view with the buttons */}
        <div className="dl-foot">
          {counting && ready !== 'ok' && ready !== 'count' && ready !== 'doors' && <div className="tk-hint" data-settle-need="">{ready === 'bags' && openBag !== undefined ? fill(t('ds.need.bag_open'), { d: carriedTag(openBag.token_label) }) : ready === 'door_number' && badNumber !== null ? `${carriedTag(badNumber.d.token_label)}: ${t(badNumber.why)}` : t(ready === 'nothing' && anyLater ? 'ds.need.nothing_later' : NEED_KEY[ready])}</div>}
          {err !== null && (
            <div className="tk-banner tk-banner--warn" role="alert">
              {err}
            </div>
          )}
          <div className="dlg__f" data-settle-fiscal-slot="">
            {phase.k === 'waiting' ? (
              <button type="button" className="tk-btn tk-btn--lg" data-settle-take-back="" onClick={() => void takeBack()}>
                {t('ds.take_back')}
              </button>
            ) : (
              <>
                {counting && given === 0 && should_minor > 0 ? (
                  <button type="button" className="tk-btn tk-btn--lg" data-settle-no-cash="" aria-pressed={taps.no_cash} disabled={busy} onClick={() => setTaps((x) => ({ ...x, no_cash: !x.no_cash }))}>
                    {t('ds.no_cash')}
                  </button>
                ) : (
                  <button type="button" className="tk-btn tk-btn--lg" onClick={p.onClose}>
                    {t('ds.back')}
                  </button>
                )}
                <button
                  type="button"
                  className="tk-btn tk-btn--lg tk-btn--primary"
                  data-settle-go=""
                  aria-disabled={busy || (ready !== 'ok' && ready !== 'extra') || cash === null}
                  onClick={() => (ready === 'extra' ? setSheet({ k: 'extra' }) : counting && ready === 'ok' && much !== undefined ? setSheet({ k: 'much' }) : void send(phase.k === 'approved' ? phase.alert_id : undefined))}
                >
                  {onlyMarks ? (
                    laters.length === 0 ? fill(t('ds.save_backs'), { n: String(backs.length) }) : backs.length === 0 ? fill(t('ds.save_later'), { n: String(laters.length) }) : t('ds.save_marks')
                  ) : ready === 'doors' && firstDoor !== null ? (
                    fill(t('ds.first_check'), { d: carriedTag(firstDoor.token_label) })
                  ) : ready === 'extra' ? (
                    t('ds.ex.ask')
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
      </div>
    </Dialog>
  );
}
