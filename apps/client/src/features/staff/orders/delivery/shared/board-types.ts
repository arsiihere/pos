// 12 v1.5 §6.3 Q1 `GET /queries/delivery-board` — the one client copy of its contract (hub
// `apps/hub/src/delivery/queries/board.ts` BoardDelivery / BoardRider / DeliveryBoard). The board, the drawer and the
// Takeaway strip read it from here (task 11b; the round-1 copies in board/ and detail/ fold into it).
// DR-1: the customer fields come only on a device whose profile shows the `delivery` screen (owner 12-Q40 (7)).
// DR-2 / DR-15: riders from the day's attendance. DR-5: running area pauses.

export type DeliveryState = 'waiting' | 'out' | 'delivered' | 'came_back';

/** One Q1 `deliveries[]` row. */
export interface BoardDelivery {
  order_id: string;
  bill_key: string;
  token_label: string;
  state: DeliveryState;
  area_name: string;
  pay_plan: 'cod' | 'prepaid';
  paid: boolean;
  cash_due_minor: number;
  promised_at: number;
  late: boolean;
  ready: { points_ready: number; points: number };
  rider?: { staff_id: string; name: string };
  trip_id?: string;
  came_back_reason?: string;
  /** ⚠️ 12r RC-8 (QA R-47): the bag of a came-back key is lost; it may still be picked (cooked again) */
  bag_lost?: true;
  /** ⚠️ 12 v1.6 (QA round 2, bug 33; R-2): a came-back unpaid COD key of a blacklisted customer — the hub refuses it */
  cod_blacklisted?: true;
  /** ⚠️ 12 v1.6 (QA R3-07, owner D-23): a pay-first delivery sent held — not in the kitchen until it is paid */
  held?: true;
  /** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): the kitchen dropped it (03a §3.3 abandon); `no_tap_ms` = the branch's setting */
  kitchen_dropped?: { no_tap_ms: number };
  // ⚠️ 12 v1.5 DR-1: on a `delivery`-screen device only
  customer_name?: string | null;
  phone?: string | null;
  address_text?: string | null;
  landmark?: string | null;
  /** ⚠️ 12 v1.6 (owner D-6): the rider note, Delivery-screen devices only */
  rider_note?: string | null;
  items_count?: number;
  placed_by_name?: string;
  placed_at?: number;
  came_back_at?: number | null;
  /** ⚠️ 12r v0.12 RC-2 (QA R-14): the rider's tap */
  delivered_at?: number | null;
  /** 12 delivery QA ui (bug 35; D-4): the note typed when it came back; DR-1 device only */
  came_back_note?: string | null;
  ready_eta_ms?: number | null;
  pays_with_minor?: number | null;
  change_minor?: number | null;
}

export interface BoardTripStop {
  order_id: string;
  token_label: string;
  area_name: string;
  promised_at: number;
  state: string;
}

/** ⚠️ 12 v1.5 DR-2: a rider of the day (attendance, DR-15). Round-1 hubs sent riders out only, without `state`. */
export interface BoardRider {
  staff_id: string;
  name: string;
  state?: 'free' | 'out' | 'not_in';
  in_since?: number;
  out_at?: number;
  out_deliveries: number;
  out_since?: number;
  trip?: { trip_id: string; dispatched_at: number; stops: BoardTripStop[]; back_by: number };
  to_hand_in_minor?: number;
}

/** Q1 `data`. */
export interface DeliveryBoardData {
  deliveries: BoardDelivery[];
  riders: BoardRider[];
  /** ⚠️ 12 v1.5 DR-5 */
  paused_areas?: Array<{ area_id: string; until_ms: number }>;
}
