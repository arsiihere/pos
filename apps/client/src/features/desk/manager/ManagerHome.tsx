import { useCallback, useEffect, useState, type ReactNode } from "react";
import { t } from "../../../i18n";
import { Chip, Ico, Money, Num, Rs, Tm, off } from "../parts";
import { DtText, dt, type DeskKey } from "../i18n";
import { clockText } from "../format";
import type { DeskIcon } from "../icons.gen";
import { cardAmountText } from "../../alerts/labels";
import { RequestFactsLine } from "../../alerts/request-facts";
import type {
  ManagerData,
  ManagerRequest,
  TodayView,
} from "../data/manager-types";
import { blockers } from "./day-check";
import { DaySub, LoadFailed, MgrRoot, loadFailed } from "./parts";
import { useLiveReload, type ReportProps } from "./TodaySoFar";
import { ReminderLine, type InventoryReminder } from "../../inventory/reminder";

// 05 v1.0.43 DU-21 (frames ManagerHome, ManagerHomeUrdu, ManagerOffline; gen/frames_mgr.py `mgr_home`): work above,
// the end of day apart. Four KPIs (X §6.26 + §6.2 open bills, DG-12), the tools (Today so far · Money trail · Shifts ·
// Closed days · To verify · Activity log, each only with its permission — 05a C-1; Devices and Test alert as before),
// the requests waiting with "approve on your own phone" (the kiosk is shared), and the red End of day zone with the
// day-close blockers counted (G-5) and Close the day… Offline: the banner, the lists "as of", Close the day off (B12).
// While no day is open, Start day (02b v1.0.28 QR2-2) stands where Close the day… is.

export interface ManagerCan {
  today: boolean;
  trail: boolean;
  shifts: boolean;
  days: boolean;
  verify: boolean;
  audit: boolean;
  devices: boolean;
  test: boolean;
  close: boolean;
  /** 13 v1.3 §8 (12r-plan 5.1): `blacklist-customer` on a listed device */
  customers?: boolean;
  /** 12r v0.10 GH-1: Rider trips, while the branch's riders are tracked */
  riders?: boolean;
}

export interface ManagerHomeProps {
  data: ManagerData;
  online: boolean;
  now: () => number;
  utcOffsetMs: number;
  requests: ManagerRequest[];
  can: ManagerCan;
  dayOpen: "open" | "closed" | "unknown";
  onNavigate: (path: string) => void;
  /** Start day (close-business-day holders while no day is open) */
  startDay?: ReactNode;
  /**
   * ⚠️ 05 v1.0.47 QA-28 (F25): this device's 05a access is `everyone` (a shared kiosk): money is approved on one's own
   * phone. On a listed device (the manager's own phone) the requests are answered here: `answerPath` opens them.
   */
  shared?: boolean;
  answerPath?: string;
  /** ⚠️ 05 v1.0.47 QA-29 (F12): live bill frames */
  live?: ReportProps["live"];
  /** ⚠️ 08 v1.4.7 E4-10: yesterday's sheet is still open; absent = no reminder */
  inventory?: InventoryReminder;
  /** 17 v0.4 C-25: the forms' card */
  forms?: ReactNode;
}

interface Tool {
  on: boolean;
  path: string;
  icon: DeskIcon;
  title: string;
  sub: ReactNode;
  chip: ReactNode;
}

export function ManagerHome(p: ManagerHomeProps) {
  const { data } = p;
  const [today, setToday] = useState<TodayView | null>(null);
  const [failed, setFailed] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [nBlock, setNBlock] = useState<number | null>(null);
  const [nVerify, setNVerify] = useState<number | null>(null);
  const [nTrail, setNTrail] = useState<number | null>(null);
  const trailOn = p.can.trail;
  const load = useCallback(async () => {
    // ⚠️ 05 v1.0.47 QA-29 (F19): the Money trail badge = today's trail rows (the trail's own read), not the discounts
    const [x, c, v, tr] = await Promise.all([
      data.today(),
      data.dayCheck(),
      data.toVerify("unverified"),
      trailOn ? data.moneyTrail() : Promise.resolve(null),
    ]);
    setFailed(loadFailed(x)); // ⚠️ 05 v1.0.68 QA11-8: between days is no failure
    if (x.ok) {
      setToday(x.data);
      setAsOf(p.now());
    }
    setNBlock(c.ok ? blockers(c.data) : null);
    setNVerify(v.ok ? v.data.length : null);
    setNTrail(tr !== null && tr.ok ? tr.data.length : null);
  }, [data, p.now, trailOn]);
  useEffect(() => void load(), [load]);
  useLiveReload(p.live, load);

  // ⚠️ 05 v1.0.74 QA16-15 (MINOR): a same-date Day 2 reads "Day 8 Dec · DR-0002 · live" (QA14-21's dayHeader, DaySub)
  const openShifts = today?.shifts.filter((s) => s.open).length ?? 0;
  const tools: Tool[] = [
    {
      on: p.can.today,
      path: "/reports",
      icon: "chart",
      title: dt("mgr.today"),
      sub: dt("mgr.today_sub"),
      chip: null,
    },
    {
      on: p.can.trail,
      path: "/trail",
      icon: "trail",
      title: dt("mgr.trail"),
      sub: dt("mgr.trail_sub"),
      chip:
        nTrail === null ? null : (
          <Chip tone="brand">
            <Num>{nTrail}</Num>
          </Chip>
        ),
    },
    {
      on: p.can.shifts,
      path: "/day-close",
      icon: "user",
      title: dt("mgr.shifts"),
      sub: <DtText k="mgr.shifts_sub" v={{ n: <Num>{openShifts}</Num> }} />,
      chip:
        openShifts > 0 ? (
          <Chip tone="warn">
            <DtText k="mgr.open_n" v={{ n: <Num>{openShifts}</Num> }} />
          </Chip>
        ) : null,
    },
    {
      on: p.can.days,
      path: "/days",
      icon: "cal",
      title: dt("mgr.days"),
      sub: dt("mgr.days_sub"),
      chip: null,
    },
    {
      on: p.can.verify,
      path: "/to-verify",
      icon: "qr",
      title: dt("mgr.verify"),
      sub: dt("mgr.verify_sub"),
      chip:
        nVerify !== null && nVerify > 0 ? (
          <Chip tone="warn">
            <Num>{nVerify}</Num>
          </Chip>
        ) : null,
    },
    {
      on: p.can.riders === true,
      path: "/rider-trips",
      icon: "bike",
      title: t("dl.trips.title"),
      sub: t("dl.trips.tool_sub"),
      chip: null,
    },
    {
      on: p.can.audit,
      path: "/audit",
      icon: "list",
      title: dt("mgr.audit"),
      sub: null,
      chip: null,
    },
    {
      on: p.can.customers === true,
      path: "/customers",
      icon: "user",
      title: t("cust.title"),
      sub: null,
      chip: null,
    },
    {
      on: p.can.devices,
      path: "/devices",
      icon: "tablet",
      title: dt("mgr.devices"),
      sub: null,
      chip: null,
    },
    {
      on: p.can.test,
      path: "/test-alert",
      icon: "bell",
      title: t("alerts.nav.test"),
      sub: null,
      chip: null,
    },
  ];

  const kpis = today !== null && (
    <div className="dk-grid4">
      <div className="dk-kpi">
        <small>{dt("today.net")}</small>
        <Money m={today.net_minor} />
        <span className="sub">
          {dt("today.bills")} <Num>{today.bills}</Num>
        </span>
      </div>
      <div className="dk-kpi">
        <small>{dt("shift.card")}</small>
        <Money m={today.card_minor} />
      </div>
      <div className="dk-kpi">
        <small>{dt("today.open")}</small>
        <Money m={today.open.due_minor} />
        <span className="sub">
          <DtText
            k="mgr.bills_n"
            v={{ n: <Num>{today.open.rows.length}</Num> }}
          />
        </span>
      </div>
      <div className="dk-kpi">
        <small>{dt("today.disc")}</small>
        <Money m={today.discounts.value_minor} />
        <span className="sub">
          <Num>{today.discounts.count}</Num> · {dt("today.see_trail")}
        </span>
      </div>
    </div>
  );
  // F25: only a listed device (not a shared kiosk) answers here
  const answerPath = p.shared === false ? p.answerPath : undefined;
  // ⚠️ 01d v1.3.41 QA26-3: the Requests block is ALWAYS there with a fixed height (its rows scroll inside, like the desk's
  // "Your requests waiting", 05 QA5-11): a request that comes or goes never moves Close the day below it
  const reqs = (
    <div className="dk-card dk-mgr-reqs" data-mgr-requests="">
      <h2>
        <Ico n="shield" />
        {dt("appr.title")}
        {p.requests.length > 0 && (
          <span className="tk-chip tk-chip--brand num">
            {p.requests.length}
          </span>
        )}
      </h2>
      <div className="dk-mgr-reqs__rows">
        {p.requests.length === 0 && (
          <div className="dk-mine__none">{dt("appr.none")}</div>
        )}
        {p.requests.map((r) => (
          <div key={r.alert_id} className="dk-kv" data-req={r.alert_id}>
            <span>
              {typeof r.title === "string" ? (
                r.title
              ) : r.title.k === "appr.discount" ? (
                <DtText
                  k="appr.discount"
                  v={{
                    n: (
                      <DtText
                        k="bill.table"
                        v={{ n: <Num>{r.title.table}</Num> }}
                      />
                    ),
                  }}
                />
              ) : (
                dt("appr.variance", { n: r.title.name })
              )}
              {r.reason !== null &&
                ` · ${r.reason in REASON_TEXT ? dt(r.reason as DeskKey) : r.reason}`}
            </span>
            <small>
              ·{" "}
              {r.pct !== null && (
                <>
                  <DtText
                    k="req.total_pct"
                    v={{
                      p: <Num>{r.pct.p}</Num>,
                      n: <Rs m={r.pct.total_minor} />,
                    }}
                  />{" "}
                  ·{" "}
                </>
              )}
              {r.who !== null && <>{r.who} · </>}
              <Tm>{clockText(r.at, p.utcOffsetMs)}</Tm>
            </small>
            {/* ⚠️ 05 v1.0.65 QA10-3 / QA10-4: the amount and the facts as the phone card and the inbox say them (alerts/request-facts) */}
            {r.kind !== undefined && (
              <RequestFactsLine
                alert_id={r.alert_id}
                kind={r.kind}
                amount_minor={r.amount_minor}
                className="dk-u4-small"
                noReason={r.reason !== null}
              />
            )}
            {r.amount_minor !== null && (
              <span className="num" data-amount="">
                {cardAmountText(
                  r.amount_minor,
                  r.card_key == null ? null : { kind_label_key: r.card_key },
                )}
              </span>
            )}
          </div>
        ))}
      </div>
      {answerPath === undefined ? (
        <div className="tk-hint">
          <Ico n="phone" cls="ico ico--sm" />
          {dt("mgr.answer_phone")}
        </div>
      ) : (
        <button
          type="button"
          className="tk-btn tk-btn--lg tk-btn--primary"
          {...(p.requests.length === 0 ? { disabled: true } : {})}
          onClick={() => p.onNavigate(answerPath)}
        >
          <Ico n="shield" />
          {dt("close.fix.answer")}
        </button>
      )}
    </div>
  );
  const closeOff = !p.online;
  const zone = (
    <div className="dk-zone">
      <h2>
        <Ico n="lock" />
        {dt("mgr.zone")}
      </h2>
      <p>{dt("mgr.zone_p")}</p>
      <div className="row">
        {nBlock !== null && nBlock > 0 && (
          <span className="tk-chip tk-chip--danger">
            <DtText k="mgr.blockers" v={{ n: <Num>{nBlock}</Num> }} />
          </span>
        )}
        {p.can.close && (
          <button
            type="button"
            className="tk-btn tk-btn--lg dk-u3-zonebtn"
            {...off(closeOff)}
            onClick={() => !closeOff && p.onNavigate("/day-close")}
          >
            <Ico n="lock" />
            {dt("mgr.close_day")}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <MgrRoot online={p.online} asOf={asOf} utcOffsetMs={p.utcOffsetMs}>
      <main className="dk-page dk-u3-col">
        <div className="dk-h">
          <div>
            <h1>{dt("mgr.title")}</h1>
            {today !== null && <DaySub v={today} />}
          </div>
        </div>
        {p.dayOpen === "open" && p.inventory !== undefined && (
          <ReminderLine reminder={p.inventory} at="home" />
        )}
        {failed && <LoadFailed onRetry={() => void load()} />}
        {p.forms}
        {kpis}
        <div className="dk-grid3">
          {tools
            .filter((x) => x.on)
            .map((x) => (
              <button
                key={x.path}
                type="button"
                className="dk-tool"
                onClick={() => p.onNavigate(x.path)}
              >
                <span className="ic">
                  <Ico n={x.icon} />
                </span>
                <span>
                  <b>{x.title}</b>
                  <small>{x.sub}</small>
                </span>
                {x.chip}
                <Ico n="fwd" cls="ico flip" />
              </button>
            ))}
        </div>
        {reqs}
        <span className="grow" />
        {/* ⚠️ 05 v1.0.73 QA15 NIT: before the day starts there is no day to end — no red End of day card; Start day
            stands on its own (close-business-day holders) */}
        {p.dayOpen === "closed"
          ? p.startDay !== undefined && <div className="row">{p.startDay}</div>
          : zone}
      </main>
    </MgrRoot>
  );
}

/** the reason keys a request may carry (desk discount reasons) */
const REASON_TEXT: Record<string, true> = {
  "disc.r.regular": true,
  "disc.r.staff": true,
  "disc.r.owner": true,
  "disc.r.complaint": true,
  "disc.r.round": true,
  "disc.r.other": true,
};
