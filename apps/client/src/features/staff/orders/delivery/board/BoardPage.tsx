import { navigate } from '../../../../../app/router';
import { useShell } from '../../../shell/hooks';
import { startOrder } from '../../new-order/NewOrderSheet';
import { useDrafts } from '../../order-screen/OrderScreen';
import { DeliveryDrawer } from '../detail';
import { DELIVERY_START, deliveryOffered } from '../shared/intake-model';
import { DeliveryBoard } from './DeliveryBoard';

// 12 v1.5 §8 Board (§11 task 11b): the Delivery screen joins the three task-11 parts —
// the board (lane BOARD), the one-delivery drawer (lane DETAIL) and New delivery (lane ORDER).
export function DeliveryBoardPage() {
  const shell = useShell();
  const drafts = useDrafts();
  const canOrder = deliveryOffered(shell.config.snapshot()?.delivery, shell.screens, shell.permissions.allowed('take-order'));
  const newOrder = async () => {
    if (shell.me === null) return;
    const href = await startOrder({ drafts, device_id: shell.device.id, staff_id: shell.me.staff_id, order_type: 'delivery', details: { delivery: DELIVERY_START }, nowMs: Math.floor(shell.clock.nowMs()) });
    navigate(href);
  };
  return (
    <DeliveryBoard
      renderDrawer={(order_id, onClose) => <DeliveryDrawer order_id={order_id} onClose={onClose} />}
      {...(canOrder ? { onNewOrder: () => void newOrder() } : {})}
    />
  );
}
