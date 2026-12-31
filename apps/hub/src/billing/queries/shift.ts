// 05 §6.16 `GET /queries/shift?shift_id?` (task 15), B23 blind rule, §3.11, Q10 (takings by taker).
// Permission (C8): the `manage-own-shift` grant before any read (403); another person's shift additionally needs
// `close-shift-for-others` (403 `{ permission: 'close-shift-for-others' }`), checked once the shift is read.
// Blind rule: until the shift's `ShiftCounted` (`counted_at`) the view carries no `expected_minor`, no
// `variance_minor` and no cash sum — a cash-class takings row has `in_minor` / `out_minor` / `change_minor` and its
// takers' `in_minor` as null, and shows only `payments_count` (R-51, 05 v1.0.10: live payments, per row and per
// taker, read from `bill_payments` inside the takings statement); digital takings are shown (checked against the terminal, story 7 AC5); a handover row
// shows the expected of its own count only. After the count, expected = the count's (counted − variance).
// A removed payment leaves an all-zero takings row (task 8's fold): skipped.
// ⚠️ 05 v1.0.41 DB-20 (+ DB-9): `drawer_held_by` (this device's drawer held by another person's open shift — DG-6's
// refusal shown before the cashier tries), `limits` (the one branch setting each), `drop_prompt` (a drawer shift whose
// expected cash is above `drawer_drop_limit_minor`; a flag, never the amount — B23). +0 statements: the drawer holder
// and expected cash are columns of the shift statement; expected cash is read for the flag only, never returned.
// Statements: 5, fixed whatever the number of payments, petty rows or handovers — the shift (1), its takings (1), its
// petty rows with `bill_texts.paid_to` (1), its handovers (1), ⚠️ 05 v1.0.41 DB-4 / DB-20 its unverified count (1). Names from the directory and the settings (in memory).
import { undoFor } from '../../suppliers/undo-rules.js';
import { DomainError, type ShiftRiderMoney } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { advanceCapOf, drawerDropLimitOf } from '../commands/petty-cash.js';
import { hubBilling } from '../defaults.js';
import { afterCloseOfShift, notReceivedOfShift, unverifiedOfShift } from './desk-money.js';

export const ShiftQuery = z.object({ shift_id: z.string().min(1).optional() }).strict();

type PaymentClass = 'cash' | 'digital';

export interface ShiftTaking {
  mode_id: string;
  mode_name: string;
  /** ⚠️ 05 v1.0.50 QD-4 (R3-9, F10; additive): the mode's kind — "Card" sums the card methods only, wallets (static_qr)
   *  are their own line; null = the mode is no longer in the settings */
  mode_kind: string | null;
  payment_class: PaymentClass;
  /** null on a cash row before the count (B23) */
  in_minor: number | null;
  out_minor: number | null;
  change_minor: number | null;
  /** R-51 (05 v1.0.10): live payments (in and out) of this shift × mode; shown on every row, before the count too */
  payments_count: number;
  /** ⚠️ 12 v1.6 R3-25 minor note: of those, the live payments out (refunds); optional — sent only when > 0 and the
   * row's amounts are shown (a digital row, or a cash row after the count: B23 / R-51 unchanged) */
  out_count?: number;
  by: Array<{ taken_by_name: string | null; in_minor: number | null; payments_count: number }>;
}

export interface ShiftPetty {
  entry_id: string;
  kind: 'advance' | 'out' | 'in';
  amount_minor: number;
  category_name: string | null;
  /** from the hub-only bill_texts, never from an event (H3-5) */
  paid_to: string | null;
  advance_staff_name: string | null;
  settled: boolean;
  /** ⚠️ 14 v0.3 (row M-1): a supplier's payment ('out') or money back ('in'); `undone`: it was taken back; `can_undo` P-30 */
  supplier?: { name: string; undone: boolean; undoes_entry_id: string | null; can_undo: boolean };
}

/** ⚠️ 05 v1.0.41 DB-9: the shift's drops to the safe — their own "Cash to safe" line, never a petty (expense) row. */
export interface ShiftCashToSafe {
  count: number;
  amount_minor: number;
  entries: Array<{ entry_id: string; amount_minor: number; bag_no: string | null; at: number }>;
}

export interface ShiftHandover {
  at: number;
  counted_minor: number;
  expected_minor: number;
  variance_minor: number;
  by_staff_name: string | null;
}

/** ⚠️ 05 v1.0.41 DB-20: the desk-guard limits, from the branch settings (screens never use a constant). */
export interface ShiftLimits {
  petty_cash_limit_minor: number;
  advance_daily_cap_minor: number;
  drawer_drop_limit_minor: number;
  /** ⚠️ 05 v1.0.52 QA4-21 (R4-21, QD-2): the shift's cash out recorded WITHOUT a manager so far (out + advance), the
   *  hub's own sum for the petty limit — the sheet says "recorded at once" only when it will be */
  petty_used_minor: number;
}

export interface ShiftView {
  shift_id: string;
  staff_name: string | null;
  state: 'open' | 'closed';
  is_drawer: boolean;
  /** ⚠️ 05 v1.0.47 QA-9 (F9): the drawer device's own name (`devices.device_name`); null when not a drawer shift */
  drawer_name: string | null;
  opened_at: number;
  float_minor: number;
  takings: ShiftTaking[];
  petty: ShiftPetty[];
  /** ⚠️ 05 v1.0.41 DB-9 */
  cash_to_safe: ShiftCashToSafe;
  open_advances_minor: number;
  handovers: ShiftHandover[];
  counted_minor: number | null;
  expected_minor: number | null;
  variance_minor: number | null;
  /** ⚠️ 05 v1.0.41 DB-4 / DB-20: this shift's live unverified + flagged static QR payments (shown, not a blocker) */
  unverified: { count: number; amount_minor: number };
  // ⚠️ 05 v1.0.41 DB-20 (lane C reads, grouped)
  /** this device's drawer is held by another person's open shift (DG-6), else null */
  drawer_held_by: { staff_name: string | null } | null;
  limits: ShiftLimits;
  /** DB-9: a drawer shift whose expected cash is above the drawer limit — "Cash drop karein"; no amount */
  drop_prompt: boolean;
  /** ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 BL-4, H4-m8): this shift's rider money once counted (B23: hidden before the count);
   *  absent without a delivery block in the snapshot, before the count, or when all three are 0 */
  rider?: ShiftRiderMoney; // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): + the gross fields
  /** ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2): the delivery charges of the sale invoices paid into this shift
   *  (after discount), for the shift paper's own line; absent before the count (B23) or when none */
  delivery_charge_minor?: number;
  /** ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns refunded out of this shift (their refund payments, not
   *  removed) — count, Σ the refunds, the approving managers (names from the directory); absent before the count (B23) or
   *  when none */
  returns?: { count: number; amount_minor: number; approvers: Array<{ staff_id: string; name: string | null }> };
  /** ⚠️ 05 v1.0.52 QA4-23 (R4-23): who can take this drawer over — people with a PIN, `take-payment`,
   *  `manage-own-shift` and `open-cash-drawer` allowed (a drawer person: an order taker, who takes payment at their own
   *  tables only, never opens a drawer), not this shift's person; from the directory, 0 statements */
  handover_to: Array<{ staff_id: string; display_name: string }>;
  /**
   * ⚠️ 05 v1.0.48 QB-6 (R2-6, R2-14): "Bills · my shift" — the distinct CLOSED bills with a live `in` payment taken in
   * this shift (⚠️ 05 v1.0.50 S5: a Not received bill stays closed and stays in it)
   */
  bills_count: number;
  /**
   * ⚠️ 05 v1.0.81 QA21-35: "Bills · my shift" (the rail's takings) — the BILLS of `bills_count`'s rows, one per bill: a
   * bill split in 2 is 1 bill, as the day report counts it (`bills_count` stays the Paid tab's rows, one per receipt).
   */
  paid_bills_count: number;
  /**
   * ⚠️ 05 v1.0.50 S5: this shift's wallet money marked "Not received" — a shortage on this shift ("Wallet not received
   * Rs 1,680"); its count's expected and difference include it. Shown before the count too (wallet money, not cash).
   */
  not_received_minor: number;
  /** ⚠️ 05 v1.0.57 P8 (R6-10) */
  after_close: ShiftAfterClose[];
}

interface ShiftRow {
  shift_id: string;
  staff_id: string;
  drawer_device_id: string | null;
  opened_at: number;
  float_minor: number;
  state: 'open' | 'closed';
  counted_minor: number | null;
  counted_at: number | null;
  variance_minor: number | null;
  /** DB-9: read for `drop_prompt` only, never returned (B23) */
  expected_cash_minor: number;
  /** DB-20: the staff of this device's open drawer shift, if any */
  device_drawer_staff_id: string | null;
  /** ⚠️ 05 v1.0.47 QA-9: the drawer device's name */
  drawer_name: string | null;
  /** ⚠️ 05 v1.0.48 QB-6 */
  bills_count: number;
  /** ⚠️ 05 v1.0.81 QA21-35 */
  paid_bills_count: number;
  /** ⚠️ 05 v1.0.50 S5 */
  not_received_minor: number;
  /** ⚠️ 05 v1.0.57 P8 */
  after_close: string | null;
  /** ⚠️ 05 DZ-7 */
  delivery_charge_minor: number;
  /** ⚠️ 05 v1.0.103 D-19: { count, amount_minor, approvers: [ids] } (count 0 = none) */
  returns: string | null;
  /** ⚠️ 05 v1.0.48 QB-11 (R2-18): the reading device's drawer (any row, the 404 included) */
  device_drawer_shift_id: string | null;
  device_name: string | null;
  last_counted_minor: number | null;
}

/**
 * ⚠️ 05 v1.0.84 QA22-12: sale invoice `alias` is a Rs 0 close with no payment in, closed by the shift row `shifts`'s staff
 * while that shift was open — the shift the bill counts for (it has no payment to name one). A correlated condition.
 */
export const ZERO_CLOSE_OF_SHIFT = (alias: string, shift = 'shifts'): string =>
  `(${alias}.total_minor = 0 AND ${alias}.closed_by = ${shift}.staff_id AND ${alias}.issued_at >= ${shift}.opened_at
    AND (${shift}.closed_at IS NULL OR ${alias}.issued_at <= ${shift}.closed_at)
    AND NOT EXISTS (SELECT 1 FROM bill_payments zp WHERE zp.invoice_id = ${alias}.invoice_id AND zp.direction = 'in' AND zp.removed_at IS NULL))`;

// `expected_cash_minor` is never returned: the view's expected after the count is the count's own (⚠️ DB-9: it is read
// for the drop_prompt flag only).
// ⚠️ 05 v1.0.48 QB-11 (R2-18): one row always (a LEFT JOIN on the shift), with the reading device's facts — its drawer's
// open shift and holder, its own name, the last counted amount of its last closed drawer shift — so the 404 names a
// held drawer before the open-shift panel. Still 1 statement.
const SHIFT = `SELECT shifts.shift_id, shifts.staff_id, shifts.drawer_device_id, shifts.opened_at, shifts.float_minor, shifts.state,
    shifts.counted_minor, shifts.counted_at, shifts.variance_minor, shifts.expected_cash_minor,
    (SELECT d.staff_id FROM shifts d WHERE d.drawer_device_id = @device_id AND d.state = 'open') AS device_drawer_staff_id,
    (SELECT d.shift_id FROM shifts d WHERE d.drawer_device_id = @device_id AND d.state = 'open') AS device_drawer_shift_id,
    (SELECT v.device_name FROM devices v WHERE v.device_id = @device_id) AS device_name,
    (SELECT d.counted_minor FROM shifts d WHERE d.drawer_device_id = @device_id AND d.state = 'closed' AND d.counted_minor IS NOT NULL
      ORDER BY d.closed_at DESC, d.shift_id DESC LIMIT 1) AS last_counted_minor,
    (SELECT v.device_name FROM devices v WHERE v.device_id = shifts.drawer_device_id) AS drawer_name,
    -- ⚠️ 05 v1.0.59 QA7-18 (R7-18): the ROWS "Paid · my shift" shows (bills-today state=paid shift=mine): each bill with a
    -- live payment in into this shift, not absorbed, closed or with a live sale invoice — one row per live sale invoice
    -- paid into this shift (P2: one row per invoice), else one row. The tab's count = its rows, desk and phone alike.
    -- ⚠️ 05 v1.0.84 QA22-12: a Rs 0 sale invoice with no payment in, closed by this shift's staff while it was open,
    -- counts for this shift too (QA22 T1 QAS000010: never in "Bills · my shift" before)
    (SELECT COALESCE(SUM(MAX(pb.n, 1)), 0) FROM (
       SELECT (SELECT COUNT(*) FROM invoices i WHERE i.bill_id = b.bill_id AND i.series = 'sale' AND i.credited_by IS NULL
                 AND (EXISTS (SELECT 1 FROM bill_payments ip WHERE ip.invoice_id = i.invoice_id AND ip.direction = 'in' AND ip.shift_id = shifts.shift_id)
                      OR ${ZERO_CLOSE_OF_SHIFT('i')})) AS n
         FROM bills b
        WHERE b.absorbed_into IS NULL
          AND (EXISTS (SELECT 1 FROM bill_payments bp WHERE bp.bill_id = b.bill_id AND bp.shift_id = shifts.shift_id AND bp.direction = 'in' AND bp.removed_at IS NULL)
               OR EXISTS (SELECT 1 FROM invoices z WHERE z.bill_id = b.bill_id AND z.series = 'sale' AND z.credited_by IS NULL AND ${ZERO_CLOSE_OF_SHIFT('z')}))
          AND (b.state = 'closed' OR EXISTS (SELECT 1 FROM invoices i2 WHERE i2.bill_id = b.bill_id AND i2.series = 'sale' AND i2.credited_by IS NULL))) pb) AS bills_count,
    -- ⚠️ 05 v1.0.81 QA21-35: "Bills · my shift" — the same bills, one each (a bill split in 2 is 1 bill, as the day report)
    (SELECT COUNT(*) FROM bills b
      WHERE b.absorbed_into IS NULL
        AND (EXISTS (SELECT 1 FROM bill_payments bp WHERE bp.bill_id = b.bill_id AND bp.shift_id = shifts.shift_id AND bp.direction = 'in' AND bp.removed_at IS NULL)
             OR EXISTS (SELECT 1 FROM invoices z WHERE z.bill_id = b.bill_id AND z.series = 'sale' AND z.credited_by IS NULL AND ${ZERO_CLOSE_OF_SHIFT('z')}))
        AND (b.state = 'closed' OR EXISTS (SELECT 1 FROM invoices i2 WHERE i2.bill_id = b.bill_id AND i2.series = 'sale' AND i2.credited_by IS NULL))) AS paid_bills_count,
    ${notReceivedOfShift('shifts.shift_id')} AS not_received_minor,
    ${afterCloseOfShift('shifts.shift_id')} AS after_close,
    -- ⚠️ 05 DZ-7 (owner D-4 2026-12-21 "also on the shift paper", 12 v1.6 R-2): the delivery-charge lines (after discount)
    -- of the live sale invoices paid into this shift (a live payment in), from the invoices' own lines; still 1 statement
    (SELECT COALESCE(SUM(json_extract(l.value, '$.base_minor') - json_extract(l.value, '$.discount_minor')), 0)
       FROM invoices di, json_each(di.doc_json, '$.lines') l
      WHERE @charge_item_id IS NOT NULL AND di.series = 'sale' AND di.credited_by IS NULL
        AND di.invoice_id IN (SELECT dp.invoice_id FROM bill_payments dp WHERE dp.shift_id = shifts.shift_id AND dp.direction = 'in' AND dp.removed_at IS NULL)
        AND json_extract(l.value, '$.item_id') = @charge_item_id) AS delivery_charge_minor,
    -- ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns refunded out of this shift (a refund payment out with its
    -- return_id, not removed), their sum and their approvers; still 1 statement
    (SELECT json_object('count', COUNT(DISTINCT rp.return_id), 'amount_minor', COALESCE(SUM(rp.amount_minor), 0),
            'approvers', json((SELECT json_group_array(DISTINCT ra.approver_staff_id) FROM bill_returns ra WHERE ra.return_id IN (
              SELECT rq.return_id FROM bill_payments rq WHERE rq.shift_id = shifts.shift_id AND rq.direction = 'out' AND rq.return_id IS NOT NULL AND rq.removed_at IS NULL))))
       FROM bill_payments rp WHERE rp.shift_id = shifts.shift_id AND rp.direction = 'out' AND rp.return_id IS NOT NULL AND rp.removed_at IS NULL) AS returns
  FROM (SELECT 1) one LEFT JOIN shifts
    ON (@shift_id IS NOT NULL AND shifts.shift_id = @shift_id) OR (@shift_id IS NULL AND shifts.staff_id = @staff_id AND shifts.state = 'open')`;

interface TakingRow {
  mode_id: string;
  taken_by_staff_id: string;
  in_minor: number;
  out_minor: number;
  change_minor: number;
  /** 1 when any payment of this shift × mode (removed ones included) was taken as cash (PaymentAdded.payment_class) */
  has_cash: number;
  /** 1 when any payment of this shift × mode was taken as digital; with has_cash 0 the row is digital */
  has_digital: number;
  /** R-51: live payments (removed_at NULL) of this shift × mode × taker */
  payments_count: number;
  /** ⚠️ 12 v1.6 R3-25 minor note: of those, direction 'out' (same statement, +0) */
  out_count: number;
}

const TAKINGS = `SELECT t.mode_id, t.taken_by_staff_id, t.in_minor, t.out_minor, t.change_minor,
    EXISTS (SELECT 1 FROM bill_payments bp WHERE bp.shift_id = t.shift_id AND bp.mode_id = t.mode_id AND bp.payment_class = 'cash') AS has_cash,
    EXISTS (SELECT 1 FROM bill_payments bp WHERE bp.shift_id = t.shift_id AND bp.mode_id = t.mode_id AND bp.payment_class = 'digital') AS has_digital,
    (SELECT COUNT(*) FROM bill_payments bp WHERE bp.shift_id = t.shift_id AND bp.mode_id = t.mode_id
       AND bp.taken_by_staff_id = t.taken_by_staff_id AND bp.removed_at IS NULL) AS payments_count,
    (SELECT COUNT(*) FROM bill_payments bp WHERE bp.shift_id = t.shift_id AND bp.mode_id = t.mode_id
       AND bp.taken_by_staff_id = t.taken_by_staff_id AND bp.removed_at IS NULL AND bp.direction = 'out') AS out_count
  FROM shift_takings t
  WHERE t.shift_id = ? AND NOT (t.in_minor = 0 AND t.out_minor = 0 AND t.change_minor = 0)
  ORDER BY t.mode_id, t.taken_by_staff_id`;

interface PettyRow {
  entry_id: string;
  kind: 'advance' | 'out' | 'in' | 'drop';
  bag_no: string | null;
  at: number;
  amount_minor: number;
  category_id: string | null;
  advance_staff_id: string | null;
  settled_at: number | null;
  paid_to: string | null;
  /** ⚠️ 14 v0.3 (row M-1): a supplier's payment or money back, and the entry it takes back */
  supplier_id: string | null;
  supplier_name: string | null;
  reverses_entry_id: string | null;
  /** ⚠️ 05 v1.0.52 QA4-21: recorded through a manager request (1) or at once (0) */
  asked: number;
}

const PETTY = `SELECT p.entry_id, p.kind, p.amount_minor, p.category_id, p.advance_staff_id, p.settled_at, p.bag_no, p.at, bt.text AS paid_to,
    EXISTS (SELECT 1 FROM alerts a WHERE a.kind = 'petty_cash' AND json_extract(a.values_json, '$.entry_id') = p.entry_id) AS asked, p.supplier_id, p.reverses_entry_id,
    (SELECT s.name FROM suppliers_added s WHERE s.supplier_id = p.supplier_id) AS supplier_name
  FROM petty_cash p LEFT JOIN bill_texts bt ON bt.subject_id = p.entry_id AND bt.field = 'paid_to'
  WHERE p.shift_id = ? ORDER BY p.at, p.entry_id`;

const HANDOVERS = `SELECT at, counted_minor, expected_minor, variance_minor, by_staff_id FROM shift_handovers WHERE shift_id = ? ORDER BY at`;

export interface ShiftViewCtx {
  db: QueryCtx['db'];
  directory: StaffDirectory;
  config: BranchConfig | null;
  staffId: string | null;
  /** DB-20: the reading device (its drawer holder) */
  deviceId?: string | null | undefined;
}

/** §6.16: the shift view (`shift_id` absent → the caller's open shift). 4 statements. */
export function shiftView(c: ShiftViewCtx, shift_id: string | null): ShiftView {
  const { db, directory, staffId } = c;
  // C8: the grant before any read (manage-own-shift is allowed-only, 01b §3.3)
  const own = staffId === null ? ({ grant: 'not_granted' } as const) : directory.resolve(staffId, 'manage-own-shift');
  if (staffId === null || own.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'manage-own-shift', grant: own.grant });

  const read = db.prepare(SHIFT).get({ shift_id, staff_id: staffId, device_id: c.deviceId ?? null, charge_item_id: c.config?.delivery?.charge_item?.item_id ?? null }) as (Omit<ShiftRow, 'shift_id'> & { shift_id: string | null }) | undefined; // 1
  if (read === undefined || read.shift_id === null) {
    // ⚠️ 05 v1.0.48 QB-11 (R2-18): the refusal names this device's drawer — who holds it (another person's open drawer
    // shift), the device's own name and the drawer's last counted amount — so the desk refuses before the open panel
    const holder = read?.device_drawer_staff_id ?? null;
    throw new DomainError('SHIFT_NOT_FOUND', {
      shift_id,
      drawer_held_by: holder === null || holder === staffId ? null : { staff_name: directory.get(holder)?.display_name ?? null, shift_id: read?.device_drawer_shift_id ?? null },
      device_name: read?.device_name ?? null,
      last_counted_minor: read?.last_counted_minor ?? null,
    });
  }
  const shift = read as ShiftRow;
  if (shift.staff_id !== staffId && directory.resolve(staffId, 'close-shift-for-others').grant !== 'allowed') {
    throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });
  }

  const takingRows = db.prepare(TAKINGS).all(shift.shift_id) as TakingRow[]; // 2
  const pettyRows = db.prepare(PETTY).all(shift.shift_id) as PettyRow[]; // 3
  const handoverRows = db.prepare(HANDOVERS).all(shift.shift_id) as Array<{ at: number; counted_minor: number; expected_minor: number; variance_minor: number; by_staff_id: string }>; // 4
  const unverified = unverifiedOfShift(db, shift.shift_id); // 5 (⚠️ 05 v1.0.41 DB-4, DB-20)

  const counted = shift.counted_at !== null;
  const settings = c.config === null ? null : hubBilling(c.config).settings;
  const modes = new Map((settings?.payment_modes ?? []).map((m) => [m.mode_id, m]));
  const categories = new Map((settings?.petty_categories ?? []).map((p) => [p.category_id, p.name]));
  const nameOf = (id: string | null): string | null => (id === null ? null : (directory.get(id)?.display_name ?? null));

  const byMode = new Map<string, ShiftTaking>();
  const sums = new Map<string, { in: number; out: number; change: number }>();
  for (const row of takingRows) {
    const mode = modes.get(row.mode_id);
    // B23: a mode with ANY cash payment on this shift is a cash row (a class changed mid-shift never shows a cash
    // sum). With no payment row found the settings' class is used, and with no settings either the 'cash' fallback
    // hides the amounts on purpose: an unknown class is treated as cash, never shown before the count.
    const payment_class: PaymentClass = row.has_cash === 1 ? 'cash' : row.has_digital === 1 ? 'digital' : (mode?.payment_class ?? 'cash');
    const hidden = payment_class === 'cash' && !counted;
    let taking = byMode.get(row.mode_id);
    if (taking === undefined) {
      taking = { mode_id: row.mode_id, mode_name: mode?.name ?? row.mode_id, mode_kind: mode?.kind ?? null, payment_class, in_minor: null, out_minor: null, change_minor: null, payments_count: 0, by: [] };
      byMode.set(row.mode_id, taking);
      sums.set(row.mode_id, { in: 0, out: 0, change: 0 });
    }
    const s = sums.get(row.mode_id)!;
    s.in += row.in_minor;
    s.out += row.out_minor;
    s.change += row.change_minor;
    taking.payments_count += row.payments_count;
    if (!hidden) {
      taking.in_minor = s.in;
      taking.out_minor = s.out;
      taking.change_minor = s.change;
      const outs = (taking.out_count ?? 0) + row.out_count;
      if (outs > 0) taking.out_count = outs;
    }
    taking.by.push({ taken_by_name: nameOf(row.taken_by_staff_id), in_minor: hidden ? null : row.in_minor, payments_count: row.payments_count });
  }
  const sortOf = (mode_id: string) => modes.get(mode_id)?.sort_order ?? Number.MAX_SAFE_INTEGER;
  const takings = [...byMode.values()].sort((a, b) => sortOf(a.mode_id) - sortOf(b.mode_id) || (a.mode_id < b.mode_id ? -1 : a.mode_id > b.mode_id ? 1 : 0));

  let open_advances_minor = 0;
  // ⚠️ 05 v1.0.41 DB-9: drops are not an expense — their own line (same statement 3)
  const cash_to_safe: ShiftCashToSafe = { count: 0, amount_minor: 0, entries: [] };
  for (const p of pettyRows) {
    if (p.kind !== 'drop') continue;
    cash_to_safe.count += 1;
    cash_to_safe.amount_minor += p.amount_minor;
    cash_to_safe.entries.push({ entry_id: p.entry_id, amount_minor: p.amount_minor, bag_no: p.bag_no, at: p.at });
  }
  const takenBack = new Set(pettyRows.map((p) => p.reverses_entry_id));
  const petty = pettyRows.flatMap((p): ShiftPetty[] => {
    if (p.kind === 'drop') return [];
    if (p.kind === 'advance' && p.settled_at === null) open_advances_minor += p.amount_minor;
    return [{
      entry_id: p.entry_id,
      kind: p.kind,
      amount_minor: p.amount_minor,
      category_name: p.category_id === null ? null : (categories.get(p.category_id) ?? null),
      paid_to: p.paid_to,
      advance_staff_name: nameOf(p.advance_staff_id),
      settled: p.settled_at !== null,
      ...(p.supplier_id === null
        ? {}
        : {
            supplier: {
              name: c.config?.suppliers?.find((s) => s.supplier_id === p.supplier_id)?.name ?? p.supplier_name ?? '',
              undone: takenBack.has(p.entry_id),
              undoes_entry_id: p.reverses_entry_id,
              can_undo:
                p.reverses_entry_id === null &&
                !takenBack.has(p.entry_id) &&
                undoFor(directory, staffId, { source: 'counter', approved: p.asked === 1, shift_id: shift.shift_id, shift_state: shift.state, shift_staff_id: shift.staff_id }) === 'drawer',
            },
          }),
    }];
  });

  // DB-20: the one branch setting each (defaults when absent)
  const currency_code = c.config?.currency_code ?? 'PKR';
  const limits: ShiftLimits = {
    petty_cash_limit_minor: settings?.petty_cash_limit_minor ?? 0,
    advance_daily_cap_minor: advanceCapOf(settings, currency_code),
    drawer_drop_limit_minor: drawerDropLimitOf(settings, currency_code),
    petty_used_minor: pettyRows.filter((p) => (p.kind === 'out' || p.kind === 'advance') && p.asked === 0 && p.supplier_id === null).reduce((a, p) => a + p.amount_minor, 0),
  };
  const drawer_held_by =
    shift.device_drawer_staff_id !== null && shift.device_drawer_staff_id !== staffId ? { staff_name: nameOf(shift.device_drawer_staff_id) } : null;
  const drop_prompt = shift.drawer_device_id !== null && shift.state === 'open' && shift.expected_cash_minor > limits.drawer_drop_limit_minor;

  return {
    shift_id: shift.shift_id,
    staff_name: nameOf(shift.staff_id),
    state: shift.state,
    is_drawer: shift.drawer_device_id !== null,
    drawer_name: shift.drawer_name,
    opened_at: shift.opened_at,
    float_minor: shift.float_minor,
    takings,
    petty,
    cash_to_safe,
    open_advances_minor,
    handovers: handoverRows.map((h) => ({ at: h.at, counted_minor: h.counted_minor, expected_minor: h.expected_minor, variance_minor: h.variance_minor, by_staff_name: nameOf(h.by_staff_id) })),
    counted_minor: counted ? shift.counted_minor : null,
    expected_minor: counted && shift.counted_minor !== null && shift.variance_minor !== null ? shift.counted_minor - shift.variance_minor : null,
    variance_minor: counted ? shift.variance_minor : null,
    unverified,
    drawer_held_by,
    limits,
    drop_prompt,
    handover_to: c.directory
      .list()
      .filter((s) => s.staff_id !== shift.staff_id && !c.directory.isNoPin(s.staff_id) && c.directory.resolve(s.staff_id, 'take-payment').grant === 'allowed' && c.directory.resolve(s.staff_id, 'manage-own-shift').grant === 'allowed' && c.directory.resolve(s.staff_id, 'open-cash-drawer').grant === 'allowed')
      .map((s) => ({ staff_id: s.staff_id, display_name: s.display_name })),
    bills_count: shift.bills_count,
    paid_bills_count: shift.paid_bills_count, // ⚠️ 05 v1.0.81 QA21-35
    not_received_minor: shift.not_received_minor ?? 0,
    // ⚠️ 05 v1.0.57 P8 (R6-10): Not received marked after the shift closed — its own lines, its figures untouched;
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1): each names the manager who marked it (the sign-off; no request)
    after_close: (JSON.parse(shift.after_close ?? '[]') as Array<{ payment_id: string; mode_id: string; amount_minor: number; at: number; by_staff_id: string }>).map((x) => ({
      ...x,
      mode_name: modeNameOf(c, x.mode_id),
      by_name: c.directory.get(x.by_staff_id)?.display_name ?? null,
    })),
    ...riderOf(c, shift.shift_id, counted),
    // ⚠️ 05 DZ-7: after the count only (B23, as the rider money), absent when none
    ...(counted && (shift.delivery_charge_minor ?? 0) !== 0 ? { delivery_charge_minor: shift.delivery_charge_minor } : {}),
    ...(counted ? returnsOf(shift.returns, nameOf) : {}), // ⚠️ 05 v1.0.103 D-19: after the count only (B23), absent when none
  };
}

/** ⚠️ 05 v1.0.103 D-19: the shift statement's returns column → the view's field (approvers sorted by id); {} when none. */
function returnsOf(json: string | null, nameOf: (id: string | null) => string | null): Pick<ShiftView, 'returns'> {
  const r = json === null ? null : (JSON.parse(json) as { count: number; amount_minor: number; approvers: string[] | null });
  if (r === null || r.count === 0) return {};
  return { returns: { count: r.count, amount_minor: r.amount_minor, approvers: [...(r.approvers ?? [])].sort().map((staff_id) => ({ staff_id, name: nameOf(staff_id) })) } };
}

// ⚠️ 05 v1.0.102 DZ-5: floats dispatched from this shift, Σ RiderSettled.drawer_delta_minor settled into it and Σ
// RiderShortRepaid into it — 1 statement, only with a delivery block in the snapshot and after the count (B23).
// ⚠️ 05 v1.0.103 DZ-8 (owner D-13, QA R3-19 (1)(2)): + the settles' gross money (handed in, change money back, short,
// extra) and the shorts of this shift's settles lost (approved as a loss, or booked as owed and written off later) —
// more columns of the same statement (+0).
// ⚠️ Changed by 12r v0.10 §3.7a, §11.1 (05 v1.0.116 rows B-1 (f), B-4): + cash given back for door payments, and per method what
// proved to be in the account after its order was booked as a rider's cash (the cash he got back; the difference stays visible).
const RIDER_OF_SHIFT = `
SELECT (SELECT COALESCE(SUM(float_minor), 0) FROM delivery_trips WHERE float_shift_id = :s) AS floats_out_minor,
       st.cash_back_minor, st.handed_in_minor, st.floats_back_minor, st.short_minor, st.extra_minor,
       (SELECT COALESCE(SUM(amount_minor), 0) FROM rider_receivable_moves WHERE kind = 'repaid' AND shift_id = :s) AS short_repaid_minor,
       st.loss_minor + (SELECT COALESCE(SUM(m.amount_minor), 0) FROM rider_receivable_moves m
          JOIN rider_receivables rv ON rv.receivable_id = m.receivable_id
          JOIN rider_settlements rs ON rs.settlement_id = rv.settlement_id
         WHERE m.kind = 'written_off' AND rv.kind = 'short' AND rs.shift_id = :s) AS written_off_minor, -- ⚠️ 12r v0.10 (row B-4)
       (SELECT COALESCE(SUM(cash_minor), 0) FROM delivery_door_returns WHERE shift_id = :s) AS door_returned_minor,
       (SELECT json_group_array(json_object('mode_id', y.mode_id, 'amount_minor', y.minor)) FROM (
          SELECT mode_id, SUM(seen_minor) AS minor FROM delivery_door_returns WHERE shift_id = :s AND to_whom = 'rider' AND mode_id IS NOT NULL GROUP BY mode_id ORDER BY mode_id) y) AS proved_json
  FROM (SELECT COALESCE(SUM(drawer_delta_minor), 0) AS cash_back_minor, COALESCE(SUM(given_minor), 0) AS handed_in_minor,
               COALESCE(SUM(float_minor), 0) AS floats_back_minor, COALESCE(SUM(short_minor), 0) AS short_minor,
               COALESCE(SUM(extra_minor), 0) AS extra_minor,
               COALESCE(SUM(CASE WHEN booked_as_owed = 0 THEN short_minor ELSE 0 END), 0) AS loss_minor
          FROM rider_settlements WHERE shift_id = :s) st`;

function riderOf(c: ShiftViewCtx, shift_id: string, counted: boolean): { rider?: ShiftRiderMoney } {
  if (c.config?.delivery === undefined || !counted) return {};
  const r = c.db.prepare(RIDER_OF_SHIFT).get({ s: shift_id }) as Required<Omit<ShiftRiderMoney, 'proved_later'>> & { proved_json: string }; // +1
  const proved = (JSON.parse(r.proved_json) as Array<{ mode_id: string; amount_minor: number }>).map((x) => ({ mode_name: modeNameOf(c, x.mode_id), amount_minor: x.amount_minor }));
  const rider = {
    floats_out_minor: r.floats_out_minor,
    cash_back_minor: r.cash_back_minor,
    short_repaid_minor: r.short_repaid_minor,
    handed_in_minor: r.handed_in_minor,
    floats_back_minor: r.floats_back_minor,
    short_minor: r.short_minor,
    extra_minor: r.extra_minor,
    written_off_minor: r.written_off_minor,
  };
  if (Object.values(rider).every((v) => v === 0) && r.door_returned_minor === 0 && proved.length === 0) return {};
  // ⚠️ 12r v0.10 DP-16: the extra cash he had brought before counts in his settle, so drawer delta = back − short + extra − it
  const extra_used_minor = rider.floats_back_minor - rider.short_minor + rider.extra_minor - rider.cash_back_minor;
  return {
    rider: {
      ...rider,
      ...(extra_used_minor === 0 ? {} : { extra_used_minor }),
      ...(r.door_returned_minor === 0 ? {} : { door_returned_minor: r.door_returned_minor }),
      ...(proved.length === 0 ? {} : { proved_later: proved }),
    },
  };
}

/** ⚠️ 05 v1.0.57 P8: one After close line. */
export interface ShiftAfterClose {
  payment_id: string;
  mode_id: string;
  mode_name: string;
  amount_minor: number;
  at: number;
  /** ⚠️ 05 v1.0.59 QA7-1 (R7-1): the manager who marked it — the sign-off */
  by_staff_id: string;
  by_name: string | null;
}

function modeNameOf(c: { config: { billing?: { payment_modes: ReadonlyArray<{ mode_id: string; name: string }> } } | null }, mode_id: string): string {
  return c.config?.billing?.payment_modes.find((m) => m.mode_id === mode_id)?.name ?? mode_id;
}

export function registerShiftQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'shift',
      sessionKind: 'device',
      session: 'required',
      querySchema: ShiftQuery,
      handle(ctx: QueryCtx, q) {
        const view = shiftView({ db: ctx.db, directory: ctx.directory, config: ctx.branchConfig, staffId: ctx.session?.staff_id ?? null, deviceId: ctx.device?.device_id ?? null }, q.shift_id ?? null);
        return { data: view };
      },
    }),
  );
}
