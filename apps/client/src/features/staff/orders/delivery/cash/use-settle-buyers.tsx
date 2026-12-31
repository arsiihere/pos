import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { billingApi } from '../../../../billing/api';
import { BuyerSheet, type BuyerIssue } from '../../../../billing/BillSheets';
import type { BillView } from '../../../../billing/contracts';
import { useShell } from '../../../shell/hooks';
import { money } from '../../money';
import { PERMIT_POLL_MS } from '../intake/use-intake';
import type { SettleTaps } from './door-settle-model';
import type { RiderCash } from './model';

/**
 * ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75) in the settle with door payments, the same rules as `RiderSettle.tsx`: a delivery whose bill
 * needs the buyer's details has its own row; Settle opens the desk's form (or its Skip) for one such delivery after the other,
 * before anything is sent. What was typed or skipped belongs to that delivery only and lives in memory only (B19).
 * `here` = the deliveries this settle takes: one that came back or is checked later is never asked.
 */
export function useSettleBuyers(o: { r: RiderCash; here: ReadonlyArray<{ order_id: string }>; buyers: SettleTaps['buyers']; set(order_id: string, b: { name: string; type: string; value: string } | null): void; fail(words: string): void; clear(): void }) {
  const shell = useShell();
  const bills = useMemo(() => billingApi(shell.api), [shell.api]);
  /** the bills that went above the amount after Q2 was read; those that need none any more */
  const [late, setLate] = useState<readonly string[]>([]);
  const [free, setFree] = useState<readonly string[]>([]);
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [form, setForm] = useState<{ order_id: string; bill: BillView; error: BuyerIssue | null; chain: boolean } | null>(null);
  const needs = o.r.deliveries.filter((d) => !d.paid && (d.blocker === 'BUYER_ID_REQUIRED' || late.includes(d.order_id)) && !free.includes(d.order_id)).map((d) => d.order_id);
  const answered = (id: string) => o.buyers[id] !== undefined || skipped.includes(id);
  const skip = (id: string) => setSkipped((x) => (x.includes(id) ? x : [...x, id]));

  const read = async (order_id: string): Promise<BillView | null> => {
    const res = await bills.bill({ order_id }).catch(() => null);
    if (res === null || !res.ok || (res.data as Partial<BillView>).buyer === undefined) return null;
    if (res.data.buyer.threshold_minor !== null) setThreshold(res.data.buyer.threshold_minor);
    return res.data;
  };
  const first = needs[0];
  useEffect(() => {
    if (first !== undefined && threshold === null) void read(first); // one read: the amount is the branch's
  }, [first]);

  /** the form of the first of `queue` that still needs one; true = a form is open or a bill could not be read, so nothing is sent */
  const ask = async (queue: readonly string[], chain: boolean, error: BuyerIssue | null = null): Promise<boolean> => {
    for (const order_id of queue) {
      const bill = await read(order_id);
      if (bill === null) {
        o.fail(t('ds.err.no_answer'));
        return true;
      }
      if (bill.buyer.required && !bill.buyer.waived) {
        setForm({ order_id, bill, error, chain });
        return true;
      }
      if (bill.buyer.waived) skip(order_id);
      else setFree((x) => [...x, order_id]);
    }
    setForm(null);
    return false;
  };
  const after = (order_id: string) => {
    o.clear();
    const rest = form?.chain === true ? open().filter((id) => id !== order_id) : [];
    setForm(null);
    if (rest.length > 0) void ask(rest, true);
  };
  /** those of this settle that nobody has answered yet */
  const open = () => needs.filter((id) => o.here.some((d) => d.order_id === id) && !answered(id));

  // a manager's yes to Skip reaches the open form: the bill read again at the request's close, a reconnect and every 15 s
  const formOf = form?.order_id ?? null;
  useEffect(() => {
    if (formOf === null) return;
    let on = true;
    const again = async () => {
      const bill = await read(formOf);
      if (!on || bill === null) return;
      if (bill.buyer.waived) skip(formOf);
      setForm((f) => (f === null || f.order_id !== formOf ? f : { ...f, bill }));
    };
    const timer = setInterval(() => void again(), PERMIT_POLL_MS);
    const off = shell.live.subscribe((msg) => {
      if (msg.kind === 'reconnect') void again();
    });
    const offClosed = onRequestClosed(() => void again());
    return () => {
      on = false;
      clearInterval(timer);
      off();
      offClosed();
    };
  }, [formOf, bills, shell.live]);

  /** #8 refused: `order_id`'s bill needs the details now */
  const refused = (order_id: string, bill: BillView | null) => {
    setLate((x) => (x.includes(order_id) ? x : [...x, order_id]));
    setFree((x) => x.filter((id) => id !== order_id));
    setSkipped((x) => x.filter((id) => id !== order_id));
    if (bill === null) return;
    if (bill.buyer.threshold_minor !== null) setThreshold(bill.buyer.threshold_minor);
    setForm({ order_id, bill, error: null, chain: true });
  };
  /** #8 refused what was typed; the hub names no delivery, so each typed one is asked again */
  const wrong = (issue: BuyerIssue) => {
    const typed = needs.filter((id) => o.buyers[id] !== undefined);
    for (const id of typed) o.set(id, null);
    if (typed.length > 0) void ask(typed, true, issue);
  };

  const sheet: ReactNode =
    form === null ? null : (
      <BuyerSheet
        key={form.order_id}
        bill={form.bill}
        orderId={form.order_id}
        error={form.error}
        onUse={(b) => {
          o.set(form.order_id, { name: b.name, type: b.tax_id.type, value: b.tax_id.value });
          after(form.order_id);
        }}
        onWaived={(x) => {
          if (x === 'pending' || x === 'withdrawn') return;
          if (x === 'waived') skip(form.order_id);
          else setFree((y) => [...y, form.order_id]);
          after(form.order_id);
        }}
        onClose={() => (form.bill.buyer.waived ? after(form.order_id) : setForm(null))}
      />
    );

  /** the delivery's own row in the settle */
  const row = (order_id: string, locked: boolean): ReactNode => {
    if (!needs.includes(order_id)) return null;
    const state = skipped.includes(order_id) ? 'waived' : o.buyers[order_id] !== undefined ? 'added' : 'needed';
    return (
      <span className={`tk-banner ${state === 'waived' ? 'tk-banner--info' : state === 'added' ? 'tk-banner--ok' : 'tk-banner--warn'} dl-settle-buyer`} data-settle-buyer={state}>
        <span className="grow">{state === 'waived' ? t('billing.buyer.waived') : state === 'added' ? t('billing.buyer.added') : fill(t('billing.buyer.needed'), { threshold: threshold === null ? '' : money(threshold) })}</span>
        {!locked && state !== 'waived' && (
          <button type="button" className="tk-btn" onClick={() => (o.set(order_id, null), void ask([order_id], false))}>
            {t(state === 'added' ? 'billing.buyer.change' : 'billing.buyer.add')}
          </button>
        )}
      </span>
    );
  };

  return { needs, open, ask, refused, wrong, sheet, row };
}
