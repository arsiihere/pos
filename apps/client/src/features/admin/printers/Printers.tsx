import { useCallback, useEffect, useRef, useState } from 'react';
import { usePhone } from '../../../app/phone';
import { AppBar } from '../../../components/AppBar';
import { Banner } from '../../../components/Banner';
import { Chip } from '../../../components/Chip';
import { Icon } from '../../../components/Icon';
import { MoreMenu } from '../../../components/MoreMenu';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { HubError } from '../kitchen-screens/api';
import { AdminShell, AdminSignIn, errorText, Toast, useToast } from '../kitchen-screens/KitchenScreens';
import { Glyph } from '../kitchen-screens/StationRow';
import type { BillDevice, ConfigPrinter, PrintConfig, PrintersApi, PrintQueue, PrinterStatus, QueueJob, QueuePrinter, StationOutput } from './api';
import { ArchiveDialog } from './ArchiveDialog';
import { BILL_SECTION_ID, BillPrinters, routeLabel } from './BillPrinters';
import { CancelDialog } from './CancelDialog';
import { OutputEditor } from './OutputEditor';
import { OUTPUTS_SECTION_ID, Outputs } from './Outputs';
import { PrinterDialog } from './PrinterDialog';
import { printerUsers } from './printer-users';
import { jobWhat, Queue } from './Queue';
import { Warnings } from './Warnings';
import { STATUS_KEY, TestPrint, printerErrorText, type TestState } from './TestPrint';

// 03c §3.2, §6.2, §6.4, §6.6, §6.7, §8 (task A2; frames 03c-S01 Printers, PrintersPhone, PrintersUrdu, F01
// PrintersNone, D01–D03): the hub admin "Printers" page at /admin/printers/ (Q-43). Q-54: no timer — print-config and
// print-queue are read together on open, on Reload / Refresh and once after each own command (save, archive, test,
// station output, cancel). Task A3 adds the warnings, Station outputs and Print queue sections.


function connectionText(p: ConfigPrinter): string {
  // LAN / USB, the address and the paper size stay Latin and LTR (handoff PROMPT).
  return `${p.connection.toUpperCase()} · ${p.address} · ${fill(t('printers.paper_mm'), { n: String(p.paper_width_mm) })}`;
}

const STATUS_TONE: Record<PrinterStatus, 'ok' | 'danger' | undefined> = { clean: 'ok', paper_out: 'danger', offline: 'danger', unknown: undefined };

function PrinterCard({
  printer,
  live,
  users,
  test,
  readOnly,
  onTest,
  onEdit,
  onArchive,
}: {
  printer: ConfigPrinter;
  live: QueuePrinter | undefined;
  /** 03c v1.0.37 PQ28-1: printerUsers(...) — stations and bill routes */
  users: readonly string[];
  test: TestState | null;
  /** 00 M89: without manage-devices the card has no actions */
  readOnly: boolean;
  onTest: () => void;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const archived = printer.archived_at !== null;
  const status: PrinterStatus = live?.status ?? printer.last_status ?? 'unknown';
  const bad = !archived && (status === 'paper_out' || status === 'offline');
  // ⚠️ Changed by 03c v1.0.37 (PQ28-1, QA28 #78): was station outputs only ("Used by nothing" on the bill printer)
  const usedBy = users.length === 0 ? t('printers.used_by_nothing') : users.join(', ');
  const [usedBefore, usedAfter] = t('printers.used_by').split('{stations}');
  return (
    <article className={`pos-card pr${archived ? ' pr--off' : bad ? ' pr--bad' : ''}`}>
      <div className="pr__h">
        <span className="pr__ic">
          <Glyph name="printer" />
        </span>
        <div>
          <strong>{printer.name}</strong>
          <span className="mono">{connectionText(printer)}</span>
        </div>
        {archived ? <Chip icon="archive">{t('printers.archived')}</Chip> : <Chip tone={STATUS_TONE[status]}>{t(STATUS_KEY[status])}</Chip>}
      </div>
      <div className="pr__facts">
        {!archived && printer.supports_status === 0 && <span>{t('printers.no_status')}</span>}
        {live !== undefined && live.waiting > 0 && <span>{fill(t('printers.waiting'), { n: String(live.waiting) })}</span>}
        {live !== undefined && live.suspect > 0 && <span>{fill(t('printers.suspect'), { n: String(live.suspect) })}</span>}
        {!archived && live !== undefined && live.waiting > 0 && live.head_error !== null && live.head_error !== 'manager' && <span>{printerErrorText(live.head_error)}</span>}
      </div>
      <div className="pr__facts">
        <span>
          {usedBefore}
          <b>{usedBy}</b>
          {usedAfter}
        </span>
      </div>
      {!archived && printer.connection === 'usb' && <Banner tone="info" icon="info" text={t('printers.usb_note')} />}
      {/* ⚠️ 03c v1.0.17 SL-2 (README P1): the gap left above line 1 is the printer's own; turn on its top-margin reduction */}
      {!archived && (
        <div className="pr__facts">
          <span>{t('printers.top_margin_help')}</span>
        </div>
      )}
      {!archived && !readOnly && (
        <>
          <TestPrint state={test} />
          <div className="pr__acts">
            <button type="button" className={`pos-btn${test?.kind === 'busy' ? ' is-busy' : ''}`} disabled={test?.kind === 'busy'} onClick={onTest}>
              <Glyph name="printer" />
              {t('printers.test')}
            </button>
            <button type="button" className="pos-btn" onClick={onEdit}>
              <Icon name="edit" />
              {t('printers.edit')}
            </button>
            <MoreMenu
              label={fill(t('common.more_for'), { name: printer.name })}
              up
              items={[{ label: t('printers.archive'), icon: 'archive', danger: true, onSelect: onArchive }]}
            />
          </div>
        </>
      )}
    </article>
  );
}

export function PrintersApp({ api }: { api: PrintersApi }) {
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  if (!signedIn) {
    return <AdminSignIn api={api} title={t('printers.title')} chip="printers.sign_in" noAdmins="printers.no_admins" onLoggedIn={() => setSignedIn(true)} />;
  }
  return <Printers api={api} onSignedOut={() => setSignedIn(false)} />;
}

type Open =
  | { kind: 'add' }
  | { kind: 'edit'; printer: ConfigPrinter }
  | { kind: 'archive'; printer: ConfigPrinter }
  | { kind: 'output'; output: StationOutput }
  | { kind: 'cancel'; job: QueueJob }
  | null;

function Printers({ api, onSignedOut }: { api: PrintersApi; onSignedOut: () => void }) {
  const phone = usePhone();
  const [config, setConfig] = useState<PrintConfig | null>(null);
  const [queue, setQueue] = useState<PrintQueue | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [tests, setTests] = useState<ReadonlyMap<string, TestState>>(new Map());
  // 00 M89: the stored permissions say no manage-devices, or a read answered 403 PERMISSION_DENIED (lost mid-session).
  const [readOnly, setReadOnly] = useState(() => api.permission('manage-devices') === false);
  const [toast, showToast] = useToast();
  const latest = useRef(0);
  // the devices the Bill printers section read (names for the archive dialog's route list)
  const billDevices = useRef<readonly BillDevice[]>([]);
  // 03c v1.0.37 PQ28-1: the same devices name the bill routes on the printer cards
  const [routeDevices, setRouteDevices] = useState<readonly BillDevice[]>([]);

  const load = useCallback(async () => {
    const request = ++latest.current;
    // ⚠️ Changed by 00 v1.21 (HP-6, QA28 #43): each load re-reads the admin's permissions (a grant shows without a new sign-in)
    const [c, q] = await Promise.all([api.printConfig(), api.printQueue(), api.refreshSession()]);
    if (request !== latest.current) return;
    if ((!c.ok && c.error.kind === 'signed_out') || (!q.ok && q.error.kind === 'signed_out')) {
      onSignedOut();
      return;
    }
    const failed = !c.ok ? c.error : !q.ok ? q.error : null;
    setProblem(failed === null ? null : errorText(failed));
    if (failed?.kind === 'api' && failed.code === 'PERMISSION_DENIED') setReadOnly(true);
    else if (api.permission('manage-devices') !== null) setReadOnly(api.permission('manage-devices') === false);
    if (c.ok) setConfig(c.data);
    if (q.ok) setQueue(q.data);
  }, [api, onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  // A command answer → null when it went through; a signed-out answer leaves the page.
  const settle = (answer: { ok: true } | { ok: false; error: HubError }): HubError | null => {
    void load();
    if (answer.ok) return null;
    if (answer.error.kind === 'signed_out') onSignedOut();
    return answer.error;
  };

  // Edit and Archive start from a fresh print-config read (one read, no timer): the hub has no version on SavePrinter,
  // so a stale card must not bring back a printer another admin archived or overwrite their edit.
  const openFresh = async (printerId: string, kind: 'edit' | 'archive') => {
    const answer = await api.printConfig();
    if (!answer.ok) {
      if (answer.error.kind === 'signed_out') onSignedOut();
      else showToast(errorText(answer.error));
      return;
    }
    setConfig(answer.data);
    const fresh = answer.data.printers.find((p) => p.printer_id === printerId);
    if (fresh === undefined || fresh.archived_at !== null) {
      showToast(t('errors.PRINTER_NOT_FOUND'));
      return;
    }
    setOpen({ kind, printer: fresh });
  };

  // The output editor too starts from a fresh print-config read: SetStationOutput carries no version and sends the whole
  // row, so a stale page must not overwrite another admin's change or bind a printer to a station archived since (Q-18).
  const openFreshOutput = async (stationId: string) => {
    const answer = await api.printConfig();
    if (!answer.ok) {
      if (answer.error.kind === 'signed_out') onSignedOut();
      else showToast(errorText(answer.error));
      return;
    }
    setConfig(answer.data);
    const fresh = answer.data.station_outputs.find((o) => o.station_id === stationId);
    if (fresh === undefined || fresh.archived) {
      showToast(t('errors.STATION_NOT_FOUND'));
      return;
    }
    setOpen({ kind: 'output', output: fresh });
  };

  const runTest = async (printer: ConfigPrinter) => {
    const suspect = queue?.printers.find((p) => p.printer_id === printer.printer_id)?.suspect ?? 0;
    setTests((m) => new Map(m).set(printer.printer_id, { kind: 'busy' }));
    const answer = await api.testPrint(printer.printer_id);
    const state: TestState = answer.ok ? { kind: 'done', result: answer.data, suspect } : { kind: 'refused', error: answer.error };
    setTests((m) => new Map(m).set(printer.printer_id, state));
    settle(answer);
  };

  const signOut = () => {
    void api.logout().then(onSignedOut);
  };

  const cardRouteName = (id: string) =>
    id.startsWith('device:') ? (routeDevices.find((d) => d.device_id === id.slice('device:'.length))?.device_name ?? id.slice('device:'.length)) : routeLabel(id, routeDevices, config?.zones, config?.floors);
  const usersOf = (printerId: string) => printerUsers(printerId, config?.station_outputs ?? [], config?.bill_routes ?? [], cardRouteName);
  const stationName = (stationId: string) => config?.station_outputs.find((o) => o.station_id === stationId)?.name ?? stationId;
  const live = (printerId: string) => queue?.printers.find((p) => p.printer_id === printerId);
  const statusOf = (p: ConfigPrinter): PrinterStatus => live(p.printer_id)?.status ?? p.last_status ?? 'unknown';
  // Phone: problems first (frame PrintersPhone).
  const printers =
    config === null
      ? []
      : phone
        ? [...config.printers].sort((a, b) => Number(['paper_out', 'offline'].includes(statusOf(b))) - Number(['paper_out', 'offline'].includes(statusOf(a))))
        : config.printers;

  return (
    <AdminShell current="printers" adminName={api.adminName()} onSignOut={signOut}>
      <AppBar title={t('printers.title')} phone={phone}>
        <button type="button" className="pos-btn" onClick={() => void load()}>
          <Icon name="reload" />
          {t('admin_stock.reload')}
        </button>
        {!readOnly && config !== null && config.printers.length > 0 && (
          <button type="button" className="pos-btn pos-btn--primary" onClick={() => setOpen({ kind: 'add' })}>
            <Icon name="plus" />
            {t('printers.add')}
          </button>
        )}
      </AppBar>
      {problem !== null && (
        <div className="pos-banners">
          <Banner tone="danger" text={problem} />
        </div>
      )}
      {config !== null && <Warnings config={config} />}
      <main className="pos-content">
        {config === null ? (
          problem === null && <Skeleton lines={4} />
        ) : config.printers.length === 0 ? (
          <div className="pos-card ad-empty">
            <Glyph name="printer" />
            <h2>{t('printers.none_title')}</h2>
            <p>{t('admin.pr.none_hint')}</p>
            {!readOnly && (
              <button type="button" className="pos-btn" onClick={() => setOpen({ kind: 'add' })}>
                <Icon name="plus" />
                {t('printers.add')}
              </button>
            )}
          </div>
        ) : (
          <>
            <section className="ad-stack">
              <div className="ad-sec__h">
                <div>
                  <h2>{t('printers.title')}</h2>
                  <p>{t('printers.section_help')}</p>
                </div>
              </div>
              <div className={phone ? 'ad-stack' : 'ad-grid2'}>
                {printers.map((p) => (
                  <PrinterCard
                    key={p.printer_id}
                    printer={p}
                    live={live(p.printer_id)}
                    users={usersOf(p.printer_id)}
                    test={tests.get(p.printer_id) ?? null}
                    readOnly={readOnly}
                    onTest={() => void runTest(p)}
                    onEdit={() => void openFresh(p.printer_id, 'edit')}
                    onArchive={() => void openFresh(p.printer_id, 'archive')}
                  />
                ))}
              </div>
            </section>
            <Outputs outputs={config.station_outputs} printers={config.printers} onEdit={readOnly ? undefined : (output) => void openFreshOutput(output.station_id)} />
            <BillPrinters
              routes={config.bill_routes}
              printers={config.printers}
              zones={config.zones}
              floors={config.floors}
              readOnly={readOnly}
              loadDevices={async () => {
                const answer = await api.devices();
                if (!answer.ok || !Array.isArray(answer.data?.devices)) return null;
                billDevices.current = answer.data.devices;
                setRouteDevices(answer.data.devices);
                return answer.data.devices;
              }}
              save={async (payload, commandId) => settle(await api.setBillRoute(payload, commandId))}
            />
          </>
        )}
        {queue !== null && (config === null || config.printers.length > 0 || queue.jobs.length > 0) && (
          <Queue queue={queue} config={config} onRefresh={() => void load()} onCancel={readOnly ? undefined : (job) => setOpen({ kind: 'cancel', job })} />
        )}
      </main>
      {(open?.kind === 'add' || open?.kind === 'edit') && (
        <PrinterDialog
          printer={open.kind === 'edit' ? open.printer : null}
          save={async (payload, commandId) => settle(await api.savePrinter(payload, commandId))}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'archive' && (
        <ArchiveDialog
          printer={open.printer}
          stationName={stationName}
          routeName={(id) => routeLabel(id, billDevices.current, config?.zones, config?.floors)}
          archive={async (commandId) => {
            const p = open.printer;
            return settle(
              await api.savePrinter(
                { printer_id: p.printer_id, name: p.name, connection: p.connection, address: p.address, paper_width_mm: p.paper_width_mm, archived: true },
                commandId,
              ),
            );
          }}
          onClose={() => setOpen(null)}
          onGoOutputs={() => {
            setOpen(null);
            document.getElementById(OUTPUTS_SECTION_ID)?.scrollIntoView();
          }}
          onGoBillPrinters={() => {
            setOpen(null);
            document.getElementById(BILL_SECTION_ID)?.scrollIntoView();
          }}
        />
      )}
      {open?.kind === 'output' && config !== null && (
        <OutputEditor
          output={open.output}
          printers={config.printers.filter((p) => p.archived_at === null)}
          save={async (payload, commandId) => settle(await api.setStationOutput(payload, commandId))}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'cancel' && (
        <CancelDialog
          what={jobWhat(config, open.job)}
          cancel={async () => settle(await api.cancelJob(open.job.job_id))}
          onClose={(refusal) => {
            setOpen(null);
            if (refusal !== null) showToast(refusal);
          }}
        />
      )}
      <Toast text={toast} />
    </AdminShell>
  );
}

