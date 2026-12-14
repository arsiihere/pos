// ⚠️ 05 v1.0.93 D7F-3 (07 QA4 items 2 and 4): THE text of what a removal does to the bill — from the hub's own compute
// (`GET /queries/remove-preview`: RemoveItems' plan through the bill's compute), never a desk sum ("Bill goes from Rs
// 2,088 to Rs 288" when the only item went: the dialog took a pre-tax line total off a taxed bill). A bill that was paid
// (a reopened paid token) says what goes back, never "Not paid yet, so no refund". Pure.
import type { MessageKey } from '../../../../i18n';
import type { RemovePreview } from '../../../billing/api';

export interface RemoveBillText {
  key: MessageKey;
  /** the money figures, by placeholder ({from}, {to}, {paid}, {back}) */
  money: Record<string, number>;
}

export function removeBillText(pv: RemovePreview): RemoveBillText {
  if (pv.paid_minor > 0) {
    return { key: 'tr.bill_paid', money: { from: pv.before_minor, to: pv.after_minor, paid: pv.paid_minor, back: Math.max(0, pv.paid_minor - pv.after_minor) } };
  }
  return { key: 'tr.bill', money: { from: pv.before_minor, to: pv.after_minor } };
}
