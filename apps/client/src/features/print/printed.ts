import type { WsServerMessage } from '@pos/events';

// 03c §3.8, §6.9 (03c-C01): the `printed` set of this screen. The catch-up part `kds_printed { order_item_ids }`
// replaces it (every (re)connect sends one; a catch-up without the part = nothing printed here), and each
// `printed_lines { order_item_ids }` frame adds to it. `apply` answers whether the set changed, so the caller calls
// notifySlots() only then.

export interface PrintedSet {
  has(order_item_id: string): boolean;
  /** ⚠️ 03c v1.0.22 PQ10-2: the printer a line's ticket is waiting on ("Not printed · <printer>"), else null */
  notPrintedOn(order_item_id: string): string | null;
  /** ⚠️ 03c v1.0.28 PQ16-1 (QA16-26): the station prints its tickets (the catch-up's `printing`; a Pass only) */
  prints(station_id: string): boolean;
  /** ⚠️ 03b v1.0.32 KQ17-2 (QA17-3): the station prints with no screen output (the catch-up's `printer_only`; a Pass only) */
  printerOnly(station_id: string): boolean;
  /** ⚠️ 03c v1.0.30 PQ18-15 (QA18-15): the line's ticket will never print — its job was cancelled, done on a screen */
  noTicket(order_item_id: string): boolean;
  /** ⚠️ 03b v1.0.34 KQ19-23 (QA19-23): how many `printed_lines` acks named the line (a reprint's paper counts too) */
  acks(order_item_id: string): number;
  apply(frame: WsServerMessage): boolean;
}

function idsOf(part: unknown): string[] {
  const ids = (part as { order_item_ids?: unknown } | null | undefined)?.order_item_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/** ⚠️ 03c v1.0.28 PQ16-1: the catch-up part's `printing` (station ids) */
function stationsOf(part: unknown, key: 'printing' | 'printer_only' | 'no_ticket' = 'printing'): string[] {
  const ids = (part as Record<string, unknown> | null | undefined)?.[key];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/** ⚠️ 03c v1.0.22 PQ10-2: the catch-up part's `not_printed` (absent from an older hub: none) */
function notPrintedOf(part: unknown): Map<string, string> {
  const groups = (part as { not_printed?: unknown } | null | undefined)?.not_printed;
  const out = new Map<string, string>();
  if (!Array.isArray(groups)) return out;
  for (const g of groups as Array<{ printer_name?: unknown; order_item_ids?: unknown }>) {
    if (typeof g.printer_name !== 'string') continue;
    for (const id of idsOf(g)) out.set(id, g.printer_name);
  }
  return out;
}

export function createPrintedSet(): PrintedSet {
  let printed = new Set<string>();
  // ⚠️ 03c v1.0.22 PQ10-2 (05 v1.0.65 QA10-2, QA10-10): the lines whose ticket did not print, LIVE — set by the catch-up
  // and `not_printed_lines`, cleared line by line by `printed_lines` (the ack)
  let waiting = new Map<string, string>();
  // ⚠️ 03c v1.0.28 PQ16-1: the point's printing stations, from each catch-up (absent: none — a station socket, an older hub)
  let printing = new Set<string>();
  let printerOnly = new Set<string>(); // ⚠️ 03b v1.0.32 KQ17-2
  let none = new Set<string>(); // ⚠️ 03c v1.0.30 PQ18-15
  const acks = new Map<string, number>(); // ⚠️ 03b v1.0.34 KQ19-23
  return {
    prints: (station_id) => printing.has(station_id),
    printerOnly: (station_id) => printerOnly.has(station_id),
    noTicket: (id) => !printed.has(id) && none.has(id),
    has: (id) => printed.has(id),
    acks: (id) => acks.get(id) ?? 0,
    notPrintedOn: (id) => (printed.has(id) ? null : (waiting.get(id) ?? null)),
    apply(frame) {
      if (frame.type === 'catch_up') {
        const next = new Set(idsOf(frame.state['kds_printed']));
        const nextWaiting = notPrintedOf(frame.state['kds_printed']);
        const same = next.size === printed.size && [...next].every((id) => printed.has(id)) && nextWaiting.size === waiting.size && [...nextWaiting].every(([id, p]) => waiting.get(id) === p);
        const nextPrinting = new Set(stationsOf(frame.state['kds_printed']));
        const nextOnly = new Set(stationsOf(frame.state['kds_printed'], 'printer_only'));
        const samePrinting =
          nextPrinting.size === printing.size && [...nextPrinting].every((id) => printing.has(id)) && nextOnly.size === printerOnly.size && [...nextOnly].every((id) => printerOnly.has(id));
        // ⚠️ 03c v1.0.30 PQ18-15: the catch-up's `no_ticket` (absent from an older hub: none)
        const nextNone = new Set(stationsOf(frame.state['kds_printed'], 'no_ticket'));
        const sameNone = nextNone.size === none.size && [...nextNone].every((id) => none.has(id));
        printed = next;
        waiting = nextWaiting;
        printing = nextPrinting;
        printerOnly = nextOnly;
        none = nextNone;
        return !same || !samePrinting || !sameNone;
      }
      if (frame.type === 'printed_lines') {
        const added = frame.order_item_ids.filter((id) => !printed.has(id) || waiting.has(id));
        for (const id of frame.order_item_ids) {
          printed.add(id);
          waiting.delete(id);
          acks.set(id, (acks.get(id) ?? 0) + 1);
        }
        // ⚠️ 03b v1.0.34 KQ19-23: every ack changes the line's tag (a reprint of a printed line too)
        return added.length > 0 || frame.order_item_ids.length > 0;
      }
      // ⚠️ 03c v1.0.30 PQ18-15: the job was cancelled because the lines were done on a screen — no "Not printed · <printer>"
      if (frame.type === 'no_ticket_lines') {
        const changed = frame.order_item_ids.filter((id) => !none.has(id) || waiting.has(id));
        for (const id of frame.order_item_ids) {
          none.add(id);
          waiting.delete(id);
        }
        return changed.length > 0;
      }
      if (frame.type === 'not_printed_lines') {
        const changed = frame.order_item_ids.filter((id) => waiting.get(id) !== frame.printer_name || printed.has(id));
        for (const id of frame.order_item_ids) {
          waiting.set(id, frame.printer_name);
          printed.delete(id); // a reprint that failed: not on paper again until its ack
        }
        return changed.length > 0;
      }
      return false;
    },
  };
}
