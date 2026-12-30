import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { itemText } from '../../../../../i18n/line-qty';
import { carriedTag } from '../../../../../i18n/token-label';
import { billingApi } from '../../../../billing/api';
import { onRequestClosed } from '../../../../alerts/request-closes';
import { useShell } from '../../../shell/hooks';
import { CompWaiting } from '../../actions/CompWaiting';
import { pendingCompsOf } from '../../actions/pending-comps';
import type { SeatingLine } from '../../contracts';
import { compOffered, type LineOrder } from '../../view/LineActions';
import { PERMIT_POLL_MS, permitStateOf } from '../intake/use-intake';
import type { RiderCashDelivery } from './model';

// 12 v1.10 §8 RiderSettle extras "Refused items", CH-5, 12-Q34, test 58 (12r QA R-09; frame RiderReturnFix): the customer took
// the order but not one of its dishes. Under a DELIVERED unpaid order: its dishes (every order of the key, never the delivery
// charge); the one tapped opens 02b's own CompSheet, a manager answers as for every comp, and Q2 is read again. An open request
// stands under the order also with Change closed, asked here or on another counter: #8 is refused until it is answered (S-5).

type Load = { k: 'loading' } | { k: 'failed' } | { k: 'ready'; orders: LineOrder[] };

export function RefusedItems(p: { d: RiderCashDelivery; open: boolean; locked: boolean; /** grows when #8 was refused for an open request: read again, it may be another counter's */ refusals: number; onPick(line: SeatingLine, order: LineOrder): void; onChanged(): void; /** no request of this order waits any more */ onAnswered(): void }) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const store = pendingCompsOf(shell);
  useSyncExternalStore(store.subscribe, store.version);
  const [load, setLoad] = useState<Load>({ k: 'loading' });
  const request = useRef(0);
  const { order_id, token_label, cash_due_minor } = p.d;
  const read = useCallback(async () => {
    const mine = ++request.current;
    const s = shellRef.current;
    try {
      // the key's orders: the root and what was added to it (the bill has the lines of all of them)
      const bill = await billingApi(s.api).bill({ order_id });
      const ids = [...new Set([order_id, ...(bill.ok ? (bill.data.lines ?? []).map((l) => l.order_id) : [])])];
      const views = await Promise.all(ids.map((id) => s.orders.orderView(id)));
      if (mine !== request.current) return;
      const orders = views.flatMap((v) => (v.ok && v.data.kind === 'order' ? [v.data.order] : []));
      if (!bill.ok || orders.length < ids.length) return setLoad((was) => (was.k === 'ready' ? was : { k: 'failed' }));
      setLoad({ k: 'ready', orders: orders.map((o) => ({ order_id: o.order_id, order_type: 'delivery', ident: carriedTag(token_label), billed: o.billed, lines: o.lines })) });
    } catch {
      if (mine === request.current) setLoad((was) => (was.k === 'ready' ? was : { k: 'failed' }));
    }
  }, [order_id, token_label]);
  // read when it shows, when she opens it, and when its price changed (a comp approved on another device)
  useEffect(() => {
    void read();
  }, [read, p.open, cash_due_minor, p.refusals]);

  const orders = load.k === 'ready' ? load.orders : [];
  const waiting = orders.flatMap((o) => o.lines).filter((l) => store.forLine(l) !== null);
  const onChanged = useRef(p.onChanged);
  onChanged.current = p.onChanged;
  const again = useCallback(() => {
    void read();
    onChanged.current();
  }, [read]);
  const asked = waiting.length > 0;
  useEffect(() => {
    if (!asked) return;
    const offClosed = onRequestClosed(again);
    const timer = setInterval(again, PERMIT_POLL_MS);
    return () => {
      offClosed();
      clearInterval(timer);
    };
  }, [asked, again]);

  // ⚠️ 12r QA R-27: the request that waited is gone: the settle's line about it goes, and a no to her own request is told here
  const [no, setNo] = useState(false);
  const ids = waiting.map((l) => store.forLine(l)!.alert_id).join();
  const before = useRef('');
  const onAnswered = useRef(p.onAnswered);
  onAnswered.current = p.onAnswered;
  useEffect(() => {
    const gone = before.current.split(',').filter((id) => id !== '' && !ids.split(',').includes(id));
    before.current = ids;
    if (ids !== '') return setNo(false);
    if (gone.length === 0) return;
    onAnswered.current();
    let live = true;
    void shellRef.current.api
      .query<{ requests?: unknown }>('/queries/my-requests')
      .then((r) => {
        const rows = r.ok && Array.isArray(r.data.requests) ? r.data.requests : [];
        if (live) setNo(gone.some((id) => permitStateOf(rows, id, { alert_id: id, state: 'pending', waiting_for: [] }).state === 'rejected'));
      })
      .catch(() => undefined);
    return () => void (live = false);
  }, [ids]);

  const chargeItem = (shell.config.snapshot() as { delivery?: { charge_item?: { item_id: string } | null } } | null)?.delivery?.charge_item?.item_id ?? null;
  const dishes = orders.flatMap((order) => order.lines.filter((l) => (chargeItem === null || l.item_id !== chargeItem) && compOffered(shell, l, order)).map((line) => ({ line, order })));
  if (!asked && !p.open && !no) return null;
  return (
    <span className="dl-ask" data-refused={order_id}>
      {p.open && (
        <>
          <b>{t('ds.ref.q')}</b>
          {load.k === 'failed' && <small role="alert">{t('errors.UNKNOWN')}</small>}
          {dishes.map(({ line, order }) => (
            <button key={line.order_item_id} type="button" className="tk-btn" data-refused-item={line.order_item_id} disabled={p.locked} onClick={() => p.onPick(line, order)}>
              <bdi>{itemText(line.name, { ...line, units: line.live_units - line.comped_units })}</bdi>
            </button>
          ))}
          {load.k === 'ready' && dishes.length === 0 && !asked && <small>{t('ds.ref.none')}</small>}
          <small>{fill(t('ds.ref.whole'), { back: t('dc.came_back') })}</small>
        </>
      )}
      {no && !asked && <small data-refused-no="">{t('pass.manager_rejected')}</small>}
      {waiting.map((l) => (
        <CompWaiting key={l.order_item_id} line={l} onChanged={again} />
      ))}
    </span>
  );
}
