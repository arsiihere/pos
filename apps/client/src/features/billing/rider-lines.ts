import type { ReportRider } from '@pos/domain';
import type { MessageKey } from '../../i18n/en';

/** ⚠️ 05 v1.0.102 DZ-4 (12 v1.6 QA R3-13 (2), R3-19 (3)): one rider's money lines in the paper's order, zero lines left
 *  out — the Reports screen and the desk's Today so far read the same list. */
export function riderMoneyLines(x: ReportRider): Array<{ key: MessageKey; minor: number }> {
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
    ] as const
  )
    .filter(([, v]) => v !== 0)
    .map(([key, minor]) => ({ key, minor }));
}
