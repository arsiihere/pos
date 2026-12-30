import type { ReactNode } from 'react';
import type { AlertRow } from '../../alerts/store';
import { PassScreen } from '../../pass/PassScreen';
import { HeldRoute } from '../orders/order-screen/Held';
import { OrderScreen } from '../orders/order-screen/OrderScreen';
import { OpenOrders } from '../orders/lists/OpenOrders';
import { QueueLog } from '../orders/queue/QueueLog';
import { TakeawayHome } from '../orders/takeaway/TakeawayHome';
import { OrderView } from '../orders/view/OrderView';
import { ZoneStock } from '../orders/zones/ZoneStock';
import type { MapAlertRow } from '../tables/map/filters';
import { TableMap } from '../tables/map/TableMap';
import { TableSheet } from '../tables/sheet/TableSheet';
import type { StaffRoute } from './routes';

// 02a §8, 02b §8 (W0.6): which lane's screen a 02 route mounts, as a direct child of the .pu root (the frames'
// .map / .order layouts are flex children of it, so no wrapper). The lane replaces the component body (W0.6 stubs
// render nothing), never this table.

export type SlotRoute = Exclude<StaffRoute, { name: 'inbox' } | { name: 'requests' } | { name: 'test_alert' } | { name: 'receipts' } | { name: 'manager' }>;

export function isSlotRoute(route: StaffRoute): route is SlotRoute {
  return !['inbox', 'requests', 'test_alert', 'receipts', 'manager'].includes(route.name);
}

/** What the shell hands the slots beyond the route (02a IR-5): the 01d alert store's rows, for the map's flags, and
 *  the map's New order (02b's New order sheet, opened by the shell). */
export interface SlotProps {
  alertRows?: readonly AlertRow[];
  onNewOrder?: () => void;
}

function mapProps(props: SlotProps): { alertRows?: readonly AlertRow[]; onNewOrder?: () => void } {
  return { ...(props.alertRows === undefined ? {} : { alertRows: props.alertRows }), ...(props.onNewOrder === undefined ? {} : { onNewOrder: props.onNewOrder }) };
}

export function slotContent(route: SlotRoute, props: SlotProps = {}): ReactNode {
  switch (route.name) {
    case 'tables':
      // ⚠️ 02a-DINE DN-1 (lane U1a): the same shape as the sheet's route, so opening / closing a sheet keeps the floor
      // mounted (its Mine / legend filter, density and scroll)
      return (
        <>
          <TableMap {...mapProps(props)} />
          {null}
        </>
      );
    case 'table':
      // the sheet opens over the map
      return (
        <>
          <TableMap {...mapProps(props)} />
          <TableSheet table_id={route.table_id} seating_id={route.seating_id} {...(props.alertRows === undefined ? {} : { alertRows: props.alertRows as readonly MapAlertRow[] })} />
        </>
      );
    case 'order':
      return <OrderScreen key={`${route.order_type}:${route.id}:${route.free === undefined ? '' : 'free'}`} order_type={route.order_type} id={route.id} {...(route.free === undefined ? {} : { free: route.free })} {...(route.floor === undefined ? {} : { floor: route.floor })} {...(route.table === undefined ? {} : { table: route.table })} />;
    case 'orders':
      return route.type === undefined ? <OpenOrders /> : <OpenOrders type={route.type} />;
    case 'order_view':
      return <OrderView order_id={route.order_id} />;
    case 'held':
      return <HeldRoute />;
    case 'zones':
      return <ZoneStock />;
    case 'queue':
      return <QueueLog />;
    case 'me':
      // 20b (lane A): the phone's Me tab (person, sign out); the shell draws nothing here yet
      return null;
    case 'takeaway':
      // 02b-TK C2-1 (CHANGES §1): the Takeaway tab is the order screen in takeaway mode
      return <TakeawayHome />;
    case 'pass':
      return <PassScreen />; // 03b W0.6 (Q-58)
  }
}

export function RouteSlot({ route, ...props }: { route: SlotRoute } & SlotProps) {
  return <>{slotContent(route, props)}</>;
}
