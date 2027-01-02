export const ErrorCatalogue = {
  VALIDATION_FAILED: { status: 400 },
  DEVICE_TOKEN_INVALID: { status: 401 },
  SESSION_INVALID: { status: 401 },
  SESSION_EXPIRED: { status: 401 },
  ADMIN_SESSION_REQUIRED: { status: 401 },
  PAIRING_TOKEN_INVALID: { status: 401 },
  REGISTRATION_CODE_INVALID: { status: 401 },
  BRANCH_API_KEY_INVALID: { status: 401 },
  JWT_INVALID: { status: 401 },
  PIN_INVALID: { status: 401 },
  LOGIN_INVALID: { status: 401 },
  REFRESH_TOKEN_INVALID: { status: 401 },
  PASSWORD_INVALID: { status: 401 },
  PERMISSION_DENIED: { status: 403 },
  GUEST_NETWORK_FORBIDDEN: { status: 403 },
  DEVICE_REVOKED: { status: 403 },
  BRANCH_MISMATCH: { status: 403 },
  DEVICE_TYPE_NOT_ALLOWED: { status: 403 },
  DEVICE_NOT_OWNED: { status: 403 },
  // 05a §9
  DEVICE_ACCESS_DENIED: { status: 403 },
  HOST_NOT_ALLOWED: { status: 403 },
  STATION_LOGOUT_NOT_ALLOWED: { status: 403 },
  PASSWORD_CHANGE_REQUIRED: { status: 403 },
  ROUTE_NOT_FOUND: { status: 404 },
  STAFF_NOT_FOUND: { status: 404 },
  STATION_NOT_FOUND: { status: 404 },
  DEVICE_NOT_FOUND: { status: 404 },
  SESSION_NOT_FOUND: { status: 404 },
  PAIRING_REQUEST_NOT_FOUND: { status: 404 },
  BRANCH_NOT_FOUND: { status: 404 },
  ZONE_NOT_FOUND: { status: 404 },
  FLOOR_NOT_FOUND: { status: 404 },
  TABLE_NOT_FOUND: { status: 404 },
  PROGRAM_NOT_FOUND: { status: 404 },
  TAX_CLASS_NOT_FOUND: { status: 404 },
  CATEGORY_NOT_FOUND: { status: 404 },
  MENU_ITEM_NOT_FOUND: { status: 404 },
  ROLE_NOT_FOUND: { status: 404 },
  VARIANT_GROUP_NOT_FOUND: { status: 404 },
  STOCK_ITEM_NOT_FOUND: { status: 404 },
  RECIPE_NOT_FOUND: { status: 404 }, // 08 v1.1 Part B §9 (F-1; foundation v1.16 §6.2 append)
  MODIFIER_GROUP_NOT_FOUND: { status: 404 },
  DEAL_NOT_FOUND: { status: 404 },
  ALERT_NOT_FOUND: { status: 404 },
  POINT_NOT_FOUND: { status: 404 },
  ORDER_NOT_FOUND: { status: 404 },
  // 03c §9
  PRINTER_NOT_FOUND: { status: 404 },
  PRINT_JOB_NOT_FOUND: { status: 404 },
  // 05 §9
  BILL_NOT_FOUND: { status: 404 },
  SHIFT_NOT_FOUND: { status: 404 },
  INVOICE_NOT_FOUND: { status: 404 },
  PAYMENT_NOT_FOUND: { status: 404 },
  PAYMENT_MODE_NOT_FOUND: { status: 404 },
  PETTY_CASH_NOT_FOUND: { status: 404 },
  Z_REPORT_NOT_FOUND: { status: 404 },
  TABLE_ALREADY_LOCKED: { status: 409 },
  TABLE_LOCK_NOT_HELD: { status: 409 },
  TABLE_NEEDS_CLEANING: { status: 409 },
  TABLE_NOT_OPEN: { status: 409 },
  TABLE_SEATING_CHANGED: { status: 409 },
  TABLE_HANDOVER_PENDING: { status: 409 },
  TABLE_HANDOVER_STALE: { status: 409 },
  HANDOVER_TARGET_UNAVAILABLE: { status: 409 },
  TABLE_NOT_FREE: { status: 409 },
  TABLE_MERGED: { status: 409 },
  MERGE_BLOCKED_BY_VOID: { status: 409 },
  SPLIT_INVALID: { status: 409 },
  TABLE_NO_ORDERS: { status: 409 },
  TABLE_HAS_OPEN_ORDERS: { status: 409 },
  // ⚠️ 02a v1.1.13 §9 (dine-in QA1 D1-2, D1-8)
  TABLE_HAS_UNSERVED: { status: 409 },
  TABLE_NOT_YOURS: { status: 409 },
  // ⚠️ 02a v1.1.14 §9 (DN-G16)
  MERGE_OTHER_FLOOR: { status: 409 },
  ITEM_WRONG_STAGE: { status: 409 },
  VOID_PENDING: { status: 409 },
  SYNC_SEQ_GAP: { status: 409 },
  DEVICE_SESSION_ACTIVE: { status: 409 },
  HUB_NOT_PROVISIONED: { status: 409 },
  SETUP_IN_PROGRESS: { status: 409 },
  CONFIG_NAME_TAKEN: { status: 409 },
  CONFIG_IN_USE: { status: 409 },
  BUSINESS_DAY_NOT_OPEN: { status: 409 },
  STAFF_NAME_TAKEN: { status: 409 },
  LAST_ADMIN_REQUIRED: { status: 409 },
  OWN_ADMIN_ACCESS: { status: 409 },
  STAFF_LINKED_TO_OWNER: { status: 409 },
  CONFIG_STALE: { status: 409 },
  REQUEST_NOT_PENDING: { status: 409 },
  STATION_PAUSED: { status: 409 },
  STATION_PAUSE_DISABLED: { status: 409 },
  ORDER_NOT_IN_ENGINE: { status: 409 },
  RETURN_ALREADY_OPEN: { status: 409 },
  ORDER_ITEM_ID_IN_USE: { status: 409 },
  ITEM_UNAVAILABLE: { status: 409 },
  ITEM_OUT_OF_HOURS: { status: 409 },
  ITEM_SOLD_OUT: { status: 409 },
  STOCK_INSUFFICIENT: { status: 409 },
  LINE_NOT_WEIGHED: { status: 409 },
  LINE_WEIGHT_PENDING: { status: 409 },
  LINE_ALREADY_SETTLED: { status: 409 },
  COMP_NOT_ALLOWED: { status: 409 },
  COMP_PENDING: { status: 409 },
  ORDER_BILLED: { status: 409 },
  // 03b §9
  ITEM_UNDO_WINDOW_CLOSED: { status: 409 },
  PASS_UNDO_WINDOW_CLOSED: { status: 409 },
  // 03c §9
  PRINT_JOB_NOT_PENDING: { status: 409 },
  // 03c v1.0.6 §9 (Q-14)
  ALERT_ALREADY_CLOSED: { status: 409 },
  // 04 §9
  VOID_NOT_ALLOWED: { status: 409 },
  DAY_CLOSE_BLOCKED: { status: 409 },
  // 05 §9
  BILL_NOT_OPEN: { status: 409 },
  BILL_CLOSE_BLOCKED: { status: 409 },
  DISCOUNT_PENDING: { status: 409 },
  BUYER_ID_REQUIRED: { status: 409 },
  BILL_TOTAL_CHANGED: { status: 409 },
  // 05 v1.0.37 §9 (owner 2026-11-28 QA-R2, R2-1)
  BILL_DUE_CHANGED: { status: 409 },
  BILL_BALANCE_DUE: { status: 409 },
  BILL_PARTLY_PAID: { status: 409 },
  LINE_IN_CLOSED_SPLIT: { status: 409 },
  BILL_HAS_PAYMENTS: { status: 409 },
  BILL_REOPEN_PENDING: { status: 409 },
  BILL_REOPEN_NOT_SUPPORTED: { status: 409 },
  LINE_NOT_COMPED: { status: 409 },
  SHIFT_NOT_OPEN: { status: 409 },
  SHIFT_ALREADY_OPEN: { status: 409 },
  DRAWER_IN_USE: { status: 409 },
  PETTY_ADVANCE_SETTLED: { status: 409 },
  // 05 v1.0.40 §9 (owner 2026-11-29 DESK-QA, DG-5, DG-8, DG-11)
  REMOVE_PAYMENT_PENDING: { status: 409 },
  TENDER_CONFIRM_REQUIRED: { status: 422 },
  DISCOUNT_APPROVED: { status: 409 },
  // 05 v1.0.12 §9 (owner R-58)
  SERVICE_CHARGE_NOT_APPLIED: { status: 409 },
  REGISTRATION_CODE_KIND_UNSUPPORTED: { status: 422 },
  HANDOVER_TARGET_INVALID: { status: 422 },
  CONFIG_REFERENCE_INVALID: { status: 422 },
  IDEMPOTENCY_KEY_MISMATCH: { status: 422 },
  STOCK_NOT_TRACKED: { status: 422 },
  PASSWORD_UNCHANGED: { status: 422 },
  REQUEST_PIN_REQUIRED: { status: 422 },
  OPTION_CHOICE_INVALID: { status: 422 },
  ZONE_ITEM_NOT_CONFIGURED: { status: 422 },
  // 03b §9
  ITEM_DONE_CONFIRM_REQUIRED: { status: 422 },
  PASS_RECEIVER_INVALID: { status: 422 },
  // 05 §9
  BILL_SPLIT_INVALID: { status: 422 },
  DISCOUNT_TOO_LARGE: { status: 422 },
  PAYMENT_MODE_NOT_FISCAL: { status: 422 },
  PAYMENT_EXCEEDS_BALANCE: { status: 422 },
  PAYMENT_REFERENCE_REQUIRED: { status: 422 },
  PAYMENT_CASH_STEP: { status: 422 },
  DRAWER_DEVICE_INVALID: { status: 422 },
  // 05a §9
  DEVICE_ACCESS_SELF: { status: 422 },
  PETTY_SETTLE_MISMATCH: { status: 422 },
  CLIENT_UPGRADE_REQUIRED: { status: 426 },
  // ⚠️ 12 v1.6 D-18 (owner 2026-12-21; QA R3-22): client-only — a page on an old build refuses a command on the device
  // (never sent on the wire, `details.local: true`); registered as every code is (owner 09:31 answer 1)
  CLIENT_RELOAD_REQUIRED: { status: 426 },
  PIN_LOCKED_OUT: { status: 429 },
  DEVICE_LOCKED_OUT: { status: 429 },
  IP_LOCKED_OUT: { status: 429 },
  LOGIN_LOCKED_OUT: { status: 429 },
  INTERNAL_ERROR: { status: 500 },
  SERVICE_UNAVAILABLE: { status: 503 },
  // 02b v1.0.25 §9
  PICKUP_TIME_INVALID: { status: 422 },
  // 00 HPA v1.13 §9
  DISPLAY_NOT_ENABLED: { status: 403 },
  TRACKING_LINK_INVALID: { status: 404 },
  RATE_LIMITED: { status: 429 },
  // 03c v1.0.16 §9
  TAKEAWAY_SLIP_NOT_ALLOWED: { status: 409 },
  // 01a v2.11 §9
  SHORT_CODE_IN_USE: { status: 409 },
  // 05 v1.0.40 §9 (owner 2026-11-29 DESK-QA, D-1; DG-1, DG-3, DG-4)
  PETTY_ADVANCE_SELF: { status: 422 },
  PETTY_ADVANCE_CAP: { status: 422 },
  PETTY_SETTLE_PENDING: { status: 409 },
  // 05 v1.0.41 §9 (owner 2026-11-29 DESK-BUILD; DB-2, DB-3, DB-4, DB-12, DB-14, DB-23)
  PAYMENT_MODE_TAX_NOT_SET: { status: 409 },
  PAYMENT_REFERENCE_INVALID: { status: 422 },
  PAYMENT_NOT_VERIFIABLE: { status: 409 },
  RETURN_PENDING: { status: 409 },
  RETURN_UNITS_EXCEEDED: { status: 422 },
  INVOICE_NOT_RETURNABLE: { status: 409 },
  RETURN_REFUNDED: { status: 409 },
  RETURN_NOT_FOUND: { status: 404 },
  BILL_CODE_NOT_FOUND: { status: 404 },
  // 05 v1.0.47 R-Q3 (lead + owner 2026-11-29 DESK QA1; QA-8, F26): a wallet reference already used today on that mode
  PAYMENT_REFERENCE_DUPLICATE: { status: 409 },
  // 05 v1.0.48 R2-Q1 (lead 2026-11-30 DESK QA2; QB-1, R2-1): a payment on a bill whose card is on another device's machine
  // RETIRED by 05 v1.0.50 S1 (card machines removed): kept because foundation §6.2 lists it as retired; never returned
  CARD_ON_MACHINE: { status: 409 },
  // 05 v1.0.50 S2 (owner 2026-11-30 DESK simplify): a pay command from a device that is not the bill's live holder
  BILL_HELD_ELSEWHERE: { status: 409 },
  // 05 v1.0.52 QA4-2 (R4-2): cash to the safe above the drawer's expected cash (record and approval)
  DROP_OVER_DRAWER: { status: 409 },
  // 08 v1.4 Part C §9 (row F-1; foundation v1.18 §6.2 append): an unknown business day (08c reports, 08d), an unknown
  // or archived meal person (CompLine C11, cloud §6.8)
  BUSINESS_DAY_NOT_FOUND: { status: 404 },
  MEAL_PERSON_NOT_FOUND: { status: 404 },
  // 08 v1.4 Part D §9 (row F-3; foundation v1.18 §6.2 append; Dp-10, Dp-23). An unknown business_day_id is 08c's
  // BUSINESS_DAY_NOT_FOUND above (Dp-10). Reasons (details.reason, untyped here): INVENTORY_ITEM_NOT_TRACKED
  // 'not_a_item' | 'not_cooked_item' | 'not_packet'; INVENTORY_DAY_NOT_ALLOWED 'not_closed' | 'has_sheet' | 'later_sheet'
  // | 'other_day_open' (08 v1.4.5 S1b-5) | 'day_open' | 'item_not_counted' (08 v1.4.8 E5-12) (no 'unknown', Dp-10); new reasons 'weigh_required' on CONFIG_REFERENCE_INVALID (S4) and 'not_own_entry' on
  // PERMISSION_DENIED (S19), 'may_not_receive' (08 v1.4.8 E5-21).
  INVENTORY_NOT_CONFIGURED: { status: 409 },
  INVENTORY_ITEM_NOT_TRACKED: { status: 422 },
  INVENTORY_LARGE_QUANTITY: { status: 422 },
  INVENTORY_DAY_NOT_ALLOWED: { status: 409 },
  INVENTORY_COUNT_MISSING: { status: 409 },
  INVENTORY_MOVES_AFTER_COUNT: { status: 409 },
  INVENTORY_SHEET_CLOSED: { status: 409 }, // S20, reserved: appended, unused until 08d-3 (Dp-7)
  INVENTORY_SHEET_NOT_FOUND: { status: 404 },
  INVENTORY_ENTRY_NOT_FOUND: { status: 404 },
  INVENTORY_ENTRY_REVERSED: { status: 409 },
  // 08 v1.4.8 Part D §9 (E5-3 – E5-8; foundation v1.21 §6.2 append): the bill of a delivery
  INVENTORY_PRICE_CHANGED: { status: 409 },
  INVENTORY_PRICE_LOST: { status: 409 },
  INVENTORY_LARGE_PRICE: { status: 422 },
  INVENTORY_BILL_MISMATCH: { status: 422 },
  // 07 v0.9.1 §9 (owner R3-m-2; foundation v1.19 §6.2, the first 413 row): the cloud owner-days ingest's body limit,
  // details { limit_bytes } (1 048 576 compressed from bodyLimit; 8 388 608 decoded from the gzip parser)
  PAYLOAD_TOO_LARGE: { status: 413 },
  // ⚠️ Changed by 13 v1.0 §9 (Customers; Foundation v1.22 §6.2): 403 PERMISSION_DENIED { reason: 'contact_masked' } reuses the foundation code
  CUSTOMER_NOT_FOUND: { status: 404 },
  CUSTOMER_ALREADY_EXISTS: { status: 409 },
  CUSTOMER_PHONE_TAKEN: { status: 409 },
  CUSTOMER_PHONE_LIMIT: { status: 409 },
  CUSTOMER_PHONE_NOT_FOUND: { status: 404 },
  CUSTOMER_LAST_PHONE: { status: 409 },
  CUSTOMER_ADDRESS_NOT_FOUND: { status: 404 },
  CUSTOMER_ADDRESS_EXISTS: { status: 409 },
  CUSTOMER_ADDRESS_LIMIT: { status: 409 },
  CUSTOMER_ORDER_MISMATCH: { status: 422 },
  CUSTOMER_BLACKLIST_ENTRY_EXISTS: { status: 409 },
  CUSTOMER_ARCHIVED: { status: 409 },
  CUSTOMER_TAG_INVALID: { status: 422 },
  CUSTOMER_TAG_LIMIT: { status: 409 },
  // ⚠️ Changed by 12 v1.3 §9 (Delivery; Foundation v1.22 §6.2, append only); reused: SHIFT_NOT_OPEN, PICKUP_TIME_INVALID,
  // CUSTOMER_ADDRESS_NOT_FOUND, VALIDATION_FAILED, PERMISSION_DENIED, DAY_CLOSE_BLOCKED, PAYMENT_MODE_INVALID
  DELIVERY_DISABLED: { status: 409 },
  DELIVERY_AREA_INVALID: { status: 422 },
  DELIVERY_PREPAID_ONLY: { status: 409 },
  DELIVERY_PREPAID_UNAVAILABLE: { status: 409 },
  DELIVERY_CHARGE_TAX_CLASS_REQUIRED: { status: 422 },
  DELIVERY_NOT_DISPATCHABLE: { status: 409 },
  RIDER_INVALID: { status: 422 },
  DELIVERY_NOT_OUT: { status: 409 },
  DELIVERY_STATE_CHANGED: { status: 409 },
  DELIVERY_NOT_EDITABLE: { status: 409 },
  ORDER_NOT_DELIVERY: { status: 422 },
  DELIVERY_CHARGE_LOCKED: { status: 409 },
  DELIVERY_BILL_FROZEN: { status: 409 },
  DELIVERY_PERMIT_PENDING: { status: 409 },
  DELIVERY_PERMIT_INVALID: { status: 409 },
  DELIVERY_NOT_SETTLEABLE: { status: 409 },
  TRIP_FLOAT_NOT_OPEN: { status: 409 },
  FLOAT_NEEDS_DRAWER_SHIFT: { status: 409 },
  DELIVERY_SETTLE_PENDING: { status: 409 },
  RIDER_SHORT_APPROVAL_STALE: { status: 409 },
  RIDER_RECEIVABLE_EXCEEDED: { status: 409 },
  RIDER_RECEIVABLE_CLOSED: { status: 409 },
  TRIP_ALREADY_EXISTS: { status: 409 },
  SETTLEMENT_ALREADY_EXISTS: { status: 409 },
  // ⚠️ 12 v1.4 §9 / Foundation v1.22 list it as reused, but no earlier spec added it: appended here (S-4 gives 422;
  // §11 task 10, #8 / #9 cash mode checks)
  PAYMENT_MODE_INVALID: { status: 422 },
  // ⚠️ Changed by 12 v1.5 §9 (DR-5, DR-7, DR-15 / 12-Q45; Foundation §6.2, append only)
  DELIVERY_AREA_PAUSED: { status: 409 },
  DELIVERY_PAY_PLAN_INVALID: { status: 409 },
  RIDER_NOT_IN: { status: 409 },
  RIDER_ON_TRIP: { status: 409 },
  // ⚠️ Changed by 12 v1.5 §6.1 common / §9 (step-8 review F-2; Foundation §6.2, append only): a client id used on another subject
  DELIVERY_ID_ALREADY_EXISTS: { status: 409 },
  // 10 v0.19 §9 (foundation v1.21 F-5 §6.2 append): the key card (A23) and the restore hold (A24d / A24e; RESTORE_HOLD
  // defined by 05 row B-1). 10's CLI exits (OPERATOR_BUSY, RESTORE_*) are not HTTP codes and stay in 10 §9.
  KEY_CARD_NOT_PRINTED: { status: 409 },
  KEY_CARD_MISMATCH: { status: 409 },
  RESTORE_NOT_HELD: { status: 409 },
  RESTORE_HOLD: { status: 409 },
  // 10 v0.19 A3b / §9 (row P-0, 03c v1.0.38 P-0): a `usb` printer saved on a Windows hub; a broken rule, not a
  // malformed request (HA16-19)
  USB_NOT_SUPPORTED_ON_HOST: { status: 422 },
  // 10 v0.21 §9 / A24e (owner 2026-12-18; foundation §6.2 append): the Confirm lacks a confirmation the rules require,
  // details { needed: 'none_found_confirmed' | 'old_backup_confirmed' | 'confirm_large', days, jump, clock_trusted }
  RESTORE_CONFIRMATION_REQUIRED: { status: 422 },
  // ⚠️ Changed by 05 v1.0.101 §9 (rows FB-1, FB-10; Foundation §6.2, append only): Final with PRA asked where there is
  // no authority (or before its switch date); a Final bill that cannot be sent later (a credit, or already credited)
  FISCAL_NOT_AVAILABLE: { status: 422 },
  FISCALIZE_LATER_INVALID: { status: 409 },
  // ⚠️ Changed by 14 v0.3 §7 (Foundation §6.2, append only): suppliers and khata
  SUPPLIER_NOT_FOUND: { status: 404 },
  SUPPLIER_BILL_NOT_FOUND: { status: 404 },
  SUPPLIER_INACTIVE: { status: 409 },
  SUPPLIER_NAME_TAKEN: { status: 409 },
  SUPPLIER_OPENING_EXISTS: { status: 409 },
  SUPPLIER_BILL_IN_OPENING: { status: 409 },
  SUPPLIER_BILL_SAME: { status: 409 },
  SUPPLIER_CHANGED: { status: 409 },
  SUPPLIER_PAYMENT_WAITING: { status: 409 },
  SUPPLIER_OVERPAID: { status: 409 },
  SUPPLIER_BACK_TOO_MUCH: { status: 409 },
  SUPPLIER_ENTRY_UNDONE: { status: 409 },
  // 02q v1.0 §9 (Foundation §6.2, append only): table QR ordering
  QR_CODE_INVALID: { status: 404 },
  GUEST_TOKEN_INVALID: { status: 401 },
  QR_NOT_ALLOWED: { status: 409 },
  QR_LINE_GONE: { status: 409 },
  QR_QUOTE_CHANGED: { status: 409 },
  QR_ITEMS_REFUSED: { status: 409 },
  QR_CART_FULL: { status: 422 },
  TABLE_ALREADY_CLAIMED: { status: 409 },
  // ⚠️ Changed by 15 v0.3 §7 (Foundation §6.2, append only): purchase orders (8A)
  PURCHASE_ORDER_NOT_FOUND: { status: 404 },
  PURCHASE_ORDER_CHANGED: { status: 409 },
  PURCHASE_ORDER_OPEN: { status: 409 },
  // ⚠️ 8B: petty cash joined to deliveries
  PETTY_CASH_CHANGED: { status: 409 },
  PETTY_JOIN_TOO_MUCH: { status: 409 },
  // ⚠️ Changed by 12r v0.9 §9 (Foundation §6.2, append only): the cloud relay does not know this phone's token (yet)
  RELAY_TOKEN_INVALID: { status: 401 },
  // ⚠️ Changed by 12r v0.10 §9 (append only): a track upload while the branch has it off; a trail that is unknown or swept
  RIDER_TRACKING_OFF: { status: 409 },
  TRIP_NOT_FOUND: { status: 404 },
  // ⚠️ Changed by 12r v0.10 §9 (Foundation §6.2, append only): the picture of a door payment (§6.5)
  DOOR_PAYMENT_NOT_FOUND: { status: 404 },
  DOOR_PHOTO_INVALID: { status: 422 },
  // 12r v0.10 §6.8 (13 v1.3 L-5): ArchiveCustomer is refused
  CUSTOMER_HAS_OPEN_DELIVERY: { status: 409 },
  CUSTOMER_BLACKLISTED: { status: 409 },
  // ⚠️ Changed by 05a v1.0.21 §9 (append only): a request that did not come from the rider app, approved as a rider phone
  RIDER_APP_REQUIRED: { status: 422 },
  // ⚠️ Changed by 12r v0.12 §3.1a SW-2 (append only): a rider phone, or what only the rider app brings, while the branch has it off
  RIDER_APP_OFF: { status: 409 },
  // ⚠️ Changed by 21 v0.5 §4 (append only): changing an order's type, moving a dish
  ORDER_CHANGED: { status: 409 },
  ORDER_MOVED: { status: 409 },
  ORDER_CHANGE_BLOCKED: { status: 409 },
  ORDER_CHANGE_INVALID: { status: 422 },
} as const;

export type ErrorCode = keyof typeof ErrorCatalogue;

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: ErrorCode, details: Record<string, unknown> = {}) {
    super(code);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

export function statusOf(code: ErrorCode): number {
  return ErrorCatalogue[code].status;
}
