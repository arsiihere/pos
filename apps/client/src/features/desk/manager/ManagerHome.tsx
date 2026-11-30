import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { Chip, Ico, Money, Num, Rs, Tm, off } from '../parts';
import { DtText, TText, dt, type DeskKey } from '../i18n';
import { clockText } from '../format';
import type { DeskIcon } from '../icons.gen';
import { RELEASE_REASONS, type MachineRow, type ManagerData, type ManagerRequest, type ReleaseReason, type TodayView } from '../data/manager-types';
import { blockers } from './day-check';
import { dayLabel, LoadFailed, MgrRoot } from './parts';
import { useLiveReload, type ReportProps } from './TodaySoFar';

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
}

export interface ManagerHomeProps {
  data: ManagerData;
  online: boolean;
  now: () => number;
  utcOffsetMs: number;
  requests: ManagerRequest[];
  can: ManagerCan;
  dayOpen: 'open' | 'closed' | 'unknown';
  onNavigate: (path: string) => void;
  /** Start day (close-business-day holders while no day is open) */
  startDay?: ReactNode;
  /**
   * ⚠️ 05 v1.0.47 QA-28 (F25): this device's 05a access is `everyone` (a shared kiosk): money is approved on one's own
   * phone. On a listed device (the manager's own phone) the requests are answered here: `answerPath` opens them.
   */
  shared?: boolean;
  answerPath?: string;
  /** ⚠️ 05 v1.0.49 QC-3: the person may release a card machine (close-shift-for-others) — the Card machines card */
  release?: boolean;
  /** ⚠️ 05 v1.0.47 QA-29 (F12): live bill frames */
  live?: ReportProps['live'];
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
  // ⚠️ 05 v1.0.49 QC-3: the card machines and the bill each one holds
  const [machines, setMachines] = useState<MachineRow[] | null>(null);
  const [releasing, setReleasing] = useState<string | null>(null);
  // ⚠️ 05 v1.0.50 QD-1 (R3-Q1 1): Release never applies on one tap — the machine whose release waits for its reason
  const [confirm, setConfirm] = useState<MachineRow | null>(null);
  const releaseOn = p.release === true && data.cardMachines !== undefined;
  const loadMachines = useCallback(async () => {
    if (!releaseOn) return;
    const r = await data.cardMachines!();
    if (r.ok) setMachines(r.data);
  }, [data, releaseOn]);
  const load = useCallback(async () => {
    void loadMachines();
    // ⚠️ 05 v1.0.47 QA-29 (F19): the Money trail badge = today's trail rows (the trail's own read), not the discounts
    const [x, c, v, tr] = await Promise.all([data.today(), data.dayCheck(), data.toVerify('unverified'), trailOn ? data.moneyTrail() : Promise.resolve(null)]);
    setFailed(!x.ok);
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

  const d = today === null ? '' : dayLabel(today.business_date);
  const openShifts = today?.shifts.filter((s) => s.open).length ?? 0;
  const tools: Tool[] = [
    { on: p.can.today, path: '/reports', icon: 'chart', title: dt('mgr.today'), sub: dt('mgr.today_sub'), chip: null },
    { on: p.can.trail, path: '/trail', icon: 'trail', title: dt('mgr.trail'), sub: dt('mgr.trail_sub'), chip: nTrail === null ? null : <Chip tone="brand"><Num>{nTrail}</Num></Chip> },
    {
      on: p.can.shifts,
      path: '/day-close',
      icon: 'user',
      title: dt('mgr.shifts'),
      sub: <DtText k="mgr.shifts_sub" v={{ n: <Num>{openShifts}</Num> }} />,
      chip: openShifts > 0 ? <Chip tone="warn"><DtText k="mgr.open_n" v={{ n: <Num>{openShifts}</Num> }} /></Chip> : null,
    },
    { on: p.can.days, path: '/days', icon: 'cal', title: dt('mgr.days'), sub: dt('mgr.days_sub'), chip: null },
    { on: p.can.verify, path: '/to-verify', icon: 'qr', title: dt('mgr.verify'), sub: dt('mgr.verify_sub'), chip: nVerify !== null && nVerify > 0 ? <Chip tone="warn"><Num>{nVerify}</Num></Chip> : null },
    { on: p.can.audit, path: '/audit', icon: 'list', title: dt('mgr.audit'), sub: null, chip: null },
    { on: p.can.devices, path: '/devices', icon: 'tablet', title: dt('mgr.devices'), sub: null, chip: null },
    { on: p.can.test, path: '/test-alert', icon: 'bell', title: t('alerts.nav.test'), sub: null, chip: null },
  ];

  const kpis = today !== null && (
    <div className="dk-grid4">
      <div className="dk-kpi">
        <small>{dt('today.net')}</small>
        <Money m={today.net_minor} />
        <span className="sub">
          {dt('today.bills')} <Num>{today.bills}</Num>
        </span>
      </div>
      <div className="dk-kpi">
        <small>{dt('shift.card')}</small>
        <Money m={today.card_minor} />
      </div>
      <div className="dk-kpi">
        <small>{dt('today.open')}</small>
        <Money m={today.open.due_minor} />
        <span className="sub">
          <DtText k="mgr.bills_n" v={{ n: <Num>{today.open.rows.length}</Num> }} />
        </span>
      </div>
      <div className="dk-kpi">
        <small>{dt('today.disc')}</small>
        <Money m={today.discounts.value_minor} />
        <span className="sub">
          <Num>{today.discounts.count}</Num> · {dt('today.see_trail')}
        </span>
      </div>
    </div>
  );
  // F25: only a listed device (not a shared kiosk) answers here
  const answerPath = p.shared === false ? p.answerPath : undefined;
  const reqs = p.requests.length > 0 && (
    <div className="dk-card">
      <h2>
        <Ico n="shield" />
        {dt('appr.title')}
        <span className="tk-chip tk-chip--brand num">{p.requests.length}</span>
      </h2>
      {p.requests.map((r) => (
        <div key={r.alert_id} className="dk-kv">
          <span>
            {typeof r.title === 'string' ? (
              r.title
            ) : r.title.k === 'appr.discount' ? (
              <DtText k="appr.discount" v={{ n: <DtText k="bill.table" v={{ n: <Num>{r.title.table}</Num> }} /> }} />
            ) : (
              dt('appr.variance', { n: r.title.name })
            )}
            {r.reason !== null && ` · ${r.reason in REASON_TEXT ? dt(r.reason as DeskKey) : r.reason}`}
          </span>
          <small>
            ·{' '}
            {r.pct !== null && (
              <>
                <DtText k="req.total_pct" v={{ p: <Num>{r.pct.p}</Num>, n: <Rs m={r.pct.total_minor} /> }} /> ·{' '}
              </>
            )}
            {r.who !== null && <>{r.who} · </>}
            <Tm>{clockText(r.at, p.utcOffsetMs)}</Tm>
          </small>
          {r.amount_minor !== null && <Money m={r.amount_minor} />}
        </div>
      ))}
      {answerPath === undefined ? (
        <div className="tk-hint">
          <Ico n="phone" cls="ico ico--sm" />
          {dt('mgr.answer_phone')}
        </div>
      ) : (
        <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" onClick={() => p.onNavigate(answerPath)}>
          <Ico n="shield" />
          {dt('close.fix.answer')}
        </button>
      )}
    </div>
  );
  const closeOff = !p.online;
  const zone = (
    <div className="dk-zone">
      <h2>
        <Ico n="lock" />
        {dt('mgr.zone')}
      </h2>
      <p>{dt('mgr.zone_p')}</p>
      <div className="row">
        {nBlock !== null && nBlock > 0 && (
          <span className="tk-chip tk-chip--danger">
            <DtText k="mgr.blockers" v={{ n: <Num>{nBlock}</Num> }} />
          </span>
        )}
        {p.dayOpen === 'closed' && p.startDay !== undefined
          ? p.startDay
          : p.can.close && (
              <button type="button" className="tk-btn tk-btn--lg dk-u3-zonebtn" {...off(closeOff)} onClick={() => !closeOff && p.onNavigate('/day-close')}>
                <Ico n="lock" />
                {dt('mgr.close_day')}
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
            <h1>{dt('mgr.title')}</h1>
            {today !== null && (
              <p>
                <DtText k="today.sub" v={{ d: <Tm>{d}</Tm> }} />
              </p>
            )}
          </div>
        </div>
        {failed && <LoadFailed onRetry={() => void load()} />}
        {kpis}
        <div className="dk-grid3">
          {tools
            .filter((x) => x.on)
            .map((x) => (
              <button key={x.path} type="button" className="dk-tool" onClick={() => p.onNavigate(x.path)}>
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
        {releaseOn && machines !== null && machines.length > 0 && (
          <div className="dk-card" data-machines>
            <h2>
              <Ico n="card" />
              {t('billing.desk.machines')}
            </h2>
            {machines.map((x) => (
              <div key={x.machine_id} className="dk-kv" data-machine={x.machine_id}>
                <span>
                  <b>{x.name}</b>
                  <small>
                    {' · '}
                    {x.held === null ? (
                      t('billing.desk.machines_free')
                    ) : (
                      <TText
                        k="billing.desk.machines_held"
                        v={{ bill: <Num>{x.held.identifier}</Num>, device: x.held.device_name ?? t('billing.desk.card_on_unnamed'), who: x.held.by_staff_name ?? '—', time: <Tm>{clockText(x.held.since, p.utcOffsetMs)}</Tm> }}
                      />
                    )}
                  </small>
                </span>
                {x.held !== null && (
                  <button
                    type="button"
                    className="tk-btn"
                    {...off(!p.online || releasing !== null)}
                    onClick={() => {
                      if (!p.online || releasing !== null || x.held === null || data.releaseCardMachine === undefined) return;
                      setConfirm(x);
                    }}
                  >
                    <Ico n="undo" />
                    {t('billing.desk.machines_release')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <span className="grow" />
        {zone}
      </main>
      {confirm !== null && confirm.held !== null && (
        <ReleaseDialog
          machine={confirm}
          online={p.online}
          utcOffsetMs={p.utcOffsetMs}
          onCancel={() => setConfirm(null)}
          onConfirm={async (why) => {
            const held = confirm.held;
            if (held === null || data.releaseCardMachine === undefined) return;
            setReleasing(confirm.machine_id);
            await data.releaseCardMachine(held.bill_ref, why);
            setReleasing(null);
            setConfirm(null);
            await loadMachines();
          }}
        />
      )}
    </MgrRoot>
  );
}

/** the reason keys a request may carry (desk discount reasons) */
const REASON_TEXT: Record<string, true> = { 'disc.r.regular': true, 'disc.r.staff': true, 'disc.r.owner': true, 'disc.r.complaint': true, 'disc.r.round': true, 'disc.r.other': true };

/**
 * ⚠️ 05 v1.0.50 QD-1 (R3-1 BLOCKER, R3-Q1 1): "Release {machine}?" — which bill, on which device, by whom; why
 * (the counter is dead · the customer left · wrong machine · other + note, one required) — then CancelCardPayment
 * { bill_ref, reason_code, note? } (contract 1). Cancel sends nothing.
 */
function ReleaseDialog(p: { machine: MachineRow; online: boolean; utcOffsetMs: number; onCancel: () => void; onConfirm: (why: { reason_code: ReleaseReason; note?: string }) => Promise<void> }) {
  const [reason, setReason] = useState<ReleaseReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const h = p.machine.held;
  const needNote = reason === 'other' && note.trim() === '';
  const can = reason !== null && !needNote && !busy && p.online;
  return (
    <>
      <div className="tk-scrim" onClick={p.onCancel} />
      <div className="tk-dlg dk-u3-dlg680" role="dialog" aria-modal="true" data-release="">
        <h2>{fill(t('desk.release.title'), { machine: p.machine.name })}</h2>
        {h !== null && (
          <p>
            <TText
              k="billing.desk.machines_held"
              v={{ bill: <Num>{h.identifier}</Num>, device: h.device_name ?? t('billing.desk.card_on_unnamed'), who: h.by_staff_name ?? '—', time: <Tm>{clockText(h.since, p.utcOffsetMs)}</Tm> }}
            />
          </p>
        )}
        <p>{t('desk.release.what')}</p>
        <b>{t('desk.release.why')}</b>
        <div className="dk-reasons dk-reasons--2">
          {RELEASE_REASONS.map((r) => (
            <button key={r} type="button" className={r === reason ? 'is-sel' : ''} aria-pressed={r === reason} onClick={() => setReason(r)}>
              {t(`desk.release.r.${r}` as MessageKey)}
            </button>
          ))}
        </div>
        {reason === 'other' && (
          <div className="dk-fld">
            <label htmlFor="dk-release-note">{t('billing.sheet.note')}</label>
            <div className="dk-in">
              <input id="dk-release-note" className="dk-u3-note" dir="auto" maxLength={200} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
            </div>
          </div>
        )}
        <div className="tk-dlg__acts">
          <button type="button" className="tk-btn tk-btn--lg" onClick={p.onCancel}>
            {dt('common.cancel')}
          </button>
          <button
            type="button"
            className="tk-btn tk-btn--lg tk-btn--danger"
            {...off(!can)}
            onClick={() => {
              if (!can || reason === null) return;
              setBusy(true);
              const n = note.trim();
              void p.onConfirm(reason === 'other' ? { reason_code: reason, note: n } : { reason_code: reason }).finally(() => setBusy(false));
            }}
          >
            <Ico n="undo" />
            {needNote ? t('billing.sheet.write_why') : t('billing.desk.machines_release')}
          </button>
        </div>
      </div>
    </>
  );
}
