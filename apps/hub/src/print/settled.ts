import type { SentJob } from './worker.js';

/**
 * ⚠️ 03c v1.0.22 PQ10-1 (05 v1.0.65 QA10-1, QA10-10): other modules' listeners on a job's ack / failure (05 binds the
 * check bill's "printed" and its live frames, billing/check-printed.ts) — called from the worker's hooks, guarded.
 */
type JobSettled = (job: SentJob, at: number, acked: boolean) => void;
export const settledListeners: JobSettled[] = [];
export function onPrintJobSettled(fn: JobSettled): () => void {
  settledListeners.push(fn);
  return () => void settledListeners.splice(settledListeners.indexOf(fn), 1);
}

