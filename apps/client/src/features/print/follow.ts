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

/** ⚠️ 05 v1.0.68 QA11-2: the first look at a sent order's kitchen tickets when no frame came first (a printer that is off
 *  with tickets queued ahead never sends this one, so no frame names it) — then every frame of the order looks again */
export const KITCHEN_CHECK_MS = 4_000;

/** what the counter needs of an order's kitchen state: the hub's order-view per-line `not_printed_on` (THE rule) */
export interface KitchenState {
  lines: ReadonlyArray<{ fired?: boolean; not_printed_on?: string | null }>;
}

/**
 * ⚠️ 03c v1.0.23 PQ11-1 (05 v1.0.68 QA11-2, R11-2 — a regression of R10-2 / R10-9): the counter's Send toast ends in a
 * final state for the order's KITCHEN ticket, by the same rule the KDS card and the tablet's line read (03c
 * NOT_PRINTED_WHEN → the order-view's `not_printed_on`): "<who> · Not printed · <printer>" while a ticket waits on a
 * printer, then "<who> · Printed" once a ticket of the order is acked and none of its fired lines still waits. Looks after KITCHEN_CHECK_MS, on each
 * `print_job` frame of the order and on the FireDispatched of one of its lines (`lineIds`); stops at Printed (or after `maxMs`). Returns the stop function.
 */
export function followKitchen(
  shell: FollowShell,
  order_id: string,
  who: string,
  read: () => Promise<KitchenState | null>,
  o: { maxMs?: number; lineIds?: readonly string[] } = {},
): () => void {
  let stopped = false;
  let saidOn: string | null = null;
  let busy = false;
  let again = false;
  // a kitchen ticket of this order was acked (its `printed` frame): "Printed" once no fired line still waits
  let acked = false;
  const look = async (): Promise<void> => {
    if (stopped) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      // a failed or shapeless read says nothing (the next frame or check looks again); never an unhandled rejection
      const s = await read().catch(() => null);
      if (stopped || s == null || !Array.isArray(s.lines)) return;
      const on = s.lines.find((l) => l.fired !== false && typeof l.not_printed_on === 'string')?.not_printed_on ?? null;
      if (on !== null) {
        if (on !== saidOn) {
          saidOn = on;
          shell.toasts.show({ text: `${who} · ${fill(t('stage.not_printed'), { printer: on })}`, tone: 'warn' });
        }
        return;
      }
      if (acked && s.lines.some((l) => l.fired !== false)) {
        stop();
        shell.toasts.show({ text: `${who} · ${t('print.tag.printed')}`, tone: 'ok' });
      }
    } finally {
      busy = false;
      if (again && !stopped) {
        again = false;
        void look();
      }
    }
  };
  const off = shell.live.subscribe((m) => {
    if (m.kind === 'print_job' && m.order_id === order_id) {
      if (m.state === 'printed') acked = true;
      void look();
    }
    // ⚠️ 05 v1.0.68 QA11-2: the fire of one of its lines — a ticket queued on a printer already failing is never tried
    // (no print_job frame names it), so the fire is when it becomes "Not printed"
    if (m.kind === 'event' && m.event.event_type === 'FireDispatched' && o.lineIds !== undefined) {
      const ids = (m.event.payload as { order_item_ids?: unknown }).order_item_ids;
      if (Array.isArray(ids) && ids.some((id) => o.lineIds!.includes(id as string))) void look();
    }
  });
  const first = setTimeout(() => void look(), KITCHEN_CHECK_MS);
  const cap = setTimeout(() => stop(), o.maxMs ?? 30 * 60_000);
  function stop(): void {
    if (stopped) return;
    stopped = true;
    off();
    clearTimeout(first);
    clearTimeout(cap);
  }
  return stop;
}

/** ⚠️ 05 v1.0.70 QA12-2: how often a followed document's print state is read again (no frame came, or it was missed) */
export const DOC_CHECK_MS = 2_000;

/**
 * ⚠️ 05 v1.0.70 QA12-2 (R11-2 / R10-2, one print-state rule): THE follow of a document already queued — a receipt (the
 * desk's done screen and Paid panel, the takeaway pay panel), the day report (the phone's day close). The state comes
 * only from the hub: its `print_job` frame for this job, and a read of the job's state now, every `everyMs` and on
 * each frame (a frame that came before the subscribe is never missed). It moves printing → Not printed · <printer>
 * (the printer is off) → Printed (the printer's ack: back on) and stops only at Printed (or after `maxMs`). A read
 * never takes back a later state: once Not printed, "printing" is not shown again; once Printed, nothing changes.
 * Returns the stop function.
 */
export function followDocument<S>(o: {
  live?: Pick<LiveBus, 'subscribe'> | null;
  job_id: string | null;
  /** the job's state now, from the hub (null: not known yet) */
  read: () => Promise<S | null>;
  /** the state a `print_job` frame of this job says */
  fromFrame: (state: 'printed' | 'not_printed', printer_name: string | null) => S;
  rank: (s: S) => 0 | 1 | 2; // 0 printing, 1 not printed, 2 printed
  on: (s: S) => void;
  everyMs?: number;
  maxMs?: number;
}): () => void {
  let stopped = false;
  let shown = -1;
  const show = (s: S | null) => {
    if (stopped || s === null) return;
    const r = o.rank(s);
    if (r < shown) return;
    shown = r;
    o.on(s);
    if (r === 2) stop();
  };
  const look = () => void o.read().then(show, () => undefined);
  const off =
    o.live?.subscribe((m) => {
      if (m.kind !== 'print_job' || o.job_id === null || m.job_id !== o.job_id) return;
      show(o.fromFrame(m.state, m.printer_name));
      look();
    }) ?? (() => undefined);
  look();
  const timer = setInterval(look, o.everyMs ?? DOC_CHECK_MS);
  const cap = setTimeout(() => stop(), o.maxMs ?? 30 * 60_000);
  function stop(): void {
    if (stopped) return;
    stopped = true;
    off();
    clearInterval(timer);
    clearTimeout(cap);
  }
  return stop;
}
