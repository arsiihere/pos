import { navigate } from '../../../../../app/router';
import { useShell } from '../../../shell/hooks';
import { startOrder } from '../../new-order/NewOrderSheet';
import { useDrafts } from '../../order-screen/OrderScreen';
import { useHeldMine } from '../../order-screen/held-list';
import { DeliveryDrawer } from '../detail';
import { DELIVERY_START, deliveryOffered } from '../shared/intake-model';
import { DeliveryBoard } from './DeliveryBoard';

// 12 v1.5 §8 Board (§11 task 11b): the Delivery screen joins the three task-11 parts —
// the board (lane BOARD), the one-delivery drawer (lane DETAIL) and New delivery (lane ORDER).
export function DeliveryBoardPage() {
  const shell = useShell();
  const drafts = useDrafts();
  // ⚠️ 12 v1.6 §8 (QA item 5; v1.5 Hold row): the held delivery drafts on this counter are reached from the board
  const held = useHeldMine(drafts, shell.device.id, shell.me?.staff_id ?? null);
  const heldDeliveries = held.list.filter((d) => d.order_type === 'delivery').length;
  const canOrder = deliveryOffered(shell.config.snapshot()?.delivery, shell.screens, shell.permissions.allowed('take-order'));
  const newOrder = async () => {
    if (shell.me === null) return;
    const href = await startOrder({ drafts, device_id: shell.device.id, staff_id: shell.me.staff_id, order_type: 'delivery', details: { delivery: DELIVERY_START }, nowMs: Math.floor(shell.clock.nowMs()) });
    navigate(href);
  };
  // 12 delivery QA ui (bug 22; 12 v1.6 §8 "Add only while WAITING", the drawer's offer says why otherwise): Add items
  // opens a delivery draft that adds to this delivery — the order screen's add-to path (02b `adds_to_order_id`)
  const addItems = async (row: { order_id: string; token_label: string }, onClose: () => void) => {
    if (shell.me === null) return;
    const n = Number(/^D(\d+)/.exec(row.token_label)?.[1] ?? NaN);
    const href = await startOrder({ drafts, device_id: shell.device.id, staff_id: shell.me.staff_id, order_type: 'delivery', details: { adds_to: { order_id: row.order_id, token: Number.isNaN(n) ? null : n } }, nowMs: Math.floor(shell.clock.nowMs()) });
    onClose();
    navigate(href);
  };
  return (
    <DeliveryBoard
      renderDrawer={(order_id, onClose, start, onShowMap) => <DeliveryDrawer order_id={order_id} onClose={onClose} start={start} onShowMap={onShowMap} {...(canOrder ? { onAddItems: (row) => void addItems(row, onClose) } : {})} />}
      {...(canOrder ? { onNewOrder: () => void newOrder() } : {})}
      {...(heldDeliveries > 0 ? { held: { count: heldDeliveries, onOpen: () => navigate('/held') } } : {})}
    />
  );
}
