import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { BillPrint } from '../billing/contracts';
import { followDocument, type FollowShell } from './follow';

// ⚠️ 05 v1.0.71 QA13-7 / QA13-12 (lead 2026-12-08, MAJOR): ONE check-bill print state on every device, from the
// printer's ack. A PrintCheckBill reply means "queued on <printer>", never "printed" (QA13-7: the tablet said "Printed at
// Counter printer" with the printer off). Every device that prints a check bill says "Check bill sent to <printer>", then
// follows THIS job through the hub (its `print_job` frame and a read of the bill view's `prints[]`, so a missed frame
// is never lost): "Not printed · <printer>" while the printer is off, then "Check bill printed" when it comes out late.

export type CheckJobState = { state: 'printing' | 'not_printed' | 'printed'; printer: string | null };

/** THE state of one check bill job in the hub's bill view (03c NOT_PRINTED_WHEN → `failed`); null = not listed */
export function checkJobState(prints: readonly BillPrint[], job_id: string): CheckJobState | null {
  const j = prints.find((x) => x.job_id === job_id);
  if (j === undefined) return null;
  if (j.state === 'printed') return { state: 'printed', printer: j.printer_name };
  if (j.state === 'failed') return { state: 'not_printed', printer: j.printer_name };
  if (j.state === 'cancelled') return null;
  return { state: 'printing', printer: j.printer_name };
}

/** the words of a state, the same on the tablet, the phone and the desk */
export function checkJobText(s: CheckJobState): string {
  if (s.state === 'printed') return t('billing.check_printed_toast');
  if (s.state === 'not_printed') return fill(t('stage.not_printed'), { printer: s.printer ?? '' });
  return fill(t('billing.check_sent'), { printer: s.printer ?? '' });
}

/**
 * The reply of a PrintCheckBill, then its job to the end: "sent" at once; "Not printed · <printer>" once (the printer is
 * off); "Check bill printed" on the ack, however late. `read` = the bill view's prints now (null: unknown). Returns stop.
 */
export function followCheckBill(
  shell: FollowShell,
  reply: { printed: boolean; job_id: string | null; printer_name: string | null },
  read: () => Promise<readonly BillPrint[] | null>,
  o: { noPrinter?: string; everyMs?: number } = {},
): () => void {
  if (!reply.printed || reply.job_id === null) {
    shell.toasts.show({ text: o.noPrinter ?? t('billing.no_printer'), tone: 'warn' });
    return () => undefined;
  }
  const job_id = reply.job_id;
  shell.toasts.show({ text: checkJobText({ state: 'printing', printer: reply.printer_name }), tone: 'ok' });
  // ⚠️ 08e QA P9-44: the follow answers on every read (2 s); a toast shown again starts its 4 s again and never went
  let said: string | null = null;
  return followDocument<CheckJobState>({
    live: shell.live,
    job_id,
    read: async () => {
      const prints = await read();
      return prints === null ? null : checkJobState(prints, job_id);
    },
    fromFrame: (state, printer_name) => ({ state: state === 'printed' ? 'printed' : 'not_printed', printer: printer_name ?? reply.printer_name }),
    rank: (s) => (s.state === 'printed' ? 2 : s.state === 'not_printed' ? 1 : 0),
    on: (s) => {
      if (s.state === 'printing') return; // already said "sent"
      const text = checkJobText(s);
      if (text === said) return;
      said = text;
      shell.toasts.show({ text, tone: s.state === 'printed' ? 'ok' : 'warn' });
    },
    ...(o.everyMs === undefined ? {} : { everyMs: o.everyMs }),
  });
}
