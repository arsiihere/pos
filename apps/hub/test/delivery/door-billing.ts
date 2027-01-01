// 12r v0.10 §3.7: the door prices of the tests: cash 16 %, JazzCash, Easypaisa and card 5 %. Apart from door-fixtures.ts, so that the
// browser tests can use it (no vitest behind it).
import { rateBpRates, type SnapshotBilling } from '@pos/events';
import { hubBilling } from '../../src/billing/defaults';

export const JC = 'jazzcash';
export const EP = 'easypaisa';
export const CARD = 'card';

export function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = (mode_id: string, name: string, kind: 'card' | 'wallet', sort_order: number) => ({ mode_id, name, kind, payment_class: 'digital' as const, reference_required: true, is_active: true, sort_order, authority_codes: [], tax_rate_bp: 500 });
  const rates = [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')];
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, digital(JC, 'JazzCash', 'wallet', 1), digital(EP, 'Easypaisa', 'wallet', 2), digital(CARD, 'Card', 'card', 3)],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      { tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates }] },
      { tax_class_id: 'TC_NONE', taxes: [{ seq: 1, tax_code: 'TAX', label: 'No tax', compound: false, rates: rateBpRates(0) }] },
    ],
  } as SnapshotBilling;
}
