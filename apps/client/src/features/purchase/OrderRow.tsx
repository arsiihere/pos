import { useEffect, useRef, type RefObject } from 'react';
import { Ico } from '../alerts/ui';
import { useSupplierRead } from '../suppliers/api';
import { usePurchaseReads } from './api';
import { openLines } from './Orders';
import { amount, day, joined, named, num, po } from './words';

// 15 v0.3 §8 S-1, S-4: the way in on Inventory's page: to order, and what is on the way or late.
// ⚠️ O-18: above them each order of today or earlier with "It came"; its weights only when the branch fills them in (O-18a).
/** what had arrived of each open order when the page was last read */
export type OrdersSeen = ReadonlyMap<string, number>;

/** `onMoved`: goods of an order were written elsewhere, or an order went: the page around it is of an earlier moment (QA P8B-02); `seen` is the page's, so it holds while an inner page is open */
export function OrderRow({ canOrder, filled, onOpen, onCame, onMoved, seen }: { canOrder: boolean; filled: boolean; onOpen: (page: 'order' | 'one' | 'orders') => void; onCame: ((order_id: string) => void) | null; onMoved: () => void; seen: RefObject<OrdersSeen | null> }) {
  const reads = usePurchaseReads();
  const [read] = useSupplierRead(() => reads.orders('open'), 'open');
  const all = read.k === 'ready' ? read.data.orders : [];
  const today = read.k === 'ready' ? read.data.today : '';
  const moved = useRef(onMoved);
  moved.current = onMoved;
  useEffect(() => {
    if (read.k !== 'ready') return;
    const now = new Map(read.data.orders.map((o) => [o.order_id, o.lines.reduce((n, l) => n + l.arrived, 0)]));
    const was = seen.current;
    seen.current = now;
    if (was !== null && [...was].some(([id, n]) => now.get(id) !== n)) moved.current();
  }, [read, seen]);
  const due = onCame === null ? [] : all.filter((o) => o.state !== 'waiting' && o.due_date <= today).sort((a, b) => (a.due_date === b.due_date ? a.order_no - b.order_no : a.due_date < b.due_date ? -1 : 1));
  const late = all.filter((o) => o.late).length;
  const text = read.k !== 'ready' ? po('orders') : late > 0 ? po('row_late', { n: num(all.length - late), late: num(late) }) : all.length === 0 ? po('orders') : po('row', { n: num(all.length) });
  return (
    <>
      {due.map((o) => {
        const lines = joined(openLines(o).map((l) => (filled ? `${named(l.name)} ${amount(l.rest, l.stock_unit)}` : named(l.name))));
        return (
          <div key={o.order_id} className={`og-due inv-full${o.late ? ' is-late' : ''}`} data-came-order={o.order_no}>
            <span>
              <b>
                <bdi>{o.supplier_name}</bdi>
              </b>
              <small>{o.late ? po('home.late', { lines, day: day(o.due_date) }) : po('home.row', { lines })}</small>
            </span>
            <button type="button" className="btn btn--primary" onClick={() => onCame!(o.order_id)}>
              {po('it_came')}
            </button>
          </div>
        );
      })}
      {canOrder && (
        <button type="button" className="og-home inv-full" data-row="order-goods" onClick={() => onOpen('order')}>
          <span>{po('back')}</span>
          <Ico name="chev" />
        </button>
      )}
      {/* ⚠️ 15 v0.4 O-48 */}
      {canOrder && (
        <button type="button" className="og-home inv-full" data-row="order-one" onClick={() => onOpen('one')}>
          <span>{po('one.title')}</span>
          <Ico name="chev" />
        </button>
      )}
      <button type="button" className={`og-home inv-full${late > 0 ? ' is-open' : ''}`} data-row="orders" onClick={() => onOpen('orders')}>
        <span>{text}</span>
        <Ico name="chev" />
      </button>
    </>
  );
}
