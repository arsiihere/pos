import type { ReportRider, ShiftRiderMoney } from '@pos/domain';
import { t } from '../../i18n';
import type { MessageKey } from '../../i18n/en';

/** `count`: how many, only where the paper says it too (12r QA R-74) */
export interface RiderMoneyLine {
  key: MessageKey;
  minor: number;
  count?: number;
}

export const riderLineText = (l: RiderMoneyLine): string => (l.count === undefined ? t(l.key) : `${t(l.key)} (${l.count})`);

/** ⚠️ 05 v1.0.102 DZ-4 (12 v1.6 QA R3-13 (2), R3-19 (3)): one rider's money lines in the paper's order, zero lines left
 *  out — the Reports screen and the desk's Today so far read the same list. */
export function riderMoneyLines(x: ReportRider): RiderMoneyLine[] {
  return (
    [
      ['billing.report.rider.floats_out', x.floats_out_minor],
      ['billing.report.rider.floats_back', x.floats_returned_minor],
      ['billing.report.rider.cod', x.cod_collected_minor],
      ['billing.report.rider.short_loss', x.short_loss_minor],
      ['billing.report.rider.short_owed', x.short_owed_minor],
      ['billing.report.rider.repaid', x.owed_repaid_minor],
      ['billing.report.rider.written_off', x.owed_written_off_minor],
      ['billing.report.rider.extra', x.extra_minor],
      // ⚠️ 12r v0.10 (05 v1.0.111 B-1 (h))
      ['billing.report.rider.covered', x.owed_covered_minor ?? 0],
      ['billing.report.rider.charged', x.owed_charged?.amount_minor ?? 0, x.owed_charged?.count],
      ['billing.report.rider.lifted', x.owed_lifted_minor ?? 0],
      ['billing.report.rider.returned', x.owed_returned_minor ?? 0],
    ] as Array<[MessageKey, number, number?]>
  )
    .filter(([, v]) => v !== 0)
    .map(([key, minor, count]) => ({ key, minor, ...(count === undefined ? {} : { count }) }));
}

/** ⚠️ 05 v1.0.103 DZ-8 (owner D-13, 12 v1.6 QA R3-19 (1)(2)): a shift's rider money lines in the sum before Expected —
 *  gross Change money out / back, Rider short / extra (an older hub's view without them: DZ-5's net "Rider cash back"),
 *  Rider short repaid; zero lines left out. The redrawn close (ShiftClose) and the shift page (ShiftScreen) read it. */
export function shiftRiderSumLines(rider: ShiftRiderMoney | undefined): Array<readonly [MessageKey, number]> {
  if (rider === undefined) return [];
  const back: Array<readonly [MessageKey, number]> =
    rider.floats_back_minor === undefined
      ? [['desk.sm4.rider_back', rider.cash_back_minor]]
      : [
          ['desk.sm4.rider_floats_back', rider.floats_back_minor],
          ['desk.sm4.rider_short', -(rider.short_minor ?? 0)],
          ['desk.sm4.rider_extra', rider.extra_minor ?? 0],
          ['desk.sm4.rider_extra_used', -(rider.extra_used_minor ?? 0)], // ⚠️ 12r v0.10 DP-16
        ];
  return [['desk.sm4.rider_out', -rider.floats_out_minor] as const, ...back, ['desk.sm4.rider_repaid', rider.short_repaid_minor] as const, ['desk.sm4.door_returned', -(rider.door_returned_minor ?? 0)] as const].filter(([, v]) => v !== 0);
}

/** ⚠️ 05 v1.0.103 DZ-8 (owner D-13) + owner D-16: the shift's memo lines after Difference, never in Expected — Riders
 *  handed in (= for bills + change money back − short + extra), For bills, Rider short written off, Delivery charges. */
export function shiftRiderMemoLines(rider: ShiftRiderMoney | undefined, delivery_charge_minor: number | undefined): Array<readonly [MessageKey, number]> {
  const lines: Array<readonly [MessageKey, number]> =
    rider?.handed_in_minor === undefined
      ? []
      : [
          ['desk.sm4.riders_handed_in', rider.handed_in_minor],
          ['desk.sm4.rider_for_bills', rider.handed_in_minor - rider.cash_back_minor],
          ['desk.sm4.rider_written_off', rider.written_off_minor ?? 0],
        ];
  return [...lines, ['billing.report.delivery_charges', delivery_charge_minor ?? 0] as const].filter(([, v]) => v !== 0);
}
