// 12 v1.5 §8 "permit answer at once" (owner 2026-12-20): StaffApp's alert socket hands every 01d `alert_closed` frame's
// id here (the hub sends it to the requester's staff sockets, 01d §6.2 step (10)); a requester's wait that is not
// in the alert store (the delivery cash-once permit) listens and reads my-requests at once. Ids only.

type Listener = (alert_id: string) => void;
const listeners = new Set<Listener>();

/** An `alert_closed` frame reached this page. */
export function requestClosed(alert_id: string): void {
  for (const l of [...listeners]) l(alert_id);
}

/** Hear every close on this page; returns the unsubscribe. */
export function onRequestClosed(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
