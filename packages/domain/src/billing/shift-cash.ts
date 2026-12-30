// ⚠️ 05 v1.0.71 QA13-11 (lead 2026-12-08, binding): the shift's cash lines — ONE rule for the close screen and the
// printed shift report (and the paper guard reads the slip it makes). Root cause of QA13-11: a takings row's `in_minor`
// is the amount APPLIED to bills (PaymentAdded.amount_minor = tendered − change, §3.7 movePayment); the slip took
// `change_minor` off it a second time ("Cash taken 3,530" for 4,020 taken, 490 change). Change is never subtracted here.
//   Cash taken          = Σ cash rows' in   (= Σ tendered − change, counted once)
//   Cash back (returns) = Σ cash rows' out  (shown negative)
//   Net cash            = Cash taken − Cash back
//   Advances returned   = what else reached the drawer: expected − (opening + net + petty in − petty out − cash to safe)
//                         (only PettyCashSettled's returned cash moves expected otherwise, §3.12); 0 before the count
// So: Opening cash + Net cash + Petty in − Petty out − Cash to safe + Advances returned = Expected cash, on the paper.

export interface ShiftCashInput {
  takings: ReadonlyArray<{ payment_class: 'cash' | 'digital'; in_minor: number | null; out_minor: number | null }>;
  float_minor: number;
  petty_in_minor: number;
  petty_out_minor: number;
  cash_to_safe_minor: number;
  /** null before the count (B23): no advances line can be told */
  expected_minor: number | null;
  /** ⚠️ 05 v1.0.102 DZ-5 (12 v1.6 BL-4, H4-m8): the shift's rider money — floats out (−), settle cash back and short
   *  repaid (+); taken out of the advances residue so rider money is never shown as "Advances returned" */
  rider?: ShiftRiderMoney | undefined;
}

/** ⚠️ 05 v1.0.102 DZ-5 + ⚠️ 05 v1.0.103 DZ-8 (owner D-13 2026-12-21, QA R3-19 (1)(2)): a shift's rider money.
 *  DZ-8's fields are optional (an older hub's view has none). Per settle `given = (should − float) + float − short + extra`
 *  and `drawer_delta = float − short + extra`, so: handed_in = for bills (already in Cash taken) + floats_back − short +
 *  extra, and cash_back (Σ drawer_delta) = floats_back − short + extra = handed_in − for bills. Expected uses cash_back
 *  only, as before; written_off is a memo (it moves no cash). */
export interface ShiftRiderMoney {
  floats_out_minor: number;
  /** Σ RiderSettled.drawer_delta_minor settled into the shift */
  cash_back_minor: number;
  short_repaid_minor: number;
  /** DZ-8: Σ given_minor of the settles into the shift (gross: all the cash the riders handed in) */
  handed_in_minor?: number | undefined;
  /** DZ-8: Σ float_minor of those settles (change money back) */
  floats_back_minor?: number | undefined;
  /** DZ-8: Σ short_minor of those settles */
  short_minor?: number | undefined;
  /** DZ-8: Σ extra_minor of those settles */
  extra_minor?: number | undefined;
  /** DZ-8: those settles' shorts lost — approved as a loss, or booked as owed and later written off */
  written_off_minor?: number | undefined;
  /** ⚠️ 12r v0.10 DP-16: extra cash he had brought before, counted in these settles (−, already in cash_back_minor); absent = none */
  extra_used_minor?: number | undefined;
  /** ⚠️ 12r v0.10 §11.1 (05 v1.0.110 B-1 (f)): cash given back for payments made at the door (−); absent = none */
  door_returned_minor?: number | undefined;
  /** ⚠️ 12r v0.10 §11.1: "JazzCash proved later", per method: a memo, it moves no cash; absent = none */
  proved_later?: ReadonlyArray<{ mode_name: string; amount_minor: number }> | undefined;
}

export interface ShiftCashLines {
  cash_taken_minor: number;
  cash_back_minor: number;
  net_cash_minor: number;
  advances_returned_minor: number;
}

export function shiftCashLines(s: ShiftCashInput): ShiftCashLines {
  const cash = s.takings.filter((x) => x.payment_class === 'cash');
  const cash_taken_minor = cash.reduce((a, x) => a + (x.in_minor ?? 0), 0);
  const cash_back_minor = cash.reduce((a, x) => a + (x.out_minor ?? 0), 0);
  const net_cash_minor = cash_taken_minor - cash_back_minor;
  const advances_returned_minor =
    s.expected_minor === null ? 0 : s.expected_minor - (s.float_minor + net_cash_minor + s.petty_in_minor - s.petty_out_minor - s.cash_to_safe_minor - (s.rider?.floats_out_minor ?? 0) + (s.rider?.cash_back_minor ?? 0) + (s.rider?.short_repaid_minor ?? 0) - (s.rider?.door_returned_minor ?? 0));
  return { cash_taken_minor, cash_back_minor, net_cash_minor, advances_returned_minor };
}
