// 05 v1.0.41 DB-34 (lead ruling 3, owner 2026-11-29 DESK-BUILD): a refund reverses the tax of the payment it refunds.
// An `out` in mode m takes the frozen `tax_rate_bp` of m's live `in` payments of the split, oldest first, after the
// earlier `out`s of m used theirs up (FIFO); spread over payments at several rates → one part per rate. A payment with
// no stored rate (older than DB-27), or an amount beyond what m took in, is at m's current rate. Pure.

export interface RefundRatePayment {
  mode_id: string;
  direction: 'in' | 'out';
  amount_minor: number;
  tax_rate_bp: number | null;
}

export interface RefundRatePart {
  tax_rate_bp: number;
  amount_minor: number;
}

/** `payments` in the order they were taken (live ones only); `current_rate_bp` = the mode's rate now. */
export function refundRateParts(payments: readonly RefundRatePayment[], mode_id: string, amount_minor: number, current_rate_bp: number): RefundRatePart[] {
  const ins = payments.filter((p) => p.mode_id === mode_id && p.direction === 'in').map((p) => ({ rate: p.tax_rate_bp ?? current_rate_bp, left: p.amount_minor }));
  let used = payments.filter((p) => p.mode_id === mode_id && p.direction === 'out').reduce((a, p) => a + p.amount_minor, 0);
  for (const i of ins) {
    const take = Math.min(i.left, used);
    i.left -= take;
    used -= take;
  }
  const parts: RefundRatePart[] = [];
  const add = (rate: number, amount: number) => {
    if (amount <= 0) return;
    const last = parts[parts.length - 1];
    if (last !== undefined && last.tax_rate_bp === rate) last.amount_minor += amount;
    else parts.push({ tax_rate_bp: rate, amount_minor: amount });
  };
  let rest = amount_minor;
  for (const i of ins) {
    const take = Math.min(i.left, rest);
    add(i.rate, take);
    rest -= take;
  }
  add(current_rate_bp, rest);
  return parts;
}
