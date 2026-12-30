import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { fill } from "../../i18n/en";
import { Banners } from "./Banner";
import type { AlertRow } from "./store";
import { Ico } from "./ui";
import { MANAGER_REQUEST_KINDS } from "./labels";

// ⚠️ 05 v1.0.51 QE-1 (owner 2026-12-01, R3-16; R3-15): on the cashier desk the alert cards never float over content. A
// one-line strip at the top of the rail (the desk's `[data-alert-strip]` slot, a fixed height that is always there)
// says how many alerts are open and unseen — "2 requests · Open" — and Open shows the same cards in a sheet. An urgent
// one makes the strip red; nothing else moves. The "No one can approve" notice reads in the same line (it no longer
// pushes the desk down when it comes and goes). Manager tools and the phone keep the 01d stack (Banner.tsx).

export function DeskAlertStrip(p: {
  rows: readonly AlertRow[];
  nowMs: number;
  noApprover: boolean;
  onOpen: (row: AlertRow) => void;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  // the slot is the desk's (it mounts with the rail): found after every render, so a desk that mounts later is found
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-alert-strip]");
    if (el !== host) setHost(el);
  });
  // ⚠️ 05 v1.0.52 QA4-11 (R4-11): the number is the OPEN REQUESTS only; other unseen alerts (a notice, a test alert)
  // still open in the sheet ("No new requests · Open"), never counted
  // ⚠️ 05 v1.0.59 QA7-14 (R7-14): the number is the open requests the sheet lists (QA6-19's bell count could name
  // requests this list never shows: "1" with an empty list)
  const n = stripCountRows(p.rows).length;
  const any = p.rows.length;
  const urgent = p.rows.some((r) => r.family === "urgent");
  const strip = (
    <div
      className={`dk-alerts__strip${urgent ? " dk-alerts__strip--urgent" : any > 0 ? " dk-alerts__strip--on" : ""}`}
      data-strip=""
      role="status"
    >
      <Ico name={urgent ? "warn" : "bell"} />
      <span className="dk-alerts__text">
        {/* ⚠️ 05 v1.0.80 QA19-25: no request but other alerts open → "1 new alert · Open"; "No new requests" stands alone */}
        {n === 0
          ? otherText(any)
          : fill(t(n === 1 ? "alerts.strip.one" : "alerts.strip.n"), {
              n: String(n),
            })}
        {p.noApprover && (
          <span className="dk-alerts__noapp">
            {" "}
            · {t("alert.no_approver.card")}
          </span>
        )}
      </span>
      {any > 0 && <span aria-hidden="true">·</span>}
      {any > 0 && (
        <button
          type="button"
          className="tk-btn dk-alerts__open"
          onClick={() => setOpen(true)}
        >
          {t("alerts.open")}
        </button>
      )}
    </div>
  );
  // the sheet goes in the desk too (its `.dk-root .tk-sheet` / `.tk-scrim` styles), else at the page's root
  const sheetHost = host?.closest<HTMLElement>(".dk-root") ?? null;
  const sheet = open && any > 0 && (
    <>
      <div className="tk-scrim" onClick={() => setOpen(false)} />
      <div
        className="tk-sheet dk-alerts__sheet"
        role="dialog"
        aria-modal="true"
        data-strip-sheet=""
      >
        <div className="dk-alerts__head">
          <h2>
            {n === 0
              ? otherText(any)
              : fill(
                  t(n === 1 ? "alerts.strip.one_title" : "alerts.strip.n_title"),
                  { n: String(n) },
                )}
          </h2>
          <button
            type="button"
            className="tk-btn"
            onClick={() => setOpen(false)}
          >
            {t("alerts.strip.close")}
          </button>
        </div>
        <Banners
          banners={p.rows}
          nowMs={p.nowMs}
          lockOnly={false}
          variant="sheet"
          onOpen={(r) => {
            setOpen(false);
            p.onOpen(r);
          }}
          onOpenInbox={() => setOpen(false)}
        />
      </div>
    </>
  );
  return (
    <>
      {host !== null && createPortal(strip, host)}
      {sheet !== false &&
        (sheetHost !== null ? createPortal(sheet, sheetHost) : sheet)}
    </>
  );
}

/** ⚠️ 05 v1.0.80 QA19-25: the strip's line when no request is open — the other open alerts the sheet lists, or "No new requests" */
function otherText(any: number): string {
  if (any === 0) return t("alerts.strip.none");
  return fill(t(any === 1 ? "alerts.strip.other_one" : "alerts.strip.other_n"), { n: String(any) });
}

/**
 * ⚠️ 05 v1.0.52 QA4-11 (R4-11, F5, R3-16): a toast on the cashier desk shows IN the strip's line at the top of the rail
 * (over the strip, for its few seconds) — never over the pay column or the bill; nothing moves. Without a strip (the
 * phone, a desk with no rail) it renders where it is.
 */
export function InStrip({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-alert-strip]");
    if (el !== host) setHost(el);
  });
  return host !== null ? createPortal(<div className="dk-alerts__toast" data-strip-toast="">{children}</div>, host) : <>{children}</>;
}

/**
 * ⚠️ 05 v1.0.52 QA4-11 (R4-11): the strip counts OPEN REQUESTS only — an action or urgent alert, open and unseen. A notice that a request was answered (`request_result`), a running-late
 * FYI or any other info line never counts, so an approval makes the number go DOWN, never up.
 */
/**
 * ⚠️ 05 v1.0.55 QA5-12 (R5-12, R5-47): the strip's and the bell's number is the OPEN MANAGER REQUESTS only — a request
 * kind a manager answers (`MANAGER_REQUEST_KINDS`) that is still open; never a kitchen alert (Running late, Ready, a
 * station or printer alert), a notice or an answered request: 0 once every request is answered.
 */
export function stripCountRows(rows: readonly AlertRow[]): AlertRow[] {
  return rows.filter((r) => r.state === "open" && MANAGER_REQUEST_KINDS.has(r.kind));
}

/**
 * ⚠️ 05 v1.0.58 QA6-19 (R6-19): ONE number for the desk strip and the top bar's bell — the open manager requests
 * (`MANAGER_REQUEST_KINDS`), seen or not (opening the sheet never lowers it; only an answer, a withdrawal or a close
 * does): the ones this device holds (the alert store) and the ones this person may answer now (requests-to-answer,
 * read live), each once. Never a kitchen alert or a notice.
 */
export function requestCount(o: { views: ReadonlyArray<{ alert_id: string; kind: string; state: string; can_answer: boolean }>; rows: readonly AlertRow[] }): number {
  const ids = new Set(stripCountRows(o.rows).map((r) => r.alert_id));
  for (const v of o.views) if (v.can_answer && v.state === "open" && MANAGER_REQUEST_KINDS.has(v.kind)) ids.add(v.alert_id);
  // a request the device holds as open but the hub's list shows answered is not counted
  for (const v of o.views) if (v.state !== "open") ids.delete(v.alert_id);
  return ids.size;
}

/**
 * ⚠️ 05 v1.0.59 QA7-14 (R7-14): the bills the cash desk still has to pay — the orders (takeaway / parking) and seatings
 * (dine in) of its open rows, published by the desk on every read (null: no desk list read yet). A Ready card shows on
 * the desk strip only while its bill is in this set; a paid bill's Ready is on the hand-over list only.
 */
let toPay: ReadonlySet<string> | null = null;
const toPayListeners = new Set<() => void>();
export function setDeskToPay(ids: Iterable<string> | null): void {
  const next = ids === null ? null : new Set(ids);
  if (next !== null && toPay !== null && next.size === toPay.size && [...next].every((x) => toPay!.has(x))) return;
  toPay = next;
  for (const l of toPayListeners) l();
}
export function subscribeDeskToPay(l: () => void): () => void {
  toPayListeners.add(l);
  return () => void toPayListeners.delete(l);
}
export const deskToPay = (): ReadonlySet<string> | null => toPay;
/** ⚠️ 05 v1.0.61 QA8-13: the ONE way an open-bills read becomes the to-pay list (the desk's and the Cash desk tab's) */
export function publishToPay(bills: ReadonlyArray<{ order_id: string | null; seating_id: string | null }>): void {
  setDeskToPay(bills.flatMap((b) => [b.order_id, b.seating_id].filter((x): x is string => x !== null)));
}

/**
 * ⚠️ 05 v1.0.59 QA7-14 (R7-14): the desk strip's list — every open manager request (seen or not: the number is the
 * requests this list shows, never a count with an empty list) and the other open unseen alerts; a Ready card only
 * while its bill is still to pay (`readyToServe`; ⚠️ QA8-13: null = not known yet, none).
 */
export function deskStripRows(rows: readonly AlertRow[], pay: ReadonlySet<string> | null): AlertRow[] {
  return rows.filter((r) => {
    if (r.state !== "open" || r.kind === "no_approver" || r.kind === "request_result") return false;
    if (MANAGER_REQUEST_KINDS.has(r.kind)) return true;
    if (r.seen_by_me) return false;
    return readyToServe(r, pay);
  });
}

/**
 * ⚠️ 05 v1.0.61 QA8-13 (R8-13): THE desk rule for a Ready card, read by the desk strip and the counter's inbox — a
 * `ready_to_serve` card shows only while the desk still has its bill to pay (takeaway / parking order, dine-in
 * seating); with no bill list yet (`null`), none. Every other row passes.
 */
export function readyToServe(r: AlertRow, pay: ReadonlySet<string> | null): boolean {
  if (r.kind !== "ready_to_serve") return true;
  // ⚠️ 01d v1.3.51 FB-3 (QA M-2): heard in the place of the table's order taker, who is not there: nobody else has it, and
  // that table's bill need not be on this person's list
  if (r.for_staff_id != null) return true;
  if (pay === null) return false;
  const tg = r.target ?? null;
  const id = tg === null ? null : tg.type === "order" ? tg.order_id : tg.type === "table" ? tg.seating_id : null;
  return id === null || pay.has(id);
}
