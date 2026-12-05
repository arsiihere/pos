import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { LiveBus } from '../staff/shell/live';

// ⚠️ 03c v1.0.22 PQ10-4 (05 v1.0.65 QA10-9, QA10-10; lead ruling "a toast never just disappears without a final
// state"): THE follow-up of a queued document print — a slip, a check bill. The hub's `print_job` frame (its ack or a
// failed send) ends the "printing" toast with "<what> printed" or "Not printed · <printer>". Once per job.

export interface FollowShell {
  live: Pick<LiveBus, 'subscribe'>;
  toasts: { show(t: { text: string; tone: 'ok' | 'warn'; action?: { label: string; run: () => void } }): unknown };
}

export function followPrintJob(shell: FollowShell, job_id: string | null, o: { printed: string; onFailed?: () => void; action?: { label: string; run: () => void }; failedText?: (printer: string | null) => string }): () => void {
  if (job_id === null) return () => undefined;
  const off = shell.live.subscribe((m) => {
    if (m.kind !== 'print_job' || m.job_id !== job_id) return;
    off();
    if (m.state === 'printed') {
      shell.toasts.show({ text: o.printed, tone: 'ok' });
      return;
    }
    o.onFailed?.();
    const text = o.failedText?.(m.printer_name) ?? fill(t('stage.not_printed'), { printer: m.printer_name ?? '' });
    shell.toasts.show({ text, tone: 'warn', ...(o.action === undefined ? {} : { action: o.action }) });
  });
  return off;
}
