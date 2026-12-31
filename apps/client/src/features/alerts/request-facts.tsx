import { useContext, useEffect, useSyncExternalStore } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { RequestNote } from '../billing/contracts';
import { billingApi, type BillingTransport } from '../billing/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { differenceText } from '../audit/labels';
import { methodName } from '../desk/PayCol';
import { isGiveBack, reasonText } from './labels';

// ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (R10-3, R10-4; lead ruling "Phone = desk"): THE facts of a manager request — a cash
// difference's Short / Extra + amount + reason + note, a return's / a reopen's payment methods by name, a removal's
// payment, a discount's bill now → after — read ONCE (`GET /queries/request-note`, which folds DB-44's variance-reason in)
// and worded ONCE here. Every surface that shows a request reads this module: the phone's approval cards
// (desk/devices/PhoneApprovals via `withRequestFacts`), the inbox / requests-to-answer card (alerts/ui OpenCard), the
// answer sheet (alerts/AnswerSheet), and Manager home's request list (desk/manager/ManagerHome). The phone's own
// variance-reason read (`withVarianceReasons`) and its separate note read are deleted.

/** the kinds whose card has facts to read (every 05 manager request with a note / reason, and the cash difference) */
export const FACT_KINDS: ReadonlySet<string> = new Set([
  'shift_variance',
  'remove_payment',
  'discount',
  'remove_service_charge',
  'reopen_bill',
  'remove_comp',
  'close_without_buyer_id',
  'petty_cash',
  'petty_settle',
  'return_items',
  'rider_short', // 12 v1.7 D-1 (a), H4-m15 (12r QA R-86)
]);

export interface RequestFacts {
  /** the reason in words ("Don’t know", "Wrong amount"); null without one */
  reason: string | null;
  /** the cashier's note as typed; null without one */
  note: string | null;
  /** a return's / a reopen's bill was paid by — full method names ("Card · HBL + Cash"); null otherwise */
  paid_by: string | null;
  /** a payment removal's payment: its method and who took it, when */
  payment_of: { method: string; name: string | null; at: number; amount_minor: number; /** ⚠️ 05 v1.0.106 PC-6 */ given_back: boolean } | null;
  /** a discount's bill now → after (the hub's compute) */
  discount: { now_minor: number; after_minor: number; discount_minor: number; base_minor: number | null } | null;
}

/** the one conversion of the hub's read into the card's facts */
export function factsOf(kind: string, n: RequestNote): RequestFacts {
  const reason = n.reason_code === null ? null : kind === 'shift_variance' ? differenceText({ variance_minor: null, reason_code: n.reason_code, note_text: null }) || n.reason_code : (reasonText(n.reason_code, { kind_label_key: `alert.${kind}.card` }) ?? n.reason_code);
  const pay = n.payment;
  const paid = n.paid_by ?? [];
  const d = n.discount;
  return {
    reason,
    note: n.note === '' ? null : n.note,
    paid_by: paid.length === 0 ? null : paid.map((m) => methodName({ mode_id: m.mode_id, name: m.mode_name, kind: m.mode_kind, wallet: m.wallet })).join(' + '),
    payment_of: pay === undefined ? null : { method: methodName({ mode_id: pay.mode_id, name: pay.mode_name, kind: pay.mode_kind, wallet: pay.wallet }), name: pay.taken_by_name, at: pay.taken_at, amount_minor: pay.amount_minor, given_back: pay.direction === 'out' },
    discount: d === undefined ? null : { now_minor: d.now_minor, after_minor: d.after_minor, discount_minor: d.discount_minor, base_minor: d.base_minor ?? null },
  };
}

/**
 * The card's facts as ONE line, the same on every surface: a cash difference "Extra Rs 62 · Don’t know · Recounted"
 * (the Money trail's own `differenceText`); a return / reopen "Paid by Card · HBL"; a removal "Cash · taken by Ali at
 * 9:14 PM"; then the reason and the note. Null when there is nothing to say.
 */
export function factsLine(kind: string, amount_minor: number | null | undefined, f0: RequestFacts | null, clock?: (ms: number) => string, noReason = false): string | null {
  // ⚠️ 05 v1.0.76 QA17 NIT 24: a surface that already names the reason never prints it again
  const f = f0 === null || !noReason ? f0 : { ...f0, reason: null };
  if (kind === 'shift_variance') {
    const line = differenceText({ variance_minor: amount_minor ?? null, reason_code: null, note_text: null });
    const parts = [line === '' ? null : line, f?.reason ?? null, f?.note ?? null].filter((x): x is string => x !== null && x !== '');
    return parts.length === 0 ? null : parts.join(' · ');
  }
  if (f === null) return null;
  const pay = f.payment_of === null ? null : f.payment_of.name === null || clock === undefined ? f.payment_of.method : fill(t(f.payment_of.given_back ? 'billing.desk.rm.give_back_of' : 'billing.desk.rm.payment_of'), { method: f.payment_of.method, name: f.payment_of.name, time: clock(f.payment_of.at) });
  const parts = [f.paid_by === null ? null : fill(t('billing.desk.ret.paid_by'), { method: f.paid_by }), pay, f.reason, f.note === null ? null : `“${f.note}”`];
  const out = parts.filter((x): x is string => x !== null && x !== '');
  return out.length === 0 ? null : out.join(' · ');
}

/** the hub read, as the shell's transport serves it */
export type RequestNoteReader = (alert_id: string, kind: string) => Promise<HubResult<RequestNote>>;

/** 12r QA R-88: the read got no answer (no network, let go at a sign-in, a fault of the hub). A refusal is an answer. */
export const noAnswer = (e: HubError): boolean => e.kind !== 'api' || e.status >= 500;
/** the wait before read n + 1 of a request whose reads got no answer */
export const againIn = (n: number): number => [1_000, 2_000, 5_000][n] ?? 10_000;

/** one cache of request facts per shell and person: an answer is read once; without an answer it is asked again while a card shows it */
export interface RequestFactsStore {
  get(alert_id: string): RequestFacts | null | undefined;
  /** a card shows this request, until the returned function is called */
  watch(alert_id: string, kind: string): () => void;
  subscribe(fn: () => void): () => void;
  version(): number;
}

export function createRequestFactsStore(read: RequestNoteReader): RequestFactsStore {
  const cache = new Map<string, RequestFacts | null>();
  const pending = new Set<string>();
  const cards = new Map<string, number>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const subs = new Set<() => void>();
  let v = 0;
  const load = (id: string, kind: string, n: number): void => {
    if (cache.has(id) || pending.has(id) || timers.has(id)) return;
    pending.add(id);
    void read(id, kind)
      .catch((): HubResult<RequestNote> => ({ ok: false, error: { kind: 'network' } }))
      .then((r) => {
        pending.delete(id);
        if (r.ok || !noAnswer(r.error)) {
          cache.set(id, r.ok ? factsOf(kind, r.data) : null);
          v += 1;
          for (const s of subs) s();
        } else if (cards.has(id)) {
          timers.set(id, setTimeout(() => (timers.delete(id), load(id, kind, n + 1)), againIn(n)));
        }
      });
  };
  return {
    get: (id) => cache.get(id),
    watch(id, kind) {
      if (!FACT_KINDS.has(kind)) return () => undefined;
      cards.set(id, (cards.get(id) ?? 0) + 1);
      load(id, kind, 0);
      return () => {
        const left = (cards.get(id) ?? 1) - 1;
        if (left > 0) return void cards.set(id, left);
        cards.delete(id);
        clearTimeout(timers.get(id));
        timers.delete(id);
      };
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    version: () => v,
  };
}

/** one store per shell and person (what a person may read is theirs); outside a shell (unit renders) no facts are read */
const STORES = new WeakMap<object, { staff_id: string | null; store: RequestFactsStore }>();
function storeOf(shell: Shell | null): RequestFactsStore | null {
  if (shell === null) return null;
  const staff_id = shell.me?.staff_id ?? null;
  let s = STORES.get(shell.api);
  if (s === undefined || s.staff_id !== staff_id) {
    const api = billingApi(shell.api as unknown as BillingTransport);
    s = { staff_id, store: createRequestFactsStore((id, kind) => api.requestNote(id, kind)) };
    STORES.set(shell.api, s);
  }
  return s.store;
}

/** a request's facts on any surface (null until read, or outside the shell / without facts) */
export function useRequestFacts(alert_id: string, kind: string): RequestFacts | null {
  const store = storeOf(useContext(ShellContext));
  useSyncExternalStore(store?.subscribe ?? noSub, store?.version ?? zero);
  useEffect(() => store?.watch(alert_id, kind), [store, alert_id, kind]);
  return store?.get(alert_id) ?? null;
}
const noSub = () => () => undefined;
const zero = () => 0;

/** ⚠️ 05 v1.0.106 PC-6: " · Cash" beside the amount on the banner and the PIN page, only for a give-back */
export const GiveBackMethod = ({ row }: { row: Parameters<typeof isGiveBack>[0] & { alert_id: string } }) => (isGiveBack(row) ? <PaymentMethod row={row} /> : null);
function PaymentMethod({ row }: { row: { alert_id: string; kind: string } }) {
  const f = useRequestFacts(row.alert_id, row.kind);
  return f?.payment_of == null ? null : (
    <>
      {' · '}
      <bdi>{f.payment_of.method}</bdi>
    </>
  );
}

/** the facts line of a request card (`data-facts`), the same text on the desk, the phone and the inbox */
export function RequestFactsLine({ alert_id, kind, amount_minor, className, clock, noReason }: { alert_id: string; kind: string; amount_minor: number | null | undefined; className?: string; clock?: (ms: number) => string; noReason?: boolean }) {
  const f = useRequestFacts(alert_id, kind);
  const line = factsLine(kind, amount_minor, f, clock, noReason);
  if (line === null) return null;
  return (
    <div className={className} data-facts="">
      <bdi>{line}</bdi>
    </div>
  );
}
