import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DomainError, ErrorCatalogue, statusOf } from './errors';
import * as domain from './index';

function walk(dir: string, out: string[] = []): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith('.ts')) out.push(path);
  }
  return out;
}

describe('errors', () => {
  it('[C-2; 01a v2.11 §9; F §6.2] registers the new error statuses', () => {
    expect(ErrorCatalogue).toHaveProperty('SHORT_CODE_IN_USE', { status: 409 });
  });

  it('[S-3; 03c v1.0.16 §9; F §6.2] registers the new error statuses', () => {
    expect(ErrorCatalogue).toHaveProperty('TAKEAWAY_SLIP_NOT_ALLOWED', { status: 409 });
  });

  it('[H-1; 00 HPA v1.13 §9; F §6.2] registers the new error statuses', () => {
    expect(ErrorCatalogue).toHaveProperty('DISPLAY_NOT_ENABLED', { status: 403 });
    expect(ErrorCatalogue).toHaveProperty('TRACKING_LINK_INVALID', { status: 404 });
    expect(ErrorCatalogue).toHaveProperty('RATE_LIMITED', { status: 429 });
  });

  it('[08c F-1; 08 C§9; F v1.18 §6.2] registers BUSINESS_DAY_NOT_FOUND and MEAL_PERSON_NOT_FOUND (404)', () => {
    expect(ErrorCatalogue).toHaveProperty('BUSINESS_DAY_NOT_FOUND', { status: 404 });
    expect(ErrorCatalogue).toHaveProperty('MEAL_PERSON_NOT_FOUND', { status: 404 });
  });

  it('[12r v0.10 §9; F §6.2] registers RIDER_TRACKING_OFF (409) and TRIP_NOT_FOUND (404)', () => {
    expect(ErrorCatalogue).toHaveProperty('RIDER_TRACKING_OFF', { status: 409 });
    expect(ErrorCatalogue).toHaveProperty('TRIP_NOT_FOUND', { status: 404 });
  });

  it('[12r v0.9 §9; F §6.2] registers RELAY_TOKEN_INVALID (401), the cloud relay\'s unknown token', () => {
    expect(ErrorCatalogue).toHaveProperty('RELAY_TOKEN_INVALID', { status: 401 });
  });

  it('[07 §9; F v1.19 §6.2] registers PAYLOAD_TOO_LARGE (413), the cloud ingest\'s body limit (owner R3-m-2)', () => {
    expect(ErrorCatalogue).toHaveProperty('PAYLOAD_TOO_LARGE', { status: 413 });
    expect(statusOf('PAYLOAD_TOO_LARGE')).toBe(413);
  });

  // ⚠️ 12 v1.6 (owner D-18 + 09:31 answer 1, 2026-12-21; QA R3-22): the device's own refusal while it runs an old build —
  // client-only (never sent on the wire), registered like every code; 426 as its sibling CLIENT_UPGRADE_REQUIRED
  it('[12 v1.6 D-18; F v1.21 §6.2] registers CLIENT_RELOAD_REQUIRED (426), the stale page refusing a command', () => {
    expect(ErrorCatalogue).toHaveProperty('CLIENT_RELOAD_REQUIRED', { status: 426 });
  });
  it('[02q §9; F §6.2] registers the table QR codes', () => {
    const expected: Record<string, number> = {
      QR_CODE_INVALID: 404,
      GUEST_TOKEN_INVALID: 401,
      QR_NOT_ALLOWED: 409,
      QR_LINE_GONE: 409,
      QR_QUOTE_CHANGED: 409,
      QR_ITEMS_REFUSED: 409,
      QR_CART_FULL: 422,
      TABLE_ALREADY_CLAIMED: 409,
    };
    for (const [code, status] of Object.entries(expected)) expect(ErrorCatalogue).toHaveProperty(code, { status });
  });
  it('[10 §9; F v1.21 F-5 §6.2] registers the hub appliance codes: four 409s, USB_NOT_SUPPORTED_ON_HOST 422 and RESTORE_CONFIRMATION_REQUIRED 422', () => {
    const expected: Record<string, number> = {
      KEY_CARD_NOT_PRINTED: 409,
      KEY_CARD_MISMATCH: 409,
      RESTORE_NOT_HELD: 409,
      RESTORE_HOLD: 409,
      USB_NOT_SUPPORTED_ON_HOST: 422,
      // 10 v0.21 §9 (owner 2026-12-18): the Confirm's missing confirmation (A24e)
      RESTORE_CONFIRMATION_REQUIRED: 422,
    };
    for (const [code, status] of Object.entries(expected)) expect(ErrorCatalogue, code).toHaveProperty(code, { status });
    // 10 §9's CLI exits are not HTTP codes and stay out of the catalogue (F v1.21 F-5)
    for (const code of ['OPERATOR_BUSY', 'RESTORE_HUB_RUNNING', 'RESTORE_SWITCHED', 'RESTORE_GO_BACK_OPEN']) {
      expect(ErrorCatalogue, code).not.toHaveProperty(code);
    }
  });

  it('[08d P0.2] registers the 08 D§9 inventory codes (F-3); BUSINESS_DAY_NOT_FOUND stays 08c\'s one entry (Dp-10); INVENTORY_SHEET_CLOSED appended though reserved (Dp-7)', () => {
    const expected: Record<string, number> = {
      INVENTORY_NOT_CONFIGURED: 409,
      INVENTORY_ITEM_NOT_TRACKED: 422,
      INVENTORY_LARGE_QUANTITY: 422,
      INVENTORY_DAY_NOT_ALLOWED: 409,
      INVENTORY_COUNT_MISSING: 409,
      INVENTORY_MOVES_AFTER_COUNT: 409,
      INVENTORY_SHEET_CLOSED: 409,
      INVENTORY_SHEET_NOT_FOUND: 404,
      INVENTORY_ENTRY_NOT_FOUND: 404,
      INVENTORY_ENTRY_REVERSED: 409,
      // 08 v1.4.8 §9
      INVENTORY_PRICE_CHANGED: 409,
      INVENTORY_PRICE_LOST: 409,
      INVENTORY_LARGE_PRICE: 422,
      INVENTORY_BILL_MISMATCH: 422,
    };
    for (const [code, status] of Object.entries(expected)) expect(ErrorCatalogue, code).toHaveProperty(code, { status });
    expect(Object.keys(ErrorCatalogue).filter((c) => c.startsWith('INVENTORY_')).sort()).toEqual(Object.keys(expected).sort());
    expect(ErrorCatalogue).toHaveProperty('BUSINESS_DAY_NOT_FOUND', { status: 404 });
    const source = readFileSync(fileURLToPath(new URL('./errors.ts', import.meta.url)), 'utf8');
    expect(source.match(/^\s*BUSINESS_DAY_NOT_FOUND:/gm)).toHaveLength(1);
  });

  it('[F §6.2] every DomainError code used in source is in the catalogue', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const files = [...walk(join(root, 'apps')), ...walk(join(root, 'packages'))].filter((path) =>
      /\/(apps|packages)\/[^/]+\/src\//.test(path),
    );
    const used = new Set<string>();
    for (const path of files) {
      const text = readFileSync(path, 'utf8');
      for (const match of text.matchAll(/new DomainError\(\s*'([A-Z_]+)'/g)) {
        const code = match[1];
        if (code !== undefined) used.add(code);
      }
    }
    for (const code of used) expect(ErrorCatalogue).toHaveProperty(code);
  });

  it('[00 §9] spec 00 codes have their statuses', () => {
    expect(statusOf('PIN_INVALID')).toBe(401);
    expect(statusOf('DEVICE_NOT_OWNED')).toBe(403);
    expect(statusOf('HOST_NOT_ALLOWED')).toBe(403);
    expect(statusOf('STATION_LOGOUT_NOT_ALLOWED')).toBe(403);
    expect(statusOf('PAIRING_REQUEST_NOT_FOUND')).toBe(404);
    expect(statusOf('DEVICE_SESSION_ACTIVE')).toBe(409);
    expect(statusOf('REGISTRATION_CODE_KIND_UNSUPPORTED')).toBe(422);
    expect(statusOf('IP_LOCKED_OUT')).toBe(429);
    expect(statusOf('LOGIN_LOCKED_OUT')).toBe(429);
  });

  it('[01a §9] 01a codes have their statuses', () => {
    expect(statusOf('BRANCH_NOT_FOUND')).toBe(404);
    expect(statusOf('FLOOR_NOT_FOUND')).toBe(404);
    expect(statusOf('TABLE_NOT_FOUND')).toBe(404);
    expect(statusOf('PROGRAM_NOT_FOUND')).toBe(404);
    expect(statusOf('TAX_CLASS_NOT_FOUND')).toBe(404);
    expect(statusOf('CATEGORY_NOT_FOUND')).toBe(404);
    expect(statusOf('MENU_ITEM_NOT_FOUND')).toBe(404);
    expect(statusOf('CONFIG_NAME_TAKEN')).toBe(409);
    expect(statusOf('CONFIG_IN_USE')).toBe(409);
    expect(statusOf('BUSINESS_DAY_NOT_OPEN')).toBe(409);
    expect(statusOf('CONFIG_REFERENCE_INVALID')).toBe(422);
    expect(statusOf('IDEMPOTENCY_KEY_MISMATCH')).toBe(422);
    expect(statusOf('STOCK_NOT_TRACKED')).toBe(422);
  });

  it('[01b §9] 01b codes have their statuses', () => {
    expect(statusOf('ROLE_NOT_FOUND')).toBe(404);
    expect(statusOf('STAFF_NAME_TAKEN')).toBe(409);
    expect(statusOf('LAST_ADMIN_REQUIRED')).toBe(409);
    expect(statusOf('OWN_ADMIN_ACCESS')).toBe(409);
    expect(statusOf('STAFF_LINKED_TO_OWNER')).toBe(409);
    expect(statusOf('CONFIG_STALE')).toBe(409);
    expect(statusOf('PASSWORD_INVALID')).toBe(401);
    expect(statusOf('PASSWORD_UNCHANGED')).toBe(422);
    expect(statusOf('PASSWORD_CHANGE_REQUIRED')).toBe(403);
  });

  it('[01c §9] 01c codes have their statuses', () => {
    expect(statusOf('VARIANT_GROUP_NOT_FOUND')).toBe(404);
    expect(statusOf('STOCK_ITEM_NOT_FOUND')).toBe(404);
    expect(statusOf('RECIPE_NOT_FOUND')).toBe(404); // [08b F-1]
    expect(statusOf('MODIFIER_GROUP_NOT_FOUND')).toBe(404);
    expect(statusOf('DEAL_NOT_FOUND')).toBe(404);
  });

  it('[01d §9] 01d codes are in the catalogue with their statuses', () => {
    expect(ErrorCatalogue).toHaveProperty('ALERT_NOT_FOUND');
    expect(ErrorCatalogue).toHaveProperty('REQUEST_NOT_PENDING');
    expect(ErrorCatalogue).toHaveProperty('REQUEST_PIN_REQUIRED');
    expect(statusOf('ALERT_NOT_FOUND')).toBe(404);
    expect(statusOf('REQUEST_NOT_PENDING')).toBe(409);
    expect(statusOf('REQUEST_PIN_REQUIRED')).toBe(422);
  });

  it('[03a §9] 03a codes and 01a POINT_NOT_FOUND have their statuses', () => {
    expect(statusOf('STATION_PAUSED')).toBe(409);
    expect(statusOf('STATION_PAUSE_DISABLED')).toBe(409);
    expect(statusOf('ORDER_NOT_IN_ENGINE')).toBe(409);
    expect(statusOf('RETURN_ALREADY_OPEN')).toBe(409);
    expect(statusOf('POINT_NOT_FOUND')).toBe(404);
  });

  it('[03a §9] ORDER_NOT_IN_ENGINE { order_id } serialises to the F §6.1 envelope', () => {
    const e = new DomainError('ORDER_NOT_IN_ENGINE', { order_id: '01JBF3Q90A1B2C3D4E5F6G7H8M' });
    const body = JSON.parse(
      JSON.stringify({ error: { code: e.code, message: e.message, details: e.details, request_id: 'r1' } }),
    );
    expect(statusOf(e.code)).toBe(409);
    expect(body).toEqual({
      error: {
        code: 'ORDER_NOT_IN_ENGINE',
        message: 'ORDER_NOT_IN_ENGINE',
        details: { order_id: '01JBF3Q90A1B2C3D4E5F6G7H8M' },
        request_id: 'r1',
      },
    });
  });

  it('[F §6.2] DomainError carries code and details', () => {
    const e = new DomainError('STAFF_NOT_FOUND', { staff_id: 'x' });
    expect(e.code).toBe('STAFF_NOT_FOUND');
    expect(e.details).toEqual({ staff_id: 'x' });
  });
});

describe('[01a A-1] ZONE_NOT_FOUND', () => {
  it('[01a A-1] ZONE_NOT_FOUND is 404', () => {
    expect(statusOf('ZONE_NOT_FOUND')).toBe(404);
  });
});

describe('[02a §9] table codes', () => {
  it('[02a §9] each new code has its status', () => {
    const expected: Record<string, number> = {
      TABLE_NEEDS_CLEANING: 409,
      TABLE_NOT_OPEN: 409,
      TABLE_SEATING_CHANGED: 409,
      TABLE_HANDOVER_PENDING: 409,
      TABLE_HANDOVER_STALE: 409,
      HANDOVER_TARGET_INVALID: 422,
      HANDOVER_TARGET_UNAVAILABLE: 409,
      TABLE_NOT_FREE: 409,
      TABLE_MERGED: 409,
      MERGE_BLOCKED_BY_VOID: 409,
      SPLIT_INVALID: 409,
      TABLE_NO_ORDERS: 409,
      TABLE_HAS_OPEN_ORDERS: 409,
    };
    expect(Object.keys(expected)).toHaveLength(13);
    for (const [code, status] of Object.entries(expected)) {
      expect(ErrorCatalogue).toHaveProperty(code);
      expect(ErrorCatalogue[code as keyof typeof ErrorCatalogue].status).toBe(status);
    }
  });

  it('[02a v1.1.13 §9] dine-in QA1: TABLE_HAS_UNSERVED and TABLE_NOT_YOURS are 409', () => {
    expect(ErrorCatalogue.TABLE_HAS_UNSERVED.status).toBe(409);
    expect(ErrorCatalogue.TABLE_NOT_YOURS.status).toBe(409);
  });

  it('[02a §9] TABLE_NOT_FOUND, TABLE_ALREADY_LOCKED, TABLE_LOCK_NOT_HELD unchanged', () => {
    expect(statusOf('TABLE_NOT_FOUND')).toBe(404);
    expect(statusOf('TABLE_ALREADY_LOCKED')).toBe(409);
    expect(statusOf('TABLE_LOCK_NOT_HELD')).toBe(409);
  });
});

describe('[02b §9] ordering codes', () => {
  it('[02b v1.0.25 §3.2 step 2b, §9] exports the ten-minute lead and the 422 pickup error', () => {
    expect(domain).toHaveProperty('PICKUP_MIN_LEAD_MS', 600_000);
    expect(ErrorCatalogue).toHaveProperty('PICKUP_TIME_INVALID', { status: 422 });
  });

  it('[02b §9] each new code has its status', () => {
    const expected: Record<string, number> = {
      ORDER_NOT_FOUND: 404,
      ORDER_ITEM_ID_IN_USE: 409,
      ITEM_UNAVAILABLE: 409,
      ITEM_OUT_OF_HOURS: 409,
      ITEM_SOLD_OUT: 409,
      OPTION_CHOICE_INVALID: 422,
      ZONE_ITEM_NOT_CONFIGURED: 422,
      STOCK_INSUFFICIENT: 409,
      LINE_NOT_WEIGHED: 409,
      LINE_WEIGHT_PENDING: 409,
      LINE_ALREADY_SETTLED: 409,
      COMP_NOT_ALLOWED: 409,
      COMP_PENDING: 409,
      ORDER_BILLED: 409,
    };
    expect(Object.keys(expected)).toHaveLength(14);
    for (const [code, status] of Object.entries(expected)) {
      expect(ErrorCatalogue).toHaveProperty(code);
      expect(ErrorCatalogue[code as keyof typeof ErrorCatalogue].status).toBe(status);
    }
  });

  it('[02b §9] reused codes unchanged', () => {
    const reused: Record<string, number> = {
      BUSINESS_DAY_NOT_OPEN: 409,
      ORDER_NOT_IN_ENGINE: 409,
      RETURN_ALREADY_OPEN: 409,
      STATION_PAUSED: 409,
      ITEM_WRONG_STAGE: 409,
      MENU_ITEM_NOT_FOUND: 404,
      DEAL_NOT_FOUND: 404,
      ZONE_NOT_FOUND: 404,
      SESSION_EXPIRED: 401,
      PERMISSION_DENIED: 403,
      VALIDATION_FAILED: 400,
    };
    for (const [code, status] of Object.entries(reused)) {
      expect(ErrorCatalogue).toHaveProperty(code);
      expect(ErrorCatalogue[code as keyof typeof ErrorCatalogue].status).toBe(status);
    }
  });

  it('[03b §9] 03b codes have their statuses', () => {
    expect(statusOf('ITEM_UNDO_WINDOW_CLOSED')).toBe(409);
    expect(statusOf('PASS_UNDO_WINDOW_CLOSED')).toBe(409);
    expect(statusOf('ITEM_DONE_CONFIRM_REQUIRED')).toBe(422);
    expect(statusOf('PASS_RECEIVER_INVALID')).toBe(422);
  });

  it('[03c §9] 03c codes have their statuses', () => {
    expect(statusOf('PRINTER_NOT_FOUND')).toBe(404);
    expect(statusOf('PRINT_JOB_NOT_FOUND')).toBe(404);
    expect(statusOf('PRINT_JOB_NOT_PENDING')).toBe(409);
  });

  it('[03c v1.0.6 §9, Q-14] ALERT_ALREADY_CLOSED is 409', () => {
    expect(statusOf('ALERT_ALREADY_CLOSED')).toBe(409);
  });

  it('[04 §9] VOID_NOT_ALLOWED is 409', () => {
    expect(statusOf('VOID_NOT_ALLOWED')).toBe(409);
  });

  it('[04 §9] DAY_CLOSE_BLOCKED is 409', () => {
    expect(statusOf('DAY_CLOSE_BLOCKED')).toBe(409);
  });

  it('[04 §9] VOID_PENDING (exists, D11) stays 409', () => {
    expect(statusOf('VOID_PENDING')).toBe(409);
  });
});

describe('[05 §9] billing codes', () => {
  const expected: Record<string, number> = {
    BILL_NOT_FOUND: 404,
    SHIFT_NOT_FOUND: 404,
    INVOICE_NOT_FOUND: 404,
    PAYMENT_NOT_FOUND: 404,
    PAYMENT_MODE_NOT_FOUND: 404,
    PETTY_CASH_NOT_FOUND: 404,
    Z_REPORT_NOT_FOUND: 404,
    BILL_NOT_OPEN: 409,
    BILL_CLOSE_BLOCKED: 409,
    DISCOUNT_PENDING: 409,
    BUYER_ID_REQUIRED: 409,
    BILL_TOTAL_CHANGED: 409,
    BILL_BALANCE_DUE: 409,
    BILL_PARTLY_PAID: 409,
    LINE_IN_CLOSED_SPLIT: 409,
    BILL_HAS_PAYMENTS: 409,
    BILL_REOPEN_PENDING: 409,
    BILL_REOPEN_NOT_SUPPORTED: 409,
    LINE_NOT_COMPED: 409,
    SHIFT_NOT_OPEN: 409,
    SHIFT_ALREADY_OPEN: 409,
    DRAWER_IN_USE: 409,
    PETTY_ADVANCE_SETTLED: 409,
    BILL_SPLIT_INVALID: 422,
    DISCOUNT_TOO_LARGE: 422,
    PAYMENT_MODE_NOT_FISCAL: 422,
    PAYMENT_EXCEEDS_BALANCE: 422,
    PAYMENT_REFERENCE_REQUIRED: 422,
    PAYMENT_CASH_STEP: 422,
    DRAWER_DEVICE_INVALID: 422,
    PETTY_SETTLE_MISMATCH: 422,
  };

  it('[05 §9] the 31 new codes have their statuses', () => {
    expect(Object.keys(expected)).toHaveLength(31);
    for (const [code, status] of Object.entries(expected)) {
      expect(ErrorCatalogue).toHaveProperty(code);
      expect(ErrorCatalogue[code as keyof typeof ErrorCatalogue].status).toBe(status);
    }
  });

  it('[05 v1.0.40 §9, DG-1, DG-3, DG-4] the advance codes: PETTY_ADVANCE_SELF 422, PETTY_ADVANCE_CAP 422, PETTY_SETTLE_PENDING 409', () => {
    expect(statusOf('PETTY_ADVANCE_SELF')).toBe(422);
    expect(statusOf('PETTY_ADVANCE_CAP')).toBe(422);
    expect(statusOf('PETTY_SETTLE_PENDING')).toBe(409);
  });

  it('[05 v1.0.12 §9, R-58] SERVICE_CHARGE_NOT_APPLIED is 409 (the remove_service_charge apply re-check)', () => {
    expect(ErrorCatalogue).toHaveProperty('SERVICE_CHARGE_NOT_APPLIED');
    expect(ErrorCatalogue.SERVICE_CHARGE_NOT_APPLIED.status).toBe(409);
  });


  it('[05 v1.0.40 §9, DG-5, DG-8, DG-11] REMOVE_PAYMENT_PENDING 409, TENDER_CONFIRM_REQUIRED 422, DISCOUNT_APPROVED 409', () => {
    expect(statusOf('REMOVE_PAYMENT_PENDING')).toBe(409);
    expect(statusOf('TENDER_CONFIRM_REQUIRED')).toBe(422);
    expect(statusOf('DISCOUNT_APPROVED')).toBe(409);
  });

  it('[05 v1.0.41 §9, DB-23] the desk-build codes', () => {
    expect(statusOf('PAYMENT_MODE_TAX_NOT_SET')).toBe(409);
    expect(statusOf('PAYMENT_REFERENCE_INVALID')).toBe(422);
    expect(statusOf('PAYMENT_NOT_VERIFIABLE')).toBe(409);
    expect(statusOf('RETURN_PENDING')).toBe(409);
    expect(statusOf('RETURN_UNITS_EXCEEDED')).toBe(422);
    expect(statusOf('INVOICE_NOT_RETURNABLE')).toBe(409);
    expect(statusOf('RETURN_REFUNDED')).toBe(409);
    expect(statusOf('RETURN_NOT_FOUND')).toBe(404);
    expect(statusOf('BILL_CODE_NOT_FOUND')).toBe(404);
  });

  it('[05 v1.0.47 R-Q3, QA-8, F26] PAYMENT_REFERENCE_DUPLICATE is 409', () => {
    expect(statusOf('PAYMENT_REFERENCE_DUPLICATE')).toBe(409);
  });

  it('[05 v1.0.48 R2-Q1, QB-1, R2-1; 05 v1.0.50 S1] CARD_ON_MACHINE stays 409 in the list (retired: foundation §6.2 keeps it, never returned)', () => {
    expect(statusOf('CARD_ON_MACHINE')).toBe(409);
  });

  it('[05 v1.0.50 S2] BILL_HELD_ELSEWHERE is 409', () => {
    expect(statusOf('BILL_HELD_ELSEWHERE')).toBe(409);
  });

  it('[05 v1.0.52 QA4-2 R4-2] DROP_OVER_DRAWER is 409', () => {
    expect(statusOf('DROP_OVER_DRAWER')).toBe(409);
  });

  it('[05a §9] DEVICE_ACCESS_DENIED is 403 and DEVICE_ACCESS_SELF is 422; DEVICE_NOT_OWNED stays', () => {
    expect(statusOf('DEVICE_ACCESS_DENIED')).toBe(403);
    expect(statusOf('DEVICE_ACCESS_SELF')).toBe(422);
    expect(statusOf('DEVICE_NOT_OWNED')).toBe(403);
  });
});

describe('[13 v1.0 §9] customer codes', () => {
  it('[13 v1.0 §9, Foundation v1.22 §6.2] each customer code has its status', () => {
    const expected: Record<string, number> = {
      CUSTOMER_NOT_FOUND: 404,
      CUSTOMER_ALREADY_EXISTS: 409,
      CUSTOMER_PHONE_TAKEN: 409,
      CUSTOMER_PHONE_LIMIT: 409,
      CUSTOMER_PHONE_NOT_FOUND: 404,
      CUSTOMER_LAST_PHONE: 409,
      CUSTOMER_ADDRESS_NOT_FOUND: 404,
      CUSTOMER_ADDRESS_EXISTS: 409,
      CUSTOMER_ADDRESS_LIMIT: 409,
      CUSTOMER_ORDER_MISMATCH: 422,
      CUSTOMER_BLACKLIST_ENTRY_EXISTS: 409,
      CUSTOMER_ARCHIVED: 409,
      CUSTOMER_TAG_INVALID: 422,
      CUSTOMER_TAG_LIMIT: 409,
    };
    for (const [code, status] of Object.entries(expected)) {
      expect(ErrorCatalogue, code).toHaveProperty(code, { status });
    }
  });
});

describe('[12 v1.3 §9] delivery codes', () => {
  it('[12 v1.3 §9, Foundation v1.22 §6.2] each delivery code has its status', () => {
    const expected: Record<string, number> = {
      DELIVERY_DISABLED: 409,
      DELIVERY_AREA_INVALID: 422,
      DELIVERY_PREPAID_ONLY: 409,
      DELIVERY_PREPAID_UNAVAILABLE: 409,
      DELIVERY_CHARGE_TAX_CLASS_REQUIRED: 422,
      DELIVERY_NOT_DISPATCHABLE: 409,
      RIDER_INVALID: 422,
      DELIVERY_NOT_OUT: 409,
      DELIVERY_STATE_CHANGED: 409,
      DELIVERY_NOT_EDITABLE: 409,
      ORDER_NOT_DELIVERY: 422,
      DELIVERY_CHARGE_LOCKED: 409,
      DELIVERY_BILL_FROZEN: 409,
      DELIVERY_PERMIT_PENDING: 409,
      DELIVERY_PERMIT_INVALID: 409,
      DELIVERY_NOT_SETTLEABLE: 409,
      TRIP_FLOAT_NOT_OPEN: 409,
      FLOAT_NEEDS_DRAWER_SHIFT: 409,
      DELIVERY_SETTLE_PENDING: 409,
      RIDER_SHORT_APPROVAL_STALE: 409,
      RIDER_RECEIVABLE_EXCEEDED: 409,
      RIDER_RECEIVABLE_CLOSED: 409,
      TRIP_ALREADY_EXISTS: 409,
      SETTLEMENT_ALREADY_EXISTS: 409,
      PAYMENT_MODE_INVALID: 422, // 12 v1.4 S-4 (task 10)
    };
    for (const [code, status] of Object.entries(expected)) {
      expect(ErrorCatalogue, code).toHaveProperty(code, { status });
    }
  });
});

describe('[12r v0.10 §9] rider app codes', () => {
  it('[12r §9] a door payment picture: no such payment 404, not a JPEG 422', () => {
    expect([statusOf('DOOR_PAYMENT_NOT_FOUND'), statusOf('DOOR_PHOTO_INVALID')]).toEqual([404, 422]);
  });
  it('[12r §6.8, 13 v1.3 L-5] an archive refused: an open delivery or a door payment, an open blacklist entry → 409', () => {
    expect([statusOf('CUSTOMER_HAS_OPEN_DELIVERY'), statusOf('CUSTOMER_BLACKLISTED')]).toEqual([409, 409]);
    expect(statusOf('RIDER_APP_REQUIRED')).toBe(422); // 05a v1.0.21 §6.3
    expect(statusOf('RIDER_APP_OFF')).toBe(409); // 12r v0.12 SW-2
  });
});

it('[21 §4] the four codes of a changed order have their statuses', () => {
  const expected = { ORDER_CHANGED: 409, ORDER_MOVED: 409, ORDER_CHANGE_BLOCKED: 409, ORDER_CHANGE_INVALID: 422 };
  for (const [code, status] of Object.entries(expected)) expect(ErrorCatalogue[code as keyof typeof ErrorCatalogue].status).toBe(status);
});
