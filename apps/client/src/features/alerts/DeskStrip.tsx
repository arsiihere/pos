import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { fill } from "../../i18n/en";
import { Banners } from "./Banner";
import type { AlertRow } from "./store";
import { Ico } from "./ui";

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
  const n = p.rows.length;
  const urgent = p.rows.some((r) => r.family === "urgent");
  const strip = (
    <div
      className={`dk-alerts__strip${urgent ? " dk-alerts__strip--urgent" : n > 0 ? " dk-alerts__strip--on" : ""}`}
      data-strip=""
      role="status"
    >
      <Ico name={urgent ? "warn" : "bell"} />
      <span className="dk-alerts__text">
        {n === 0
          ? t("alerts.strip.none")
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
      {n > 0 && <span aria-hidden="true">·</span>}
      {n > 0 && (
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
  const sheet = open && n > 0 && (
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
            {fill(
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
