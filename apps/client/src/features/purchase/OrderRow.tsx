import { Ico } from '../alerts/ui';
import { useSupplierRead } from '../suppliers/api';
import { usePurchaseReads } from './api';
import { num, po } from './words';

// 15 v0.3 §8 S-1, S-4: the way in on Inventory's page: to order, and what is on the way or late.
export function OrderRow({ canOrder, onOpen }: { canOrder: boolean; onOpen: (page: 'order' | 'orders') => void }) {
  const reads = usePurchaseReads();
  const [read] = useSupplierRead(() => reads.orders('open'), 'open');
  const all = read.k === 'ready' ? read.data.orders : [];
  const late = all.filter((o) => o.late).length;
  const text = read.k !== 'ready' ? po('orders') : late > 0 ? po('row_late', { n: num(all.length - late), late: num(late) }) : all.length === 0 ? po('orders') : po('row', { n: num(all.length) });
  return (
    <>
      {canOrder && (
        <button type="button" className="inv-dlrow inv-full" data-row="order-goods" onClick={() => onOpen('order')}>
          <span>{po('back')}</span>
          <Ico name="chev" />
        </button>
      )}
      <button type="button" className={`inv-dlrow inv-full${late > 0 ? ' is-open' : ''}`} data-row="orders" onClick={() => onOpen('orders')}>
        <span>{text}</span>
        <Ico name="chev" />
      </button>
    </>
  );
}
