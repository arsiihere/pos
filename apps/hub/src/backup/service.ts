import type { BackupLedger, RunPlan, RunResult } from './nightly.js';
import { catchUpDue, failedSince, HOUR_MS, OVERDUE_MS, RETRY_MS, type DestinationFacts } from './schedule.js';

// 10 v0.20 A19 (when), A22a (catch-up), row B-2 (GET /backup/status). The scheduler has no timers and no I/O of its
// own: the clock, quiet.ok, the USB probe and the run are injected; the wiring (below, task 8's service) calls tick()
// at boot step 8 and every 10 min, and dayClosed() right after a close-business-day commit.

export interface BackupStatus {
  state: 'running' | 'done' | 'local_only' | 'failed';
  reason: string | null;
  local_at: number | null;
  usb_at: number | null;
}

export interface SchedulerDeps {
  ledger: () => BackupLedger;
  now: () => number;
  maintenanceHour: () => number;
  /** A15 quiet.ok — plan task 13 builds it; until then the wiring passes () => false */
  quietOk: () => boolean;
  /** A22: is a POSBACKUP volume there now */
  probeUsb: () => Promise<boolean>;
  run: (plan: RunPlan) => Promise<RunResult>;
  onError?: (error: unknown) => void;
}

export interface BackupScheduler {
  /** A22a's check (boot step 8 with atBoot, then every 10 min) and A19's maintenance_hour run */
  tick(o?: { atBoot?: boolean }): Promise<void>;
  /** A19 (1): right after close-business-day commits — both destinations, at once (HA18-7) */
  dayClosed(): Promise<void>;
  status(): BackupStatus;
  /** resolves when no run is going or queued */
  idle(): Promise<void>;
}

const dayOf = (ms: number): string => new Date(ms).toDateString();

export function createBackupScheduler(d: SchedulerDeps): BackupScheduler {
  let busy = 0;
  let chain: Promise<void> = Promise.resolve();
  let maintenanceDay: string | null = null;
  let probedAt: number | null = null;

  function enqueue(plan: RunPlan): Promise<void> {
    busy += 1;
    chain = chain
      .then(() => d.run(plan))
      .then(
        () => undefined,
        (error: unknown) => d.onError?.(error),
      )
      .finally(() => {
        busy -= 1;
      });
    return chain;
  }

  /** A22a: the stick is overdue but in its 6 h wait after a failure — probe at most once an hour for it to appear */
  function waitingForStick(now: number, f: DestinationFacts): boolean {
    const age = f.pairAt === null ? Number.POSITIVE_INFINITY : now - f.pairAt;
    return age > OVERDUE_MS && failedSince(f) !== null && now - f.failedAt! < RETRY_MS;
  }

  return {
    async tick(o = {}) {
      if (busy > 0) return;
      const now = d.now();
      if (new Date(now).getHours() === d.maintenanceHour() && maintenanceDay !== dayOf(now)) {
        maintenanceDay = dayOf(now);
        await enqueue({ local: true, usb: true });
        return;
      }
      const facts = d.ledger().facts;
      const when = { atBoot: o.atBoot === true, quietOk: d.quietOk() };
      const plan = { local: catchUpDue(now, facts.local, when), usb: catchUpDue(now, facts.usb, when) };
      if (!plan.usb && waitingForStick(now, facts.usb) && (probedAt === null || now - probedAt >= HOUR_MS)) {
        probedAt = now;
        plan.usb = await d.probeUsb();
        if (busy > 0) return;
      }
      if (plan.local || plan.usb) await enqueue(plan);
    },
    dayClosed() {
      return enqueue({ local: true, usb: true });
    },
    status() {
      const { local, usb } = d.ledger().facts;
      const at = { local_at: local.pairAt, usb_at: usb.pairAt };
      if (busy > 0) return { state: 'running', reason: null, ...at };
      const localFail = failedSince(local) ?? (local.pairAt === null ? 'never' : null);
      if (localFail !== null) return { state: 'failed', reason: localFail, ...at };
      const usbFail = failedSince(usb) ?? (usb.pairAt === null ? 'never' : null);
      if (usbFail !== null) return { state: 'local_only', reason: usbFail, ...at };
      return { state: 'done', reason: null, ...at };
    },
    async idle() {
      while (busy > 0) await chain;
    },
  };
}
