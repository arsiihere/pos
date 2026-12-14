/**
 * ⚠️ 05 v1.0.90 IQ25-2 (lead, QA25 integration): the newest-started read wins. The desk reads the open-bills list
 * again on every live frame; on a busy hub (200 rows) a read started before a change could come back after the read
 * started after it, and paint the old row over the new one (a pay-later token kept "Pay later · being made" for 15 s
 * after its check bill printed, CI kiosk 5/6). A read that started before the last applied one is dropped.
 */
export interface LatestRead {
  /** call when a read starts; pass the ticket to `fresh` when it answers */
  start(): number;
  /** true when this read's answer may be applied (no later-started read has been applied yet) */
  fresh(ticket: number): boolean;
}

export function latestRead(): LatestRead {
  let started = 0;
  let applied = 0;
  return {
    start: () => ++started,
    fresh(ticket) {
      if (ticket < applied) return false;
      applied = ticket;
      return true;
    },
  };
}
