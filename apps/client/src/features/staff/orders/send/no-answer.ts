import type { HubResult } from '../../../../api/hub-admin';

// ⚠️ 02b v1.0.47 DN-B51 (QA13-2 MAJOR, lead ruling 2026-12-08): a send never waits on the hub forever. A command that
// gets no answer (a dropped tunnel holds the request open: no error, no reply) reads as "no answer" after
// SEND_ANSWER_MS, exactly as a network error does: the caller keeps its command id and payload and asks the hub again
// with the SAME id (idempotent, D32 / M19: a committed command gets its stored 2xx, never a second order). The request
// still in flight is left alone: if it reaches the hub late it is the same command.

/** ≤ 10 s (the ruling): how long one send waits for the hub's answer */
export const SEND_ANSWER_MS = 8_000;

/** `p`, or `{ ok: false, error: { kind: 'network' } }` when it has not settled after `ms` (the timer is cleared on settle). */
export function answerWithin<T>(p: Promise<HubResult<T>>, ms: number = SEND_ANSWER_MS): Promise<HubResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const none = new Promise<HubResult<T>>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: { kind: 'network' } }), ms);
  });
  return Promise.race([p, none]).finally(() => clearTimeout(timer));
}
