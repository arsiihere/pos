import { isValidElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HubError } from '../../api/hub-admin';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { billingErrorKey, paidElsewhereText, refusalName } from '../billing/errors';
import { dt, DtText, TText, type DeskKey } from './i18n';
import { Chip, Ico, Money, Num, off, Rs, Sec, Tm } from './parts';
import { BillRow, Rail, rowKey, shownId, type RailSeg } from './Rail';
import { BillCol, IdleCol } from './BillCol';
import { OpenShiftCard, PayCard, PayCash, PayDone, PayMixed, PayPick, PayQr, walletName, type MethodTotals, type ReceiptState } from './PayCol';
import { createDeskKeys, SCAN_FLUSH_MS, type DeskKeyAction, type DeskMethod, type DeskPhase } from './keymap';
import { clockText, majorOf, minorOf, mmss, money } from './format';
import { dueAt, groupRows, modeOf, openSplit, paidBillMinor, paidOn, partTotals, referenceOk, searchRows, totalsFor, walletModes } from './model';
import type { CardMachine, DeskBill, DeskData, DeskRow, DeskShift, PaymentModeRow, UnsentChoice } from './data/types';
import type { BillClosedBy, BillRef, FiscalStatusView } from '../billing/contracts';
import type { FlowsData } from './data/flows-types';
import { isSplit, SplitLeft, SplitPeople, SplitSheet, wholeAt, wholeBill } from './flows/Split';
import { DiscountSheet, reasonLabel, type DiscountAsk } from './flows/Discount';
import { GiveBackPanel, methodOf, PaidList, PaidPanel, ReopenSheet, ReturnGivePanel, ReturnSheet, type ReturnAsk } from './flows/Paid';
import { asFlowBill, paymentsOf, type FlowPayment } from './data/flows-types';
import { FixCodeDialog, PaymentsList } from './flows/Payments';
import { DrawerDialog, DropSheet, PettySheet, SettleSheet } from './flows/Petty';
import { Dlg, Reasons } from './flows/parts';
import { CHARGE_REMOVE_REASONS } from '@pos/domain';
import { RowTitle } from './Rail';
import type { MyWaiting, PettyPayload, DrawerReason } from './data/flows-types';
import type { DeskTodayRow } from './data/types';
import './styles';
import './flows/styles';
import './devices/styles';

// 05 v1.0.43 DU-1 – DU-14, DU-27 (frames Main = DeskPayCash, DeskHome, DeskBill, DeskPayCash*, DeskPaid, DeskPrintFailed,
// DeskPayCard, DeskCardBadCode, DeskCardBusy, DeskBlocked, DeskTotalChanged, DeskRush, DeskSearch, DeskSearchPhone,
// DeskOffline, DeskError, DeskNoShift, DeskNoDay, DeskEmpty, DeskPayQR, DeskServiceCharge, DeskScanOpened, DeskCashDrop,
// DeskCashConfirm, DeskDrawerOther, DeskPaidElsewhere, CardDeclinedCheck, Desk*Urdu): the cash desk — one screen,
// rail · bill · pay, no page change while paying. Every figure is what DeskData returns (the hub; in PHASE 1 the
// fixture for the 05 v1.0.41 fields).

export interface DeskScreenProps {
  data: DeskData;
  /** lane U2: the desk flows (split, discount, paid today, reopen, return, petty, drawer, drop); absent = those actions off */
  flows?: FlowsData;
  online: boolean;
  /** catch-up `stock.business_day` (null = not known yet) */
  dayOpen: boolean | null;
  /** page time (tests pass a clock) */
  now: () => number;
  utcOffsetMs: number;
  /** the device's drawer name ("Counter 1"); ⚠️ 05 v1.0.47 QA-9: null = not known on the client (the hub's shift read
   *  names it: the shift view's `drawer_name`, the 404's `device_name`) */
  drawerName: string | null;
  /** ⚠️ 05 v1.0.48 QB-1: this device's id (the pairing's); a card lock is this device's when its `device_id` is this —
   *  never by name (a device's drawer can read another name). null / absent = not known: the name decides */
  deviceId?: string | null;
  /** the shell's Rush (05a / 02b-TK rush slot) */
  rush?: boolean;
  /** `#/bill?…` opens the desk with this bill picked (01d deep links) */
  openRef?: BillRef | null;
  /** a bill frame on the socket: re-read (BILL_LIST_FRAMES) — the desk subscribes through this */
  subscribeLive?: (onChange: () => void) => () => void;
  onTool?: (tool: 'drawer' | 'petty' | 'shift') => void;
  onAct?: (a: 'split' | 'discount' | 'more', bill: DeskBill) => void;
  /** the waiting count for the shell's Cash desk tab (02b v1.0.37 SH-1) */
  onCount?: (n: number) => void;
  /** ⚠️ 05 v1.0.48 QB-13: "Void them (manager)" — the void request flow for these lines (the route opens it) */
  onVoid?: (lines: Array<{ order_id: string; order_item_id: string; name: string; units: number }>, identifier: string) => void;
  /** the QR image of a static-QR mode (05a / DB-1 `qr.url`) */
  qrImage?: (mode: PaymentModeRow) => ReactNode;
  tablet?: boolean;
}

type Done = { stay?: boolean; method: DeskMethod; wallet?: string | null; paid: number; gave: number | null; change: number; invoiceRef: string; fiscal: string | null; fiscalNotNeeded?: boolean; code: string | null; printed: ReceiptState; at: number; ref: BillRef };
type Dialog =
  | { kind: 'cashok'; gave: number; due: number; change: number }
  | { kind: 'declined' }
  // ⚠️ 05 v1.0.47 QA-23 (F13): the bill is on this device's card machine (the hub's `card_on_machine`, after a reload)
  | { kind: 'charged'; by: string | null; since: number; key: string; identifier: string }
  // ⚠️ 05 v1.0.48 QB-13 (R2-34): Paid on a bill with lines not sent to the kitchen yet
  | { kind: 'unsent'; lines: UnsentLine[] }
  // ⚠️ 05 v1.0.50 QD-1 (R3-Q1 (4)): Paid with a card code on a bill already paid — asked; only "Yes" records the charge
  | { kind: 'stray' }
  | null;
/** ⚠️ 05 v1.0.48 QB-13: a line the hub's `unsent_items` block names */
type UnsentLine = { order_item_id: string; name: string; units: number };
const unsentOf = (d: Record<string, unknown> | undefined): UnsentLine[] =>
  Array.isArray(d?.['lines']) ? (d['lines'] as unknown[]).filter((x): x is UnsentLine => typeof x === 'object' && x !== null && typeof (x as UnsentLine).order_item_id === 'string') : [];
const unsentText = (lines: UnsentLine[]) => fill(t('billing.desk.unsent'), { lines: lines.map((l) => `${l.units} × ${l.name}`).join(', ') });
/** lane U2: the flow sheet / dialog over the desk */
type Flow = { kind: 'split' } | { kind: 'discount' } | { kind: 'reopen' } | { kind: 'return' } | { kind: 'fixcode'; payment: FlowPayment }
  | { kind: 'petty' }
  | { kind: 'settle'; a: { entry_id: string; amount_minor: number; recorded_at: number; name: string } }
  | { kind: 'drawer' }
  | { kind: 'drop' }
  | { kind: 'more' }
  | null;
/** lane U2: a request this desk raised and waits on (the sheet's waiting card) */
type FlowWait = { kind: 'reopen' | 'return' | 'fixcode' | 'petty' | 'settle' | 'drop'; alert_id: string; at: number; fix?: { amount: number; code: string }; sent_to?: string[] } | null;
/** lane U2: a toast of a flow (frames DiscountWaiting dark with Open, DiscountApproved green) */
type FlowToast = { node: ReactNode; tone: 'ok' | 'dark'; btn?: { label: ReactNode; on: () => void } } | null;

/** ⚠️ 05 v1.0.45 DU-35 (05 v1.0.44 DB-39): "Ali paid this at 2:05 PM on Counter 2" — from the refusal's
 *  `by_staff_name` / `at` / `device_name`, else from the closed bill view's `closed_by`; null when neither names all three */
export function paidByText(e: HubError, utcOffsetMs: number, closedBy?: BillClosedBy | null): string | null {
  if (e.kind !== 'api' || e.code !== 'BILL_NOT_OPEN') return null;
  return (
    paidElsewhereText(e.details, utcOffsetMs) ??
    (closedBy ? paidElsewhereText({ by_staff_name: closedBy.by_staff_name, at: closedBy.at, device_name: closedBy.device_name }, utcOffsetMs) : null)
  );
}

/** ⚠️ 05 v1.0.48 QB-12 (R2-2): a refused refund — the credit note is issued (written), only the money is not given back;
 *  never "Not paid — nothing was taken" */
const refundErrText = (e: HubError): ReactNode => {
  const head = t('billing.desk.refund_err_title');
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, { direction: 'out' });
    if (key !== 'errors.UNKNOWN') return `${head} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${head} · ${dt('pay.err.retry')}`;
};

const errText = (e: HubError): ReactNode => {
  // ⚠️ 05 v1.0.43 DU-12: a refusal says why (desk-build's billing error texts, as the bill screen reads them);
  // a lost reply or an unknown code says "try again" (the same command id is resent, never twice)
  if (e.kind === 'api') {
    const key = billingErrorKey(e.code, e.details, { direction: 'in' });
    if (key !== 'errors.UNKNOWN') return `${dt('pay.err.title')} · ${fill(t(key), { name: refusalName(e.details) })}`;
  }
  return `${dt('pay.err.title')} · ${dt('pay.err.retry')}`;
};

/** ⚠️ 05 v1.0.47 QA-20 (F1): the card machine this device last took a card on (a per-device convenience; the hub
 *  checks the id) */
const MACHINE_KEY = 'pos.desk.card_machine';
const readMachine = (): string | null => {
  try {
    return localStorage.getItem(MACHINE_KEY);
  } catch {
    return null;
  }
};
const keepMachine = (id: string) => {
  try {
    localStorage.setItem(MACHINE_KEY, id);
  } catch {
    /* no storage: picked again next time */
  }
};
const isMachineRefusal = (e: HubError) => e.kind === 'api' && (e.code === 'VALIDATION_FAILED' || e.code === 'CONFIG_REFERENCE_INVALID') && e.details['field'] === 'card_machine_id';

const refOf = (r: { bill_id: string | null; seating_id: string | null; order_id: string | null }): BillRef =>
  r.seating_id !== null ? { seating_id: r.seating_id } : r.order_id !== null ? { order_id: r.order_id } : { bill_id: r.bill_id! };

export function DeskScreen(p: DeskScreenProps) {
  const { data } = p;
  const [rows, setRows] = useState<DeskRow[]>([]);
  const [read, setRead] = useState<'loading' | 'ok' | 'error' | 'offline'>('loading');
  const [readAt, setReadAt] = useState<number | null>(null);
  const [modes, setModes] = useState<PaymentModeRow[]>([]);
  // ⚠️ 05 v1.0.47 QA-20 (F1): the branch's card machines (null = not read) and the one this device picked
  const [machines, setMachines] = useState<CardMachine[] | null>(null);
  const [machinePick, setMachinePick] = useState<string | null>(() => readMachine());
  const [shift, setShift] = useState<DeskShift | 'none' | null>(null);
  const [seg, setSeg] = useState<RailSeg>('pay');
  const [q, setQ] = useState('');
  const [selKey, setSelKey] = useState<string | null>(null);
  // the ref the bill was opened with (seating / key / bill): commands on a bill with no id yet send it as it came
  const [openRefState, setOpenRef] = useState<BillRef | null>(null);
  const [bill, setBill] = useState<DeskBill | null>(null);
  // ⚠️ 05 v1.0.48 QB-14 (R2-27): a scanned check bill whose total is not the bill's now; the total changed after the
  // check bill printed (an approved void / discount, a service charge change) — print the new one
  const [checkChanged, setCheckChanged] = useState<{ from: number; to: number } | null>(null);
  const [reprintCheck, setReprintCheck] = useState(false);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [method, setMethod] = useState<DeskMethod | null>(null);
  const [gave, setGave] = useState<number | null>(null);
  const [noteSel, setNoteSel] = useState<'exact' | number | null>(null);
  // ⚠️ 05 v1.0.48 QB-4 (R2-10): the "Customer gave" the cashier said yes to on the panel (change over the biggest note)
  const [bigOk, setBigOk] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [wallet, setWallet] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [err, setErr] = useState<ReactNode | null>(null);
  const [blockPaid, setBlockPaid] = useState(false);
  const [headChip, setHeadChip] = useState<ReactNode | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  // ⚠️ 05 v1.0.47 QA-26 (F34): the mixed-pay panel (first method, its amount, the method of the rest), and the part
  // being taken now (the first method's panel pays `amount`, then the second method's panel is current)
  const [mixed, setMixed] = useState<{ first: DeskMethod; then: DeskMethod; amount: number | null } | null>(null);
  const [part, setPart] = useState<{ amount: number; then: DeskMethod } | null>(null);
  const [lane, setLane] = useState<{ key: string; identifier: string; since: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const laneRef = useRef(lane);
  laneRef.current = lane;
  // ⚠️ 05 v1.0.47 QA-23 (F13): the row keys whose StartCardPayment this desk sent (the marker is the hub's)
  const cardStarted = useRef<Set<string>>(new Set());
  // ⚠️ 05 v1.0.48 QB-1 (R2-3): the row keys whose StartCardPayment the hub took — the lane then follows the hub's lock
  const cardAcked = useRef<Set<string>>(new Set());
  // ⚠️ 05 v1.0.48 QB-1: row key → the card due when the card lane started (what the machine was asked to charge)
  const cardAmount = useRef<Map<string, number>>(new Map());
  // ⚠️ 05 v1.0.50 QD-6: row key → the machine its StartCardPayment named
  const startedOn = useRef<Map<string, string>>(new Map());
  // ⚠️ 05 v1.0.50 QD-1: row keys whose card lane a release closed on this desk (the holder when the device id is not known)
  const releasedKeys = useRef<Set<string>>(new Set());
  // ⚠️ 05 v1.0.50 QD-5 (R3-Q3, R3-22): the open bill's amount moved while its pay panel was open
  const [billChanged, setBillChanged] = useState<{ from: number; to: number } | null>(null);
  // ⚠️ 05 v1.0.48 QB-1 (R2-12): row key → the card price of a bill on a card machine (read once per lock)
  const [cardPrices, setCardPrices] = useState<Record<string, number>>({});
  const cardPriceOf = useRef<Map<string, string>>(new Map());
  const [toast, setToast] = useState<ReactNode | null>(null);
  // lane U4 (DU-26, frame TabletPayAtTable): the tablet pays at the table — bill + a full pay column, no rail
  const [atTable, setAtTable] = useState(false);
  const [scanFlash, setScanFlash] = useState<string | null>(null);
  const [drawerOther, setDrawerOther] = useState<string | null>(null);
  const [showAllRush, setShowAllRush] = useState(false);
  const [floatAmt, setFloatAmt] = useState<number>(500_000);
  const [floatChip, setFloatChip] = useState<'empty' | 5000 | 10000 | 'last' | null>(5000);
  // ⚠️ 05 v1.0.47 QA-9 / QA-29 (F9, F47): what the hub's "no shift" says about this device's drawer — its name and the
  // last counted cash (both optional details of 404 SHIFT_NOT_FOUND); the refusal of OpenShift (409 DRAWER_IN_USE)
  const [noShift, setNoShift] = useState<{ device_name: string | null; last_counted_minor: number | null; held_by?: string | null }>({ device_name: null, last_counted_minor: null });
  const [openErr, setOpenErr] = useState<ReactNode | null>(null);
  const [tick, setTick] = useState(0);
  const [flow, setFlow] = useState<Flow>(null);
  const [flowBusy, setFlowBusy] = useState(false);
  const [flowErr, setFlowErr] = useState<ReactNode | null>(null);
  const [flowToast, setFlowToast] = useState<FlowToast>(null);
  /** row key → when this desk asked a manager (the "Waiting for manager · n′" chip) */
  const [askedAt, setAskedAt] = useState<Record<string, number>>({});
  const approvedSeen = useRef<Set<string>>(new Set());
  // D-2 / DU-16 (build-shots A-14): the hub's rail rows carry no "approved"; this desk follows the 01d answer of its own
  // discount requests (row key → the request) and marks the row approved when the manager said yes
  const discWait = useRef<Map<string, { alert_id: string; ref: BillRef }>>(new Map());
  const approvedKeys = useRef<Set<string>>(new Set());
  const [paidRows, setPaidRows] = useState<DeskTodayRow[] | null>(null);
  const [paidRow, setPaidRow] = useState<DeskTodayRow | null>(null);
  const [flowWait, setFlowWait] = useState<FlowWait>(null);
  const onLive = useRef<() => void>(() => undefined);
  const [people, setPeople] = useState<Array<{ staff_id: string; name: string }> | null>(null);
  const [phonePaid, setPhonePaid] = useState<DeskTodayRow[]>([]);
  // ⚠️ 05 v1.0.47 QA-29 (F23): my requests still waiting (01d my-requests), each with Take back
  const [mine, setMine] = useState<MyWaiting[]>([]);
  const loadMine = useCallback(async () => {
    const r = await p.flows?.myRequests?.();
    if (r?.ok) setMine(r.data);
  }, [p.flows]);
  useEffect(() => void loadMine(), [loadMine]);
  const now = p.now();
  void tick;

  const clock = useCallback((ms: number) => clockText(ms, p.utcOffsetMs), [p.utcOffsetMs]);
  // ⚠️ 05 v1.0.47 QA-9 / QA-23: this device's name — the shift view's drawer device when the hub gives it, else the
  // route's
  const deviceName = (shift !== null && shift !== 'none' ? shift.drawer_name : noShift.device_name) ?? p.drawerName;
  const deviceRef = useRef(deviceName);
  deviceRef.current = deviceName;
  // ⚠️ 05 v1.0.48 QB-1: the hub's holder is the lock's device_id ("the holding device passes")
  const ownIdRef = useRef(p.deviceId ?? null);
  ownIdRef.current = p.deviceId ?? null;
  const isMine = (c: { device_id?: string; device_name: string | null }): boolean => (ownIdRef.current !== null && c.device_id !== undefined ? c.device_id === ownIdRef.current : c.device_name === deviceRef.current);

  // ⚠️ 05 v1.0.48 QB-1 (R2-Q1): "This bill is on Counter 2's card machine since 2:02 PM" — from the bill's lock or a
  // 409 CARD_ON_MACHINE's details
  const lockText = (d: Record<string, unknown>): string => {
    const dev = typeof d['device_name'] === 'string' ? d['device_name'] : '';
    const since = typeof d['since'] === 'number' ? d['since'] : null;
    return fill(t('billing.desk.card_on_other'), { device: dev, time: since === null ? '' : clock(since) });
  };
  // ⚠️ 05 v1.0.50 QD-1 (R3-Q1 (2), (3)): "Released by Imran at 10:21. Don't charge this card." — from the bill view's
  // `card_release` or a 409 CARD_LOCK_LOST's `{ released_by_name, released_at }`
  const releaseLine = (by: unknown, at: unknown): string => {
    const time = typeof at === 'number' ? clock(at) : '';
    return typeof by === 'string' && by !== '' ? fill(t('errors.CARD_LOCK_LOST'), { name: by, time }) : fill(t('billing.desk.card_released_anon'), { time });
  };

  // ---- reads
  const loadRows = useCallback(async () => {
    const r = await data.openBills();
    if (r.ok) {
      setRows(r.data.bills.map((x) => (approvedKeys.current.has(rowKey(x)) ? { ...x, approved: true } : x)));
      setRead('ok');
      setReadAt(r.data.read_at);
    } else setRead(r.error.kind === 'network' ? 'offline' : 'error');
  }, [data]);
  const loadShift = useCallback(async () => {
    const r = await data.shift();
    if (r.ok) {
      setShift(r.data);
      setDrawerOther(r.data.drawer_held_by?.staff_name ?? null);
    } else if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') {
      setShift('none');
      const dn = r.error.details['device_name'];
      const last = r.error.details['last_counted_minor'];
      // ⚠️ 05 v1.0.48 QB-11 (R2-18): `drawer_held_by { staff_name, shift_id } | null` — another shift holds this drawer
      const held = r.error.details['drawer_held_by'] as { staff_name?: unknown } | null | undefined;
      setNoShift({
        device_name: typeof dn === 'string' && dn !== '' ? dn : null,
        last_counted_minor: typeof last === 'number' && last >= 0 ? last : null,
        held_by: held != null && typeof held === 'object' ? (typeof held.staff_name === 'string' ? held.staff_name : '') : null,
      });
      if (typeof last === 'number' && last >= 0) {
        setFloatAmt(last);
        setFloatChip('last');
      }
    }
  }, [data]);
  // ⚠️ 05 v1.0.48 QB-9 (R2-11): the PRA status the footer reads (the hub's, the same as the receipt panel's)
  const [fiscal, setFiscal] = useState<FiscalStatusView | null>(null);
  const loadFiscal = useCallback(async () => {
    const r = await data.fiscalStatus?.();
    if (r?.ok) setFiscal(r.data);
  }, [data]);
  useEffect(() => {
    void loadRows();
    void loadShift();
    void loadFiscal();
    void data.paymentModes().then((r) => r.ok && setModes(r.data));
    void data.cardMachines().then((r) => r.ok && setMachines(r.data));
  }, [data, loadRows, loadShift]);
  useEffect(
    () =>
      p.subscribeLive?.(() => {
        void loadRows();
        onLive.current();
      }) ?? undefined,
    [p.subscribeLive, loadRows],
  );
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // D-2: a discount approved on the manager's phone — the row is back on top with "Approved" and a toast
  useEffect(() => {
    const now2 = rows.filter((r) => r.approved).map((r) => rowKey(r));
    const fresh = rows.filter((r) => r.approved && !approvedSeen.current.has(rowKey(r)));
    approvedSeen.current = new Set(now2);
    for (const r of fresh) {
      void data.bill(refOf(r)).then((b) => {
        if (!b.ok) return;
        const off = b.data.discount?.discount_minor ?? 0;
        showToast({
          node: (
            <>
              <Ico n="check" /> <DtText k="disc.approved" v={{ n: <Rs m={off} />, b: <Num>{shownId(r.identifier)}</Num> }} />
            </>
          ),
          tone: 'ok',
        });
        if (rowKey(r) === selKey) setBill(b.data);
      });
    }
  }, [rows]);

  // ⚠️ 05 v1.0.48 QB-1 (R2-3): "Card machine is with T2" follows the hub — the bill closed (gone from the rows), its
  // card payment added, cancelled or released by a manager (the row's lock gone, once the hub took this desk's start)
  useEffect(() => {
    if (lane === null || read !== 'ok') return;
    const r = rows.find((x) => rowKey(x) === lane.key);
    const c = r?.card_on_machine;
    const ended = r === undefined || (c === null && cardAcked.current.has(lane.key)) || (c != null && !isMine(c));
    if (!ended) return;
    cardStarted.current.delete(lane.key);
    cardAcked.current.delete(lane.key);
    setLane(null);
  }, [rows]);
  // ⚠️ 05 v1.0.48 QB-1 (R2-12): a row on a card machine shows the card price (the hub's card due, one bill read per lock)
  useEffect(() => {
    const cm = modeOf(modes, 'card');
    if (cm === null) return;
    for (const r of rows) {
      const c = r.card_on_machine;
      const key = rowKey(r);
      if (c == null || cardPriceOf.current.get(key) === `${c.since}`) continue;
      cardPriceOf.current.set(key, `${c.since}`);
      void data.bill(refOf(r)).then((b) => {
        const due = b.ok ? dueAt(b.data, cm) : null;
        if (due !== null) setCardPrices((x) => ({ ...x, [key]: due }));
      });
    }
  }, [rows, modes, data]);

  const offline = !p.online || read === 'offline';
  const groups = useMemo(() => groupRows(rows), [rows]);
  const waitingCount = groups.asked.length + groups.manager.length;
  useEffect(() => {
    p.onCount?.(waitingCount);
  }, [waitingCount, p.onCount]);
  const rush = p.rush === true || groups.asked.length >= 12;

  const search = useMemo(() => (q === '' ? null : { q, ...searchRows(rows, q) }), [q, rows]);

  // ---- open a bill
  const resetPay = () => {
    // ⚠️ 05 v1.0.48 QB-8 (R2-9): the method is gone (another bill, paid, back) — so is what the display shows
    data.showPayQr(null);
    data.showPayAmount?.(null);
    setMethod(null);
    setGave(null);
    setNoteSel(null);
    setCode('');
    setReference('');
    setErr(null);
    setBlockPaid(false);
    setHeadChip(null);
    setDialog(null);
    setMixed(null);
    setPart(null);
  };
  const openBill = useCallback(
    async (ref: BillRef, key: string): Promise<DeskBill | null> => {
      const r = await data.bill(ref);
      if (!r.ok) return null;
      setCheckChanged(null);
      setReprintCheck(false);
      setBillChanged(null);
      setSelKey(key);
      setOpenRef(ref);
      setBill(r.data);
      setPaidRow(null);
      setOpenedAt(p.now());
      setDone(null);
      resetPay();
      setQ('');
      // ⚠️ 05 v1.0.47 QA-23 (F13): the bill is on this device's card machine and this page has no card lane for it (a
      // reload): ask first whether the card was charged
      const c = r.data.card_on_machine ?? null;
      if (c !== null && isMine(c) && laneRef.current?.key !== key) {
        cardStarted.current.add(key);
        setDialog({ kind: 'charged', by: c.by_staff_name, since: c.since, key, identifier: r.data.identifier });
      }
      return r.data;
    },
    [data, p],
  );
  /** §6 bill_ref of the open bill: its id once it has one, else the ref it was opened with (a takeaway / parking key
   *  is an `order_id`, never a seating) */
  const refNow = (b: DeskBill): BillRef => (b.bill_id !== null ? { bill_id: b.bill_id } : (openRefState ?? { bill_id: '' }));
  const reread = useCallback(async () => {
    if (bill === null) return;
    const r = await data.bill(refNow(bill));
    if (!r.ok) return;
    // ⚠️ 05 v1.0.50 QD-13 (R3-23): only the bill's own amount moving counts — a payment or a split part closing (here or
    // elsewhere) moves the open remainder, never the paper the table holds
    const paysOf = (b: DeskBill) => b.splits.map((x) => `${x.split_no}:${x.state}:${x.payments.map((y) => y.payment_id).join(',')}`).join('|');
    const sameMoney = paysOf(r.data) === paysOf(bill);
    const moved = r.data.state !== 'closed' && sameMoney && r.data.totals_default.total_minor !== bill.totals_default.total_minor;
    // QB-14: the total moved after the check bill printed — the paper the table holds is out of date
    if (r.data.check_printed_at !== null && moved) setReprintCheck(true);
    // ⚠️ 05 v1.0.50 QD-5 (R3-Q3, R3-22): the open pay panel's amount moved elsewhere (a line added, a void approved) —
    // "The bill changed: Rs 1,810 → Rs 2,564"; the typed amount is kept, the change recomputed
    if (moved && method !== null && done === null && paidRow === null) {
      const mm = modeOf(modes, method, wallet);
      const from = dueAt(bill, mm);
      const to = dueAt(r.data, mm);
      if (from !== null && to !== null && from !== to) setBillChanged((x) => ({ from: x?.from ?? from, to }));
    }
    setBill(r.data);
  }, [bill, data, selKey, openRefState, method, wallet, modes, done, paidRow]);
  // a deep link opens its bill once per ref (the ref object may be new on every render)
  const openKey = p.openRef ? JSON.stringify(p.openRef) : null;
  useEffect(() => {
    if (openKey === null) return;
    const ref = JSON.parse(openKey) as BillRef;
    void openBill(ref, Object.values(ref)[0] as string);
  }, [openKey]);

  // ---- money of the picked bill
  const cashMode = modeOf(modes, 'cash');
  const cardMode = modeOf(modes, 'card');
  const wallets = walletModes(modes);
  const qrMode = modeOf(modes, 'qr', wallet);
  // ⚠️ 05 v1.0.49 QC-1 (R2-15): a part-paid bill says what is left per method, labelled ("Left: Rs 5,100 cash or Rs 6,079
  // card") — the hub's due per mode; a wallet only when its due differs from the card's. Never a bare sum.
  const leftList = ((): Array<{ minor: number; word: string }> | null => {
    if (bill === null || bill.state === 'closed' || done !== null || paidRow !== null || isSplit(bill) || bill.reopen_count > 0) return null;
    if (!bill.splits.some((x) => x.state === 'closed' || x.payments.some((y) => y.direction === 'in'))) return null;
    const out: Array<{ minor: number; word: string }> = [];
    const cash = dueAt(bill, cashMode);
    const card = dueAt(bill, cardMode);
    if (cash !== null) out.push({ minor: cash, word: t('billing.desk.left_cash') });
    if (card !== null) out.push({ minor: card, word: t('billing.desk.left_card') });
    for (const w of wallets) {
      const d = dueAt(bill, w);
      if (d !== null && d !== card) out.push({ minor: d, word: walletName(w) });
    }
    return out.length === 0 ? null : out;
  })();
  const totals: MethodTotals | null =
    bill === null
      ? null
      : {
          cash: { due: dueAt(bill, cashMode), rate: cashMode?.tax_rate_bp ?? null, ...(drawerOther !== null ? { off: dt('drawerof.cash_off') } : {}) },
          card: { due: dueAt(bill, cardMode), rate: cardMode?.tax_rate_bp ?? null },
          qr: wallets.length === 0 ? null : { due: dueAt(bill, qrMode), rate: qrMode?.tax_rate_bp ?? null },
        };
  const methodMode = method === null ? null : modeOf(modes, method, wallet);
  // QA-20 (F1): one machine → that one, sent without asking; more than one → this device's pick (the picker is on
  // screen until there is one); none known → none sent (the hub's one default machine, DB-5)
  // ⚠️ 05 v1.0.50 QD-6 (R3-Q1 (5), contract 4): a machine whose lock is on ANOTHER bill (the open-bills rows'
  // `card_on_machine.card_machine_id`) is busy — shown "Busy · T7 · Counter 2", never picked
  const busyMachines = new Map<string, { identifier: string; device_name: string | null }>();
  for (const r of rows) if (r.card_on_machine?.card_machine_id != null && rowKey(r) !== selKey) busyMachines.set(r.card_on_machine.card_machine_id, { identifier: r.identifier, device_name: r.card_on_machine.device_name });
  const machineId: string | null =
    machines === null || machines.length === 0
      ? null
      : machines.length === 1
        ? machines[0]!.machine_id
        : machinePick !== null && machines.some((x) => x.machine_id === machinePick) && !busyMachines.has(machinePick)
          ? machinePick
          : null;
  const machineAsk = machines !== null && machines.length > 1;
  /** QD-6: "That machine is busy with T7 on Counter 2" (a 409 CARD_MACHINE_BUSY) */
  const busyLine = (d: Record<string, unknown>) => fill(t('errors.CARD_MACHINE_BUSY'), { identifier: shownId(typeof d['identifier'] === 'string' ? d['identifier'] : ''), device: typeof d['device_name'] === 'string' ? d['device_name'] : '' });
  /** QD-6: the machine was busy — this bill's pick goes back to the remembered one (never switched silently) */
  const machineRefused = (mid: string, d: Record<string, unknown>, prev: string | null = null) => {
    const kept = prev ?? readMachine();
    setMachinePick(kept !== mid ? kept : null);
    setErr(busyLine(d));
    void loadRows();
  };
  const pickMachine = (id: string) => {
    if (busyMachines.has(id)) return;
    // the cashier's own pick; it is remembered once the hub took it (QD-6: the default never switches silently)
    setMachinePick(id);
    setErr(null);
    if (method === 'card' && bill !== null && (lane === null || lane.key === selKey)) {
      setLane({ key: selKey ?? '', identifier: bill.identifier, since: lane?.since ?? p.now() });
      startCard(bill, selKey ?? '', id);
    }
  };
  // ⚠️ 05 v1.0.47 QA-10 / QA-23 (F13): the card lane is on the hub — StartCardPayment when it starts on this device's
  // machine, CancelCardPayment when the card was not charged (AddPayment clears it on the hub)
  const startCard = (b: DeskBill, key: string, mid: string | null) => {
    // ⚠️ 05 v1.0.50 QD-6: another machine picked after the start — the start is sent again naming it
    const prev = cardAcked.current.has(key) ? (startedOn.current.get(key) ?? null) : null;
    if (mid === null || (cardStarted.current.has(key) && startedOn.current.get(key) === mid)) return;
    cardStarted.current.add(key);
    startedOn.current.set(key, mid);
    const s = openSplit(b);
    const amt = dueAt(b, cardMode);
    if (amt !== null) cardAmount.current.set(key, amt);
    void data.startCardPayment({ bill_ref: refNow(b), ...(s !== null ? { split_no: s.split_no } : {}), card_machine_id: mid }).then((r) => {
      if (r.ok) {
        cardAcked.current.add(key);
        keepMachine(mid);
        // QD-1: a new start by this device ends the release (the hub's `card_release` goes)
        if (b.card_release != null) {
          releasedKeys.current.delete(key);
          void reread();
        }
      }
      // QB-1: another device's machine holds the bill — say so (the hub's lock), the lane is not this device's
      else if (r.error.kind === 'api' && r.error.code === 'CARD_ON_MACHINE') {
        cardStarted.current.delete(key);
        setLane((l) => (l?.key === key ? null : l));
        setErr(lockText(r.error.details));
        void reread();
      } else if (r.error.kind === 'api' && r.error.code === 'CARD_MACHINE_BUSY') {
        // QD-6: the machine is busy with another bill — the bill stays on the machine it was on (if any), else the lane
        // is not started
        if (prev !== null) startedOn.current.set(key, prev);
        else {
          cardStarted.current.delete(key);
          startedOn.current.delete(key);
          setLane((l) => (l?.key === key ? null : l));
        }
        machineRefused(mid, r.error.details, prev);
      }
    });
  };
  const cancelCard = (b: DeskBill, key: string) => {
    cardAcked.current.delete(key);
    if (!cardStarted.current.delete(key)) return;
    void data.cancelCardPayment({ bill_ref: refNow(b) });
  };
  const fullDue = bill === null || methodMode === null ? 0 : (dueAt(bill, methodMode) ?? 0);
  // QA-26: while a part of a mixed payment is taken, the method's panel takes that part (held to the full due)
  const due = part !== null && part.amount < fullDue ? part.amount : fullDue;
  const rates = [...new Set(modes.map((m) => m.tax_rate_bp).filter((x): x is number => x !== null))].sort((a, b) => b - a);
  const block = bill?.blocks[0]?.reason ?? null;
  const whyKey: DeskKey | null = offline
    ? 'pay.why.offline'
    : shift === 'none'
      ? 'pay.why.shift'
      : block === 'void_pending'
        ? 'pay.why.void'
        : block === 'discount_pending' || (bill?.open_requests.some((r) => r.kind === 'discount') ?? false)
          ? 'pay.why.discount'
          : null;

  const phase: DeskPhase = done !== null ? 'paid' : bill === null ? 'idle' : method === null ? 'bill' : method;
  // ⚠️ 05 v1.0.48 QB-1 (R2-Q1): the open bill is on another device's card machine — Paid is blocked, the panel says whose
  const heldBy = bill?.card_on_machine != null && !isMine(bill.card_on_machine) ? bill.card_on_machine : null;
  const heldText = heldBy === null ? null : lockText({ device_name: heldBy.device_name, since: heldBy.since });
  // ⚠️ 05 v1.0.50 QD-1 (R3-Q1 (2)): this device's card lock on the open bill was released by another device (bill view
  // `card_release`, holder = this device) — the card lane closes, its Paid is refused until a new start. Without this
  // device's id, the bill whose card lane this desk had decides.
  const rel = bill?.card_release ?? null;
  const relKey = selKey ?? '';
  const relMine = rel !== null && (ownIdRef.current !== null ? rel.holder_device_id === ownIdRef.current : releasedKeys.current.has(relKey) || cardStarted.current.has(relKey));
  const releaseText = relMine ? releaseLine(rel.by_staff_name, rel.at) : null;
  useEffect(() => {
    if (releaseText === null) return;
    releasedKeys.current.add(relKey);
    cardStarted.current.delete(relKey);
    cardAcked.current.delete(relKey);
    cardAmount.current.delete(relKey);
    setLane((l) => (l?.key === relKey ? null : l));
    if (method === 'card') {
      setMethod(null);
      setCode('');
      setErr(null);
      data.showPayAmount?.(null);
    }
  }, [releaseText, relKey]);
  // ⚠️ 05 v1.0.50 QD-5 (R3-Q3, R3-5, R3-30): the open bill was paid elsewhere (a frame, the bill closed) — the pay panel
  // closes with "Sana paid this at 10:14 PM"; Paid and Give change are never shown for it
  const paidElsewhere: string | null =
    bill === null || bill.state !== 'closed' || paidRow !== null || done !== null
      ? null
      : ((bill.closed_by ? paidElsewhereText({ by_staff_name: bill.closed_by.by_staff_name, at: bill.closed_by.at, device_name: bill.closed_by.device_name }, p.utcOffsetMs) : null) ?? t('errors.BILL_NOT_OPEN'));
  useEffect(() => {
    if (paidElsewhere === null) return;
    setLane((l) => (l?.key === relKey ? null : l));
    cardStarted.current.delete(relKey);
    cardAcked.current.delete(relKey);
    setMethod(null);
    setGave(null);
    setNoteSel(null);
    setCode('');
    setMixed(null);
    setPart(null);
    setBillChanged(null);
    data.showPayQr(null);
    data.showPayAmount?.(null);
  }, [paidElsewhere !== null, relKey]);
  // ⚠️ 05 v1.0.48 QB-13 (R2-34): the pre-check's lines not sent to the kitchen yet
  // (dine-in and parking only — a paid-first order pays before its food is made and is never asked)
  const unsentAsks = bill !== null && (bill.order_type === 'dine_in' || bill.order_type === 'parking');
  const unsent = unsentAsks ? unsentOf(bill?.blocks.find((x) => x.reason === 'unsent_items')?.details) : [];
  /** Send now (fired in the same close) / Pack them (the money is taken, the lines still fire as "PAID · PACK") */
  const answerUnsent = (choice: UnsentChoice) => {
    setDialog(null);
    void pay({ unsent: choice });
  };
  const voidUnsent = (lines: UnsentLine[]) => {
    setDialog(null);
    if (bill === null) return;
    p.onVoid?.(lines.map((l) => ({ order_id: bill.lines.find((x) => x.order_item_id === l.order_item_id)?.order_id ?? '', ...l })), bill.identifier);
  };

  const pickMethod = (m: DeskMethod) => {
    if (bill === null || offline || p.dayOpen === false) return;
    // ⚠️ 05 v1.0.50 QD-5 (R3-30): a paid bill never shows a pay panel
    if (bill.state === 'closed') return;
    if (m === 'cash' && drawerOther !== null) return;
    setMethod(m);
    setErr(null);
    setBlockPaid(false);
    if (m === 'card' && (lane === null || lane.key === selKey)) {
      setLane({ key: selKey ?? '', identifier: bill.identifier, since: lane?.since ?? p.now() });
      startCard(bill, selKey ?? '', machineId);
    }
    if (m !== 'card' && lane?.key === selKey) {
      setLane(null);
      cancelCard(bill, selKey ?? '');
    }
    if (m === 'qr') {
      const w = wallet ?? wallets[0]?.mode_id ?? null;
      setWallet(w);
      const wm = wallets.find((x) => x.mode_id === w);
      data.showPayAmount?.(null);
      if (wm) data.showPayQr({ bill_ref: refNow(bill), mode_id: wm.mode_id, amount_minor: dueAt(bill, wm) ?? 0 });
    } else {
      data.showPayQr(null);
      // ⚠️ 05 v1.0.48 QB-8 (R2-16): cash and card show the bill and its amount at that method too
      const mm = modeOf(modes, m);
      const amt = mm === null ? null : dueAt(bill, mm);
      if (amt !== null)
        data.showPayAmount?.({
          bill_ref: refNow(bill),
          lines: bill.lines.filter((l) => !l.tags.includes('comp') && l.units > 0).map((l) => ({ name: l.name, qty: l.units, line_minor: l.base_minor })),
          total_minor: amt,
        });
    }
  };

  const pickMethodRef = useRef(pickMethod);
  pickMethodRef.current = pickMethod;

  // ---- lane U2: the flows (split, discount, more, …)
  const actOn = (a: 'split' | 'discount' | 'more') => {
    if (bill === null || offline) return;
    if (p.flows === undefined) return p.onAct?.(a, bill);
    setFlowErr(null);
    if (a === 'split') setFlow({ kind: 'split' });
    if (a === 'discount') setFlow({ kind: 'discount' });
    if (a === 'more') setFlow({ kind: 'more' });
  };
  const showToast = (t: FlowToast, ms = 6000) => {
    setFlowToast(t);
    setTimeout(() => setFlowToast((x) => (x === t ? null : x)), ms);
  };
  // D-2: the bill steps aside into "Waiting for a manager", the next bill opens, a toast offers it back
  const doDiscount = async (a: DiscountAsk) => {
    if (p.flows === undefined || bill === null) return;
    const ref = refNow(bill);
    setFlowBusy(true);
    const r = await data.applyDiscount({ bill_ref: ref, ...a });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    setFlow(null);
    if (!('pending' in r.data)) return void reread();
    const key = selKey ?? '';
    const asked = { ref, key, identifier: bill.identifier };
    discWait.current.set(key, { alert_id: r.data.pending.alert_id, ref });
    void loadMine();
    setAskedAt((x) => ({ ...x, [key]: p.now() }));
    const n = nextRow();
    setBill(null);
    setSelKey(null);
    resetPay();
    if (n !== null) void openBill(refOf(n), rowKey(n));
    void loadRows();
    showToast({
      node: (
        <>
          <Ico n="shield" /> <DtText k="disc.moved" v={{ n: <Num>{shownId(asked.identifier)}</Num> }} />
        </>
      ),
      tone: 'dark',
      btn: { label: dt('disc.open'), on: () => (setFlowToast(null), void openBill(asked.ref, asked.key)) },
    });
  };
  const doSplit = async (payload: Parameters<FlowsData['setSplits']>[0]) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    const r = await p.flows.setSplits(payload);
    setFlowBusy(false);
    if (!r.ok) {
      setErr(errText(r.error));
      return;
    }
    setFlow(null);
    resetPay();
    await reread();
  };
  const split = bill !== null && isSplit(bill);
  const personNo = bill === null ? null : (openSplit(bill)?.split_no ?? null);
  const paidIn = bill === null || split ? [] : paymentsOf(bill).filter((x) => x.direction === 'in' && (openSplit(bill)?.payments as FlowPayment[] | undefined)?.includes(x));
  const splitTop =
    split && bill !== null ? (
      <SplitPeople bill={bill} method={method} dueNow={method === null ? null : due} />
    ) : p.flows !== undefined && paidIn.length > 0 && paidRow === null ? (
      <PaymentsList
        payments={paidIn}
        meId={p.flows.me()?.staff_id ?? null}
        now={now}
        clock={clock}
        onUndo={(x) => void undoPayment(x)}
        onAsk={(x) => void undoPayment(x, 'Asked at the desk')}
        onFix={(x) => (setFlowWait(null), setFlow({ kind: 'fixcode', payment: x }))}
      />
    ) : undefined;
  const splitFoot = split && bill !== null ? <SplitLeft bill={bill} dueNow={method === null ? null : due} onChange={() => setFlow({ kind: 'split' })} /> : undefined;
  // QA-26: the first part of a mixed payment says what comes next
  const partPaid =
    part !== null && due < fullDue ? <TText k="billing.desk.mixed_part_paid" v={{ amount: <Rs m={due} />, method: dt(part.then === 'cash' ? 'pay.cash' : part.then === 'card' ? 'pay.card' : 'pay.qr').toLowerCase() }} /> : undefined;
  const splitPaid =
    partPaid ??
    (split && personNo !== null ? (
      <>
        {dt('pay.paid')} · <DtText k="split.person" v={{ n: <Num>{personNo}</Num> }} />
      </>
    ) : undefined);

  // ---- lane U2: Paid today (DB-11), reopen, return (DB-12)
  const refreshPaid = useCallback(async () => {
    if (p.flows === undefined) return;
    // ⚠️ 05 v1.0.48 QB-11 (R2-19): "Paid · my shift" — only this shift's bills
    const r = await data.billsToday({ state: 'paid', shift: 'mine', ...(q !== '' ? { q } : {}) });
    if (!r.ok) return;
    setPaidRows(r.data.data);
    setPaidRow((x) => (x === null ? null : (r.data.data.find((y) => y.bill_id === x.bill_id) ?? x)));
  }, [data, q, p.flows]);
  useEffect(() => {
    if (seg === 'paid') void refreshPaid();
  }, [seg, q, refreshPaid]);
  // ⚠️ 05 v1.0.50 QD-13 (R3-19): a paid bill's wallet payments — their reference and to-verify state (one read)
  const [paidVerify, setPaidVerify] = useState<Record<string, { reference: string | null; state: 'unverified' | 'flagged' | 'verified' }>>({});
  const openPaid = async (r: DeskTodayRow) => {
    const b = await data.bill({ bill_id: r.bill_id });
    if (!b.ok) return;
    setPaidVerify({});
    const wallet = b.data.splits.some((s) => s.payments.some((x) => x.direction === 'in' && modes.find((m) => m.mode_id === x.mode_id)?.kind === 'static_qr'));
    if (wallet)
      void data.toVerify({ state: 'all' }).then((v) => {
        if (v.ok) setPaidVerify(Object.fromEntries(v.data.data.filter((x) => x.bill_id === r.bill_id).map((x) => [x.payment_id, { reference: x.reference, state: x.state }])));
      });
    setBill(b.data);
    setSelKey(`paid:${r.bill_id}`);
    setPaidRow(r);
    setOpenedAt(p.now());
    setDone(null);
    resetPay();
    setQ('');
  };
  const rereadPaid = async () => {
    if (paidRow === null) return;
    const b = await data.bill({ bill_id: paidRow.bill_id });
    if (b.ok) setBill(b.data);
    await refreshPaid();
  };
  const reprint = async () => {
    const inv = paidRow?.invoices[0];
    if (inv === undefined) return;
    await data.printBillDocument({ doc: 'receipt', ref_id: inv.invoice_id });
    await refreshPaid();
  };
  const raised = (kind: 'reopen' | 'return' | 'petty' | 'settle' | 'drop', alert_id: string, sent_to?: string[]) => {
    setFlowWait({ kind, alert_id, at: p.now(), ...(sent_to !== undefined ? { sent_to } : {}) });
    void loadMine();
  };
  // DU-19: the dock's Petty cash / Open drawer, the drop banner
  const tool = (t: 'drawer' | 'petty' | 'drop' | 'shift') => {
    if (p.flows === undefined || t === 'shift') return p.onTool?.(t === 'drop' ? 'drawer' : t);
    if (offline) return; // DU-27: money actions off, nothing queued
    setFlowErr(null);
    setFlowWait(null);
    if (t === 'drawer') return setFlow({ kind: 'drawer' });
    // ⚠️ 05 v1.0.50 R3-Q4: the dock's Cash to safe — the drop sheet; the manager confirm stays (R7 / DG rows)
    if (t === 'drop') return setFlow({ kind: 'drop' });
    setFlow({ kind: 'petty' });
    if (people === null) void p.flows.people().then((r) => r.ok && setPeople(r.data));
  };
  const doPetty = async (x: PettyPayload) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.recordPettyCash(x);
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    if (r.data.pending !== undefined) return raised(x.kind === 'drop' ? 'drop' : 'petty', r.data.pending.alert_id, r.data.pending.sent_to);
    setFlow(null);
    void loadShift();
  };
  const doSettle = async (x: { entry_id: string; returned_minor: number; spent_minor: number; note?: string }) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.settlePettyAdvance(x);
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    raised('settle', r.data.pending.alert_id);
  };
  const doDrawer = async (reason_code: DrawerReason) => {
    if (p.flows === undefined) return;
    setFlowBusy(true);
    const r = await p.flows.openCashDrawer({ reason_code });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    setFlow(null);
  };
  // DU-18: payments on a part-paid bill — Undo (own cash < 2 min), otherwise a manager (DG-5)
  const curRef = (): BillRef | null => (bill === null ? null : refNow(bill));
  // ⚠️ 05 v1.0.50 QD-2 (R3-2): the hub's RemovePayment requires a `note` with reason `other` (§6.10) — the desk sent
  // `other` with no note (400 VALIDATION_FAILED). It now sends its note: "Undo" (own cash, < 2 min) or "Asked at the
  // desk" (a manager's request) — like the fix-code note, for the trail, never on screen (§ Strings table)
  const undoPayment = async (x: FlowPayment, note: 'Undo' | 'Asked at the desk' = 'Undo') => {
    const r = await data.removePayment({ payment_id: x.payment_id, reason_code: 'other', note });
    if (!r.ok) return setErr(errText(r.error));
    // DG-9: after a removal the amount, cash given and change reset
    setGave(null);
    setNoteSel(null);
    if (r.data.pending !== undefined)
      showToast({
        node: (
          <>
            <Ico n="shield" /> {dt('disc.needs')}
          </>
        ),
        tone: 'dark',
      });
    await reread();
  };
  const doFix = async (x: FlowPayment, code: string) => {
    setFlowBusy(true);
    const r = await data.removePayment({ payment_id: x.payment_id, reason_code: 'other', note: `card code ${x.reference ?? ''} → ${code}` });
    setFlowBusy(false);
    if (!r.ok) return setErr(errText(r.error));
    if (r.data.pending !== undefined) return setFlowWait({ kind: 'fixcode', alert_id: r.data.pending.alert_id, at: p.now(), fix: { amount: x.amount_minor, code } });
    await refix({ amount: x.amount_minor, code });
  };
  /** the card payment taken again with the right code, once the old one is gone */
  const refix = async (fix: { amount: number; code: string }) => {
    const ref = curRef();
    if (ref === null || cardMode === null) return;
    const b = await data.bill(ref);
    if (!b.ok) return;
    const s = openSplit(b.data);
    const dueCard = dueAt(b.data, cardMode) ?? 0;
    if (s === null) return;
    const add = await data.addPayment({ bill_ref: ref, split_no: s.split_no, mode_id: cardMode.mode_id, direction: 'in', amount_minor: Math.min(fix.amount, dueCard), expected_due_minor: dueCard, reference: fix.code });
    if (!add.ok) setErr(errText(add.error));
    setFlow(null);
    await reread();
  };
  const doReopen = async (reason: string, note: string) => {
    if (p.flows === undefined || paidRow === null) return;
    setFlowBusy(true);
    const r = await p.flows.reopenBill({ bill_id: paidRow.bill_id, reason_code: reason, ...(note ? { note } : {}) });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    if ('pending' in r.data) return raised('reopen', r.data.pending.alert_id);
    setFlow(null);
    await rereadPaid();
  };
  const doReturn = async (a: ReturnAsk) => {
    if (p.flows === undefined || paidRow === null) return;
    const inv = paidRow.invoices[0];
    if (inv === undefined) return;
    setFlowBusy(true);
    const r = await p.flows.returnFromInvoice({ invoice_id: inv.invoice_id, ...a });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    raised('return', r.data.pending.alert_id);
  };
  const takeBack = async (alert_id: string) => {
    if (p.flows === undefined) return;
    const r = await p.flows.withdrawRequest(alert_id);
    if (!r.ok) return setErr(errText(r.error));
    if (flowWait?.alert_id === alert_id) setFlowWait(null);
    discWait.current.forEach((w, k) => w.alert_id === alert_id && discWait.current.delete(k));
    await loadMine();
    void loadRows();
  };
  const withdraw = async () => {
    if (p.flows === undefined || flowWait === null) return;
    const r = await p.flows.withdrawRequest(flowWait.alert_id);
    if (r.ok) setFlowWait(null);
  };
  // the manager answered on their phone: re-read (a live frame, or every 5 s while a request waits)
  const checkWait = async () => {
    if (p.flows === undefined || flowWait === null) return;
    const r = await p.flows.request(flowWait.alert_id);
    if (!r.ok || r.data.state === 'pending') return;
    const w = flowWait;
    setFlowWait(null);
    if (r.data.state === 'rejected' || r.data.state === 'withdrawn') return;
    if (w.kind === 'fixcode' && w.fix) return void refix(w.fix);
    setFlow(null);
    if (w.kind === 'petty' || w.kind === 'settle' || w.kind === 'drop') return void loadShift();
    await rereadPaid();
  };
  /** A-14: the answers to this desk's discount requests — yes marks the row approved (a request no longer listed is
   *  answered: the bill's discount with no discount request open says yes) */
  const checkDiscounts = async () => {
    if (p.flows === undefined || discWait.current.size === 0) return;
    let changed = false;
    for (const [key, w] of [...discWait.current]) {
      const r = await p.flows.request(w.alert_id);
      if (!r.ok || r.data.state === 'pending') continue;
      discWait.current.delete(key);
      let yes = r.data.state === 'approved';
      if (r.data.state === 'closed') {
        const b = await data.bill(w.ref);
        yes = b.ok && b.data.discount !== null && !b.data.open_requests.some((x) => x.kind === 'discount');
      }
      if (yes) {
        approvedKeys.current.add(key);
        changed = true;
      }
    }
    if (changed) await loadRows();
  };
  onLive.current = () => {
    void loadMine();
    void loadFiscal();
    // ⚠️ 05 v1.0.47 QA-29 (F22): the open bill is read again — To pay, the tiles and the change follow the hub at once
    if (bill !== null && done === null && !sending) void reread();
    void checkWait();
    void checkDiscounts();
    if (done !== null && done.printed.state === 'ok') void checkReceipt(done.ref);
    if (seg === 'paid') void refreshPaid();
  };
  useEffect(() => {
    // ⚠️ 05 v1.0.47 QA-29 (F38): the lists also follow the hub every 15 s (a frame lost while the socket was down)
    if (tick > 0 && tick % 15 === 0 && !offline) {
      void loadRows();
      if (seg === 'paid') void refreshPaid();
    }
    if (flowWait !== null && tick % 5 === 0) void checkWait();
    if (tick > 0 && tick % 5 === 0) void loadMine();
    if (discWait.current.size > 0 && tick % 5 === 0) void checkDiscounts();
  }, [tick]);
  const giveBack = async (refund: number) => {
    if (bill === null || bill.bill_id === null) return;
    const s = openSplit(bill);
    if (s === null || cashMode === null) return;
    setFlowBusy(true);
    setFlowErr(null);
    const add = await data.addPayment({ bill_ref: { bill_id: bill.bill_id }, split_no: s.split_no, mode_id: cashMode.mode_id, direction: 'out', amount_minor: refund, expected_due_minor: refund });
    if (!add.ok) {
      setFlowBusy(false);
      return setFlowErr(errText(add.error));
    }
    const close = await data.closeSplit({ bill_ref: { bill_id: bill.bill_id }, split_no: s.split_no, expected_total_minor: add.data.totals.as_paid.total_minor });
    setFlowBusy(false);
    if (!close.ok) return setFlowErr(errText(close.error));
    if (paidRow !== null) return void (await rereadPaid());
    // opened from To pay (A-15): the bill is closed again — it leaves the rail
    setBill(null);
    setSelKey(null);
    resetPay();
    await loadRows();
  };
  // ⚠️ 05 v1.0.48 QB-2: the give-back's reference per non-cash refund mode (cleared with each return)
  const [retRefs, setRetRefs] = useState<Record<string, string>>({});
  const giveReturn = async (return_id: string, creditId: string | undefined, refunds: Array<{ mode_id: string; amount_minor: number }>) => {
    if (p.flows === undefined || flowBusy) return;
    const refsOf = Object.fromEntries(refunds.filter((x) => x.mode_id !== 'cash').map((x) => [x.mode_id, (retRefs[x.mode_id] ?? '').trim()]));
    if (Object.values(refsOf).some((x) => x === '')) return;
    setFlowBusy(true);
    setFlowErr(null);
    const r = await p.flows.recordReturnRefund({ return_id, ...(Object.keys(refsOf).length > 0 ? { references: refsOf } : {}) });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(refundErrText(r.error));
    setRetRefs({});
    // ⚠️ 05 v1.0.50 QD-7 (R3-7): §6.22 takes the credit's invoice id — the desk sent its ref (AC1-C…) and got 404
    const credit = creditId ?? r.data.credit_invoice_id;
    if (credit !== undefined) void data.printBillDocument({ doc: 'credit_note', ref_id: credit });
    void loadShift();
    await rereadPaid();
  };
  const fBill = bill === null ? null : asFlowBill(bill);
  // ⚠️ 05 v1.0.48 QB-11 (R2-20; R-Q2): removing the service charge after the check bill printed asks why — the reason
  // the cashier picks is the one sent (never a default "other"); before the check bill it stays one tap
  const [svcAsk, setSvcAsk] = useState<{ reason: string | null; note: string } | null>(null);
  const svcOff = async (o: { reason_code?: string; note?: string } = {}) => {
    if (bill === null) return;
    if (o.reason_code === undefined && bill.check_printed_at !== null) return setSvcAsk({ reason: null, note: '' });
    setSvcAsk(null);
    const r = await data.setServiceCharge({ bill_ref: refNow(bill), on: false, ...o });
    if (!r.ok) return setErr(errText(r.error));
    setToast(null);
    if (r.data.pending !== undefined) {
      void loadMine();
      showToast({
        node: (
          <>
            <Ico n="shield" /> {dt('disc.needs')}
          </>
        ),
        tone: 'dark',
      });
    }
    void reread();
  };
  /** a payment mode's name ("Card", "Easypaisa") from the modes the desk read */
  const modeName = (mode_id: string) => {
    const m = modes.find((x) => x.mode_id === mode_id);
    return m === undefined ? mode_id : m.kind === 'card' ? dt('pay.card') : m.kind === 'cash' ? dt('pay.cash') : walletName(m);
  };
  /** More → Service charge on / off: the same one-tap command as the totals row (DB-6) */
  const toggleService = async () => {
    const ref = curRef();
    if (ref === null || bill === null) return;
    const on = bill.service_charge.removed || bill.service_charge.rate_bp === 0 || totalsFor(bill, 'cash').service_charge_minor === 0;
    if (!on) return void svcOff();
    const r = await data.setServiceCharge({ bill_ref: ref, on });
    if (r.ok) void reread();
  };
  const pendingReturn = fBill?.state === 'closed' ? (fBill.returns.find((x) => !x.refunded) ?? null) : null;
  // DU-17 (build-shots A-15): a reopened bill is open again — from Paid today, or from To pay where the hub lists it
  const reopenedOpen = fBill !== null && fBill.state !== 'closed' && (paidRow !== null || fBill.reopen_count > 0);
  const refundDue = reopenedOpen ? (openSplit(fBill!)?.dues?.cash_refund_due_minor ?? 0) : 0;
  const giveRef = useRef<(() => void) | null>(null);
  giveRef.current =
    flow !== null
      ? null
      : paidRow !== null && pendingReturn !== null
        ? () => void giveReturn(pendingReturn.return_id, pendingReturn.credit_invoice_id, pendingReturn.refunds)
        : refundDue > 0
          ? () => void giveBack(refundDue)
          : null;
  const paidMethod = methodOf(bill?.splits.flatMap((x) => x.payments).find((x) => x.direction === 'in')?.mode_id);

  // DU-3 / D-31: a phone search also lists today's paid bills of that phone (DB-11 `q`)
  const phone = search?.phone ?? null;
  useEffect(() => {
    if (phone === null || p.flows === undefined) return setPhonePaid([]);
    let live = true;
    void data.billsToday({ q: phone, state: 'paid' }).then((r) => live && setPhonePaid(r.ok ? r.data.data : []));
    return () => void (live = false);
  }, [phone, data, p.flows]);
  const searchShown =
    search === null || phone === null || phonePaid.length === 0
      ? search
      : {
          ...search,
          paidToday: (
            <>
              <Sec icon="checkc" count={phonePaid.length} tone="ok">
                {dt('desk.paid_today')}
              </Sec>
              {phonePaid.map((r) => (
                <BillRow
                  key={r.bill_id}
                  r={{ bill_id: r.bill_id, seating_id: null, order_id: null, identifier: r.identifier, order_type: r.order_type, state: 'open', total_default_minor: paidBillMinor(r), paid_minor: 0, due_minor: paidBillMinor(r), open_total_minor: paidBillMinor(r), open_paid_minor: 0, check_printed_at: null, opened_at: r.closed_at ?? now, open_minutes: 0, flagged: false, partly_paid: false, has_open_request: false, asked_at: null, block_reasons: [], phone_last4: r.phone_last4, who_name: r.customer_first_name, place_name: null, ready: false, approved: false }}
                  now={now}
                  sel={paidRow?.bill_id === r.bill_id}
                  quiet
                  extras={{
                    extraChip: (
                      <Chip tone={r.methods[0]?.mode_id === 'cash' ? '' : 'info'} icon={r.methods[0]?.mode_id === 'cash' ? 'cash' : 'card'}>
                        {r.methods[0]?.mode_id === 'cash' ? dt('pay.cash') : r.methods[0]?.mode_id === 'card' ? dt('pay.card') : (r.methods[0]?.name ?? '')}
                        {r.closed_at !== null && <> · {clock(r.closed_at).replace(/ [AP]M$/, '')}</>}
                      </Chip>
                    ),
                  }}
                  onPick={() => void openPaid(r)}
                />
              ))}
            </>
          ),
        };

  // ---- pay
  const nextRow = (): DeskRow | null => [...groups.asked, ...groups.manager].find((r) => rowKey(r) !== selKey) ?? null;
  /** ⚠️ 05 v1.0.48 QB-1 (R2-Q1): the card was charged (a code typed) on a bill already paid / closed — the card money is
   *  recorded and a manager alerted to refund it; never a silent Paid */
  /** ⚠️ 05 v1.0.50 QD-1 (R3-Q1 (4)): what a "Yes, the card was charged" would record — asked only after a Paid with a card
   *  code on a bill already paid, never on a released lock; null = nothing to ask */
  const strayOf = (b: DeskBill): { amount: number; mid: string; code: string } | null => {
    if (method !== 'card' || methodMode === null || !referenceOk(methodMode, code) || releaseText !== null) return null;
    const amount = cardAmount.current.get(selKey ?? '') ?? (openSplit(b) ?? b.splits[0])?.totals.digital.total_minor ?? 0;
    const mid = machineId ?? machines?.[0]?.machine_id ?? null;
    return mid === null || amount <= 0 ? null : { amount, mid, code };
  };
  const [strayAsk, setStrayAsk] = useState<{ amount: number; mid: string; code: string } | null>(null);
  const askStray = (b: DeskBill) => {
    const x = strayOf(b);
    if (x === null) return;
    setStrayAsk(x);
    setDialog({ kind: 'stray' });
  };
  /** RecordStrayCardCharge — sent only from the explicit "Yes, the card was charged" answer (R3-Q1 (4)) */
  const strayCard = async (b: DeskBill, x: { amount: number; mid: string; code: string }): Promise<boolean> => {
    const key = selKey ?? '';
    const amount = x.amount;
    setSending(true);
    const r = await data.recordStrayCardCharge({ bill_ref: b.bill_id !== null ? { bill_id: b.bill_id } : refNow(b), amount_minor: amount, card_machine_id: x.mid, reference: x.code });
    setSending(false);
    if (!r.ok) {
      setErr(errText(r.error));
      return true;
    }
    cardStarted.current.delete(key);
    cardAcked.current.delete(key);
    cardAmount.current.delete(key);
    if (lane?.key === key) setLane(null);
    data.showPayQr(null);
    setBill(null);
    setSelKey(null);
    resetPay();
    showToast(
      {
        node: (
          <>
            <Ico n="shield" /> <TText k="billing.desk.stray_recorded" v={{ amount: <Rs m={amount} /> }} />
          </>
        ),
        tone: 'dark',
      },
      15_000,
    );
    void loadRows();
    void loadShift();
    return true;
  };
  /** ⚠️ 05 v1.0.50 QD-1 (contract 3): 409 CARD_LOCK_LOST — the release line, Paid blocked, the card lane closed */
  const lockLost = (d: Record<string, unknown>) => {
    const key = selKey ?? '';
    releasedKeys.current.add(key);
    cardStarted.current.delete(key);
    cardAcked.current.delete(key);
    setLane((l) => (l?.key === key ? null : l));
    setErr(releaseLine(d['released_by_name'], d['released_at']));
    setBlockPaid(true);
    void reread();
    void loadRows();
  };
  const pay = async (o: { confirmed?: boolean; unsent?: UnsentChoice } = {}) => {
    if (bill === null || methodMode === null || sending) return;
    // QB-1: a Paid that can't go on always says why
    if (heldText !== null) return setErr(heldText);
    // ⚠️ 05 v1.0.50 QD-1: a released lock's Paid is refused here too (the hub answers CARD_LOCK_LOST)
    if (method === 'card' && releaseText !== null) return (setErr(releaseText), setBlockPaid(true));
    if (whyKey !== null) return setErr(dt(whyKey));
    if (blockPaid) return;
    const split = openSplit(bill);
    if (split === null || bill.state === 'closed') {
      const said = bill.closed_by ? paidElsewhereText({ by_staff_name: bill.closed_by.by_staff_name, at: bill.closed_by.at, device_name: bill.closed_by.device_name }, p.utcOffsetMs) : null;
      setErr(said ?? t('errors.BILL_NOT_OPEN'));
      setBlockPaid(true);
      askStray(bill);
      return;
    }
    const ref: BillRef = refNow(bill);
    // QB-13: nothing is taken while lines are not in the kitchen yet — ask first
    if (unsent.length > 0 && o.unsent === undefined) return setDialog({ kind: 'unsent', lines: unsent });
    // ⚠️ 05 v1.0.47 QA-2 (F37): nothing left to pay (a reopened bill whose money already covers it) — Paid closes the
    // split with CloseSplit alone; never an AddPayment of Rs 0 (the hub refuses it)
    const zero = due === 0;
    if (method === 'cash' && !zero && (gave === null || gave < due)) return;
    if (method === 'card' && !zero && !referenceOk(methodMode, code)) return;
    if (method === 'card' && machineAsk && machineId === null) return;
    if (method === 'qr' && reference.trim() === '') return;
    if (method === 'cash' && !zero && !o.confirmed && gave! - due > minorOf(5000)) {
      if (bigOk !== gave) {
        setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
        return;
      }
      o = { ...o, confirmed: true };
    }
    setSending(true);
    setErr(null);
    const add = zero
      ? null
      : await data.addPayment({
          bill_ref: ref,
          split_no: split.split_no,
          mode_id: methodMode.mode_id,
          direction: 'in',
          amount_minor: due,
          expected_due_minor: fullDue,
          ...(method === 'cash' ? { tendered_minor: gave! } : {}),
          ...(method === 'card' ? { reference: code } : method === 'qr' ? { reference } : {}),
          ...(method === 'card' && machineId !== null ? { card_machine_id: machineId } : {}),
          ...(o.confirmed ? { tender_confirmed: true as const } : {}),
          ...(o.unsent !== undefined ? { unsent: o.unsent } : {}),
        });
    if (add !== null && !add.ok) {
      setSending(false);
      const e = add.error;
      if (e.kind === 'api' && e.code === 'TENDER_CONFIRM_REQUIRED') return setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
      // ⚠️ 05 v1.0.48 QB-1: another device's card machine holds this bill
      if (e.kind === 'api' && e.code === 'CARD_ON_MACHINE') {
        setErr(lockText(e.details));
        setBlockPaid(true);
        void reread();
        void loadRows();
        return;
      }
      // ⚠️ 05 v1.0.48 QB-13: the close is refused for lines not sent yet
      if (e.kind === 'api' && e.code === 'BILL_CLOSE_BLOCKED' && e.details['reason'] === 'unsent_items') {
        void reread();
        return setDialog({ kind: 'unsent', lines: unsentOf(e.details) });
      }
      if (e.kind === 'api' && (e.code === 'BILL_DUE_CHANGED' || e.code === 'BILL_TOTAL_CHANGED')) {
        const n = Number(e.details['due_minor'] ?? e.details['total_minor'] ?? 0);
        // DU-32 (A-9): the hub's figure in the neutral text — the hub gives no reason (a void, an added item, …)
        setErr(fill(t('errors.BILL_DUE_CHANGED'), { amount: money(n) }));
        setBlockPaid(true);
        void reread();
        return;
      }
      if (e.kind === 'api' && e.code === 'SHIFT_NOT_OPEN' && e.details['reason'] === 'drawer_of_other') {
        setDrawerOther(String(e.details['staff_name'] ?? ''));
        setMethod(null);
        return;
      }
      // ⚠️ 05 v1.0.50 QD-1 (contract 3): this device's lock was released — nothing recorded, never a stray charge
      if (e.kind === 'api' && e.code === 'CARD_LOCK_LOST') return lockLost(e.details);
      if (e.kind === 'api' && e.code === 'CARD_MACHINE_BUSY' && machineId !== null) return machineRefused(machineId, e.details);
      if (e.kind === 'api' && e.code === 'BILL_NOT_OPEN') {
        // DU-35: who paid it, when, on which device — the refusal's, else the closed bill view's (read again)
        const said = paidByText(e, p.utcOffsetMs);
        setErr(said ?? errText(e));
        if (said === null && bill !== null)
          void data.bill(refNow(bill)).then((r) => {
            const again = r.ok ? paidByText(e, p.utcOffsetMs, r.data.closed_by) : null;
            if (again !== null) setErr(again);
          });
        setBlockPaid(true);
        // QD-1 (R3-Q1 (4)): only the cashier's explicit "Yes, the card was charged" records the card money
        askStray(bill);
        setHeadChip(
          <Chip tone="ok" icon="check">
            <DtText k="done.paid" v={{ n: <Rs m={due} /> }} />
          </Chip>,
        );
        void loadRows();
        return;
      }
      if (e.kind === 'api' && e.code === 'PAYMENT_REFERENCE_INVALID') return;
      if (isMachineRefusal(e)) {
        // QA-20: the machines changed since the desk read them — read them again; "Pick the card machine" only with the
        // picker on screen
        setMachinePick(null);
        const again = await data.cardMachines();
        const list = again.ok ? again.data : [];
        setMachines(list);
        setErr(list.length > 1 ? errText(e) : `${dt('pay.err.title')} · ${dt('pay.err.retry')}`);
        return;
      }
      setErr(errText(e));
      return;
    }
    if (add !== null && method === 'card' && machineId !== null) keepMachine(machineId);
    const changeDue = add === null ? 0 : add.data.change_due_minor;
    if (part !== null && add !== null && due < fullDue) {
      // QA-26: the first part is in; the bill stays open and the second method pays the rest (no close yet)
      const then = part.then;
      setSending(false);
      resetPay();
      data.showPayQr(null);
      if (lane?.key === selKey) setLane(null);
      if (changeDue > 0) {
        setToast(
          <>
            <Ico n="cash" /> {dt('pay.change')} <Rs m={changeDue} />
          </>,
        );
        setTimeout(() => setToast(null), 6000);
      }
      const r = await data.bill(ref);
      if (r.ok) setBill(r.data);
      void loadRows();
      pickMethodRef.current(then);
      return;
    }
    if (method === 'card') cardStarted.current.delete(selKey ?? '');
    const close = await data.closeSplit({ bill_ref: ref, split_no: split.split_no, expected_total_minor: add === null ? split.totals.as_paid.total_minor : add.data.totals.as_paid.total_minor, ...(o.unsent !== undefined ? { unsent: o.unsent } : {}) });
    setSending(false);
    if (!close.ok) {
      const e = close.error;
      if (e.kind === 'api' && e.code === 'CARD_LOCK_LOST') return lockLost(e.details);
      if (e.kind === 'api' && e.code === 'CARD_ON_MACHINE') {
        setErr(lockText(e.details));
        setBlockPaid(true);
        void reread();
        return;
      }
      if (e.kind === 'api' && e.code === 'BILL_CLOSE_BLOCKED' && e.details['reason'] === 'unsent_items') {
        void reread();
        return setDialog({ kind: 'unsent', lines: unsentOf(e.details) });
      }
      setErr(errText(close.error));
      return;
    }
    const c = close.data;
    // lane U2 (DU-15): a split person paid — the bill stays open; the next person's card is current
    if (c.bill_state !== 'closed') {
      resetPay();
      data.showPayQr(null);
      if (lane?.key === selKey) setLane(null);
      void reread();
      void loadRows();
      if (changeDue > 0) {
        setToast(
          <>
            <Ico n="cash" /> {dt('pay.change')} <Rs m={changeDue} />
          </>,
        );
        setTimeout(() => setToast(null), 6000);
      }
      return;
    }
    const closedFiscal = 'empty' in c ? null : null;
    setDone({
      method: method!,
      // ⚠️ 05 v1.0.47 QA-29 (F29): the wallet's app by name ("Easypaisa"), never "QR / wallet"
      wallet: method === 'qr' ? (methodMode.wallet !== null && methodMode.wallet !== undefined ? walletName(methodMode) : methodMode.name) : null,
      paid: due,
      gave: method === 'cash' ? gave : null,
      change: changeDue,
      invoiceRef: 'empty' in c ? '' : c.invoice_ref,
      fiscal: closedFiscal,
      fiscalNotNeeded: !('empty' in c) && (c as { fiscal_state?: string }).fiscal_state === 'not_required',
      code: method === 'card' ? code : method === 'qr' ? reference : null,
      // DU-32 (A-12): the hub's print state — no printer on the route, else printing until a failed job says otherwise
      printed: 'empty' in c ? { state: 'ok' } : c.receipt.printer_name !== null ? { state: 'ok', printer: c.receipt.printer_name } : { state: 'none' },
      at: p.now(),
      ref,
    });
    if (!('empty' in c) && c.receipt.printer_name !== null) void checkReceipt(ref);
    if (lane?.key === selKey) setLane(null);
    data.showPayQr(null);
    void loadRows();
    void loadShift();
  };

  /** DU-32 (A-12): a receipt job that failed (bill view `prints[]`) turns the Paid screen's print line to "didn't print" */
  const checkReceipt = async (ref: BillRef) => {
    const b = await data.bill(ref);
    if (!b.ok) return;
    const job = b.data.prints.filter((x) => x.doc_kind === 'receipt').at(-1);
    if (job === undefined || job.state !== 'failed') return;
    setDone((d) => (d !== null && d.printed.state === 'ok' && d.ref === ref ? { ...d, printed: { state: 'failed', error: job.last_error, printer: job.printer_name } } : d));
  };

  const goNext = () => {
    const n = nextRow();
    setAtTable(false);
    setDone(null);
    setBill(null);
    setSelKey(null);
    resetPay();
    if (n !== null) void openBill(refOf(n), rowKey(n));
  };
  // D-6: exact / card / QR → next bill after 3 s; never by itself while change is due
  useEffect(() => {
    if (done === null || done.change > 0 || done.stay === true) return;
    const id = setTimeout(goNext, 3000);
    return () => clearTimeout(id);
  }, [done]);

  // ---- pad / keys
  const typeGave = (ch: string) => {
    setNoteSel(null);
    setGave((g) => {
      const s = `${g === null ? '' : String(majorOf(g))}${ch}`.replace(/^0+(?=\d)/, '');
      return s.length > 7 ? g : minorOf(Number(s));
    });
  };
  const backGave = () => setGave((g) => (g === null ? null : String(majorOf(g)).length <= 1 ? null : minorOf(Number(String(majorOf(g)).slice(0, -1)))));
  const typeCode = (ch: string) => setCode((c) => (c.length >= 6 ? c : `${c}${ch.toUpperCase()}`));
  const onCashPad = (k: string) => (k === '⌫' ? backGave() : k === '00' ? (typeGave('0'), typeGave('0')) : typeGave(k));
  const onCardPad = (k: string) => (k === '⌫' ? setCode((c) => c.slice(0, -1)) : k === 'A–Z' ? undefined : typeCode(k));

  // ⚠️ 05 v1.0.48 QB-11 (R2-23): the mixed-pay amount — the pad and the keyboard's digits both type it
  const mixedPad = (k: string) =>
    setMixed((x) => {
      if (x === null) return x;
      const s0 = x.amount === null ? '' : String(majorOf(x.amount));
      const s1 = k === '⌫' ? s0.slice(0, -1) : `${s0}${k === '00' ? '00' : k}`.replace(/^0+(?=\d)/, '').slice(0, 7);
      return { ...x, amount: s1 === '' ? null : minorOf(Number(s1)) };
    });
  const mixedNext = () => {
    const x = mixed;
    if (x === null || x.amount === null || totals === null) return;
    const firstDue = x.first === 'qr' ? (totals.qr?.due ?? null) : totals[x.first].due;
    if (firstDue === null || x.amount <= 0 || x.amount >= firstDue) return;
    setMixed(null);
    pickMethod(x.first);
    setPart({ amount: x.amount, then: x.then });
  };
  const keys = useRef(createDeskKeys());
  const act = useRef<(a: DeskKeyAction) => void>(() => undefined);
  act.current = (a) => {
    // R2-23: the mixed-pay panel is up — digits go to its amount (never the search), Backspace, Enter goes on
    if (mixed !== null && method === null) {
      if (a.kind === 'search_type' && /^\d$/.test(a.ch)) return mixedPad(a.ch);
      if (a.kind === 'search_back') return mixedPad('⌫');
      if (a.kind === 'search_open') return mixedNext();
      if (a.kind === 'search_clear') return setMixed(null);
    }
    switch (a.kind) {
      case 'search_type':
        if (seg !== 'paid' || p.flows === undefined) setSeg('pay');
        setQ((x) => (x.length >= 40 ? x : x + a.ch));
        return;
      case 'search_back':
        setQ((x) => x.slice(0, -1));
        return;
      case 'search_clear':
        // ⚠️ 05 v1.0.50 QD-5 (R3-30): Esc on the done screen stops the next bill opening by itself
        if (q === '' && done !== null) return setDone((d) => (d === null ? d : { ...d, stay: true }));
        // ⚠️ 05 v1.0.48 QB-2: Esc with nothing typed closes a paid bill's panel (the give-back too)
        if (q === '' && paidRow !== null) {
          setPaidRow(null);
          setBill(null);
          setSelKey(null);
          setFlowErr(null);
          resetPay();
          return;
        }
        setQ('');
        return;
      case 'search_open': {
        if (q === '' && giveRef.current !== null) return giveRef.current();
        if (seg === 'paid' && p.flows !== undefined) {
          const first = paidRows?.[0];
          if (first) void openPaid(first);
          return;
        }
        const top = search?.hits[0];
        if (top) void openBill(refOf(top), rowKey(top));
        return;
      }
      case 'method':
        pickMethod(a.method);
        return;
      case 'gave_digit':
        typeGave(a.ch);
        return;
      case 'gave_back':
        backGave();
        return;
      case 'code_char':
        typeCode(a.ch);
        return;
      case 'code_back':
        setCode((c) => c.slice(0, -1));
        return;
      case 'ref_char':
        setReference((r) => (r.length >= 60 ? r : r + a.ch));
        return;
      case 'ref_back':
        setReference((r) => r.slice(0, -1));
        return;
      case 'paid':
        void pay();
        return;
      case 'next':
        goNext();
        return;
      case 'split':
      case 'round_off':
        if (bill !== null) actOn(a.kind === 'split' ? 'split' : 'discount');
        return;
      case 'print_again':
        if (paidRow !== null) return void reprint();
        if (done !== null && bill?.splits[0]?.invoice) void data.printBillDocument({ doc: 'receipt', ref_id: bill.splits[0].invoice.invoice_id });
        return;
      case 'scan':
        void data.billByCode(a.code).then(async (r) => {
          if (!r.ok) return;
          setScanFlash(r.data.identifier);
          setTimeout(() => setScanFlash(null), 2000);
          const b = await openBill(r.data.bill_ref, Object.values(r.data.bill_ref)[0] as string);
          // QB-14: the scanned check bill's total is not the bill's now
          const cb = r.data.check_bill;
          if (b !== null && cb != null && b.state !== 'closed' && cb.total_minor !== b.totals_default.total_minor) setCheckChanged({ from: cb.total_minor, to: b.totals_default.total_minor });
        });
        return;
      case 'search_move':
        return;
    }
  };
  // the key clock is the page clock (`now`), the same one a bill's open time is taken from (600 ms lock, D-6)
  const ctxRef = useRef({ phase, openedAt, now: p.now, q });
  ctxRef.current = { phase, openedAt, now: p.now, q };
  const flowRef = useRef<Flow>(flow);
  flowRef.current = flow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // ⚠️ 05 v1.0.47 QA-27 (F35): a key typed into a real text field is that field's — never a desk hotkey or search
      const el = e.target instanceof Element ? e.target : null;
      if (el !== null && el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null) return;
      // lane U2: a flow sheet / dialog owns the keys (its fields type; Esc closes it)
      if (flowRef.current !== null) {
        if (e.key === 'Escape') setFlow(null);
        // ⚠️ 05 v1.0.50 QD-3 (R3-3): Enter presses "Split into n" (the button shows Enter)
        if (e.key === 'Enter' && flowRef.current.kind === 'split' && !(document.activeElement instanceof HTMLButtonElement)) document.querySelector<HTMLButtonElement>('[data-split-go]')?.click();
        return;
      }
      // ⚠️ 05 v1.0.47 QA-29 (F3): a pay dialog owns the keys — Tab stays in it, Enter presses the focused button (the
      // safe one first), Esc closes it; nothing reaches the pay panel behind it
      const dlg = document.querySelector<HTMLElement>('[data-desk-dlg]');
      if (dlg !== null) {
        const btns = [...dlg.querySelectorAll<HTMLButtonElement>('button')];
        if (e.key === 'Escape') setDialog(null);
        else if (e.key === 'Tab' && btns.length > 0) {
          const i = btns.indexOf(document.activeElement as HTMLButtonElement);
          btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length]!.focus();
        } else if (e.key === 'Enter') (btns.includes(document.activeElement as HTMLButtonElement) ? (document.activeElement as HTMLButtonElement) : dlg.querySelector<HTMLButtonElement>('[data-safe]'))?.click();
        e.preventDefault();
        return;
      }
      const c = ctxRef.current;
      const out = keys.current.feed(e.key, c.now(), { phase: c.phase, billOpenedAt: c.openedAt, search: c.q !== '' });
      if (out.length > 0 || e.key === 'P' || e.key === 'p') e.preventDefault();
      for (const a of out) act.current(a);
    };
    const id = setInterval(() => {
      for (const a of keys.current.flush(ctxRef.current.now())) act.current(a);
    }, SCAN_FLUSH_MS);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearInterval(id);
    };
  }, []);

  // ⚠️ 05 v1.0.47 QA-29 (F3): a pay dialog takes the focus on its safe button
  useEffect(() => {
    if (dialog === null) return;
    document.querySelector<HTMLButtonElement>('[data-desk-dlg] [data-safe]')?.focus();
  }, [dialog?.kind]);

  // ---- render
  // ⚠️ 05 v1.0.47 QA-22 (F10): "Card · my shift" sums the card-kind modes only; the wallets (static QR) are their own
  // line, with the shift's unverified wallet money marked (DB-4 / DB-20 `unverified`)
  const kindOf = (mode_id: string) => modes.find((x) => x.mode_id === mode_id)?.kind ?? null;
  const takenBy = (kind: 'card' | 'static_qr') =>
    shift !== null && shift !== 'none' && modes.length > 0 ? shift.takings.filter((x) => kindOf(x.mode_id) === kind).reduce((a, x) => a + (x.in_minor ?? 0) - (x.out_minor ?? 0), 0) : null;
  const takings = {
    card_minor: takenBy('card'),
    wallet_minor: wallets.length === 0 ? null : takenBy('static_qr'),
    unverified: shift !== null && shift !== 'none' && shift.unverified.count > 0 ? shift.unverified : null,
    bills: shift !== null && shift !== 'none' ? shift.bills_count : null,
    due_minor: rows.reduce((a, r) => a + r.due_minor, 0),
  };
  const railMode = read === 'error' ? 'error' : read === 'offline' || !p.online ? 'offline' : read === 'loading' ? 'loading' : rows.length === 0 ? 'empty' : 'normal';
  const asOf = readAt === null ? null : clock(readAt);

  let pre: ReactNode = null;
  if (offline)
    pre = (
      <div className="tk-banner tk-banner--danger">
        <Ico n="wifioff" />
        <span>
          <DtText k="shell.offline.banner" v={{ t: <Tm>{asOf ?? ''}</Tm> }} />
        </span>
        <span className="dk-x-offdo">{dt('shell.offline.do')}</span>
      </div>
    );
  else if (drawerOther !== null)
    pre = (
      <div className="tk-banner tk-banner--warn">
        <Ico n="drawer" />
        <span>{dt('drawerof.banner', { n: drawerOther })}</span>
        <button type="button" className="tk-btn">
          <Ico n="switch" />
          {dt('drawerof.handover', { n: drawerOther })}
        </button>
      </div>
    );
  else if (shift !== null && shift !== 'none' && shift.drop_prompt)
    pre = (
      <div className="tk-banner tk-banner--warn">
        <Ico n="drawer" />
        <span>{dt('drop.banner')}</span>
        {flow?.kind !== 'drop' && (
          <button type="button" className="tk-btn tk-btn--primary" onClick={() => (p.flows ? (setFlowErr(null), setFlowWait(null), setFlow({ kind: 'drop' })) : p.onTool?.('drawer'))}>
            <Ico n="lock" />
            {dt('drop.btn')}
          </button>
        )}
      </div>
    );

  const laneTimer = lane === null ? '0:00' : mmss(now - lane.since);
  const cardBusy = lane !== null && lane.key !== selKey ? { identifier: lane.identifier, timer: laneTimer } : null;
  const codeBad = method === 'card' && methodMode !== null && code.length > 0 && code.length < 6 ? true : method === 'card' && methodMode !== null && code.length === 6 && !referenceOk(methodMode, code);

  let payCol: ReactNode;
  if (paidRow !== null && fBill !== null && pendingReturn !== null)
    payCol = (
      <ReturnGivePanel
        bill={fBill}
        ret={pendingReturn}
        clock={clock}
        busy={flowBusy}
        err={flowErr}
        refs={retRefs}
        onRef={(mode_id, v) => setRetRefs((x) => ({ ...x, [mode_id]: v }))}
        modeName={modeName}
        onGive={() => giveRef.current?.()}
      />
    );
  else if (paidRow !== null && fBill !== null && fBill.state === 'closed')
    payCol = (
      <PaidPanel
        bill={fBill}
        row={paidRow}
        clock={clock}
        offline={offline}
        onReprint={() => void reprint()}
        onReturn={() => (setFlowErr(null), setFlow({ kind: 'return' }))}
        onReopen={() => (setFlowErr(null), setFlow({ kind: 'reopen' }))}
        onScreen={p.flows?.showBillOnScreen === undefined ? null : () => p.flows?.showBillOnScreen?.(paidRow.bill_id)}
        verify={paidVerify}
      />
    );
  else if (reopenedOpen && refundDue > 0) {
    const s = openSplit(fBill!)!;
    const paidIn = s.payments.reduce((a, x) => a + (x.direction === 'in' ? x.amount_minor : -x.amount_minor), 0);
    payCol = (
      <GiveBackPanel
        bill={fBill!}
        totals={{ cash: { due: s.totals.cash.total_minor, rate: cashMode?.tax_rate_bp ?? null }, card: { due: s.totals.digital.total_minor, rate: cardMode?.tax_rate_bp ?? null }, qr: wallets.length === 0 ? null : { due: s.totals.digital.total_minor, rate: qrMode?.tax_rate_bp ?? null } }}
        newTotal={s.totals.cash.total_minor}
        paid={paidIn}
        refund={refundDue}
        clock={clock}
        busy={flowBusy}
        err={flowErr}
        onGive={() => giveRef.current?.()}
      />
    );
  } else if (paidElsewhere !== null && bill !== null)
    // ⚠️ 05 v1.0.50 QD-5 (R3-Q3): paid elsewhere — no pay panel, only who paid it (and a released lock's line, QD-1)
    payCol = (
      <PayPick
        totals={{ cash: { due: null, rate: cashMode?.tax_rate_bp ?? null }, card: { due: null, rate: cardMode?.tax_rate_bp ?? null }, qr: wallets.length ? { due: null, rate: qrMode?.tax_rate_bp ?? null } : null }}
        disabled
        why={null}
        whyText={
          <span data-paid-elsewhere>
            {releaseText !== null && (
              <>
                {releaseText}
                <br />
              </>
            )}
            {paidElsewhere}
          </span>
        }
        onPick={() => undefined}
      />
    );
  else if (shift === 'none' && p.dayOpen !== false)
    payCol = (
      <OpenShiftCard
        amount={floatAmt}
        chip={floatChip}
        drawerName={deviceName}
        sending={sending}
        last={noShift.last_counted_minor}
        err={openErr}
        held={noShift.held_by == null ? null : noShift.held_by !== '' ? fill(t('billing.desk.shift_already_open'), { name: noShift.held_by }) : t('billing.desk.shift_already_open_anon')}
        onChip={(c) => {
          setFloatChip(c);
          setFloatAmt(c === 'empty' ? 0 : c === 'last' ? (noShift.last_counted_minor ?? 0) : minorOf(c));
        }}
        onPad={(k) => {
          setFloatChip(null);
          setFloatAmt((a) => (k === '⌫' ? minorOf(Math.floor(majorOf(a) / 10)) : minorOf(Number(`${majorOf(a)}${k === '00' ? '00' : k}`.slice(0, 7)))));
        }}
        onOpen={async () => {
          setSending(true);
          setOpenErr(null);
          const r = await data.openShift({ float_minor: floatAmt, as_drawer: true });
          setSending(false);
          if (r.ok) {
            // ⚠️ 05 v1.0.47 QA-29 (F51): the open-shift card was the tall panel — the page and the desk's scrolled
            // parents go back to the top so the shell's bar stays in view
            for (let el = rootRef.current?.parentElement ?? null; el !== null; el = el.parentElement) if (el.scrollTop > 0) el.scrollTop = 0;
            try {
              window.scrollTo(0, 0);
            } catch {
              /* no scrolling here */
            }
            return void loadShift();
          }
          // QA-9 (DG-6): one drawer, one open shift — say whose (409 DRAWER_IN_USE { shift_id, staff_name, drawer_device_id })
          const e = r.error;
          if (e.kind === 'api' && e.code === 'DRAWER_IN_USE') {
            const who = e.details['staff_name'];
            setOpenErr(typeof who === 'string' && who !== '' ? fill(t('billing.desk.shift_already_open'), { name: who }) : t('billing.desk.shift_already_open_anon'));
          } else setOpenErr(errText(e));
        }}
      />
    );
  else if (done !== null) {
    const n = nextRow();
    payCol = (
      <PayDone
        method={done.method}
        wallet={done.wallet ?? null}
        paid={done.paid}
        gave={done.gave}
        change={done.change}
        invoiceRef={done.invoiceRef}
        fiscalNumber={bill?.splits[0]?.invoice?.fiscal_number ?? done.fiscal}
        fiscalNotNeeded={bill?.splits[0]?.invoice?.fiscal_state === 'not_required' || done.fiscalNotNeeded === true}
        code={done.code}
        printed={done.printed}
        next={n?.identifier ?? null}
        stayed={done.stay === true}
        waitChange
        nextIn={Math.max(0, 3 - Math.floor((now - done.at) / 1000))}
        onPrintTo={() => undefined}
        onReprint={() => act.current({ kind: 'print_again' })}
        onNext={goNext}
      />
    );
  } else if (bill === null || totals === null) payCol = <PayPick totals={{ cash: { due: null, rate: cashMode?.tax_rate_bp ?? null }, card: { due: null, rate: cardMode?.tax_rate_bp ?? null }, qr: wallets.length ? { due: null, rate: qrMode?.tax_rate_bp ?? null } : null }} disabled why={offline ? 'pay.why.offline' : null} whyDanger onPick={pickMethod} />;
  else if (mixed !== null && method === null)
    payCol = (
      <PayMixed
        totals={totals}
        first={mixed.first}
        then={mixed.then}
        amount={mixed.amount}
        onFirst={(m) => setMixed((x) => (x === null ? x : { ...x, first: m, then: x.then === m ? (m === 'cash' ? 'card' : 'cash') : x.then }))}
        onThen={(m) => setMixed((x) => (x === null ? x : { ...x, then: m }))}
        onPad={mixedPad}
        onBack={() => setMixed(null)}
        onNext={mixedNext}
      />
    );
  else if (method === null)
    payCol = (
      <PayPick
        totals={totals}
        disabled={offline || shift === 'none' || p.dayOpen === false}
        why={offline ? 'pay.why.offline' : whyKey}
        whyDanger={offline}
        whyText={offline ? null : (releaseText ?? heldText)}
        onPick={pickMethod}
        top={splitTop}
        footTop={splitFoot}
        {...(split || reopenedOpen ? {} : { onMixed: () => (resetPay(), setMixed({ first: 'cash', then: 'card', amount: null })) })}
      />
    );
  else if (method === 'cash')
    payCol = (
      <PayCash
        totals={totals}
        due={due}
        gave={gave}
        noteSel={noteSel}
        why={whyKey}
        err={err ?? heldText}
        busy={sending}
        doneDisabled={blockPaid || heldText !== null}
        showPad={p.tablet !== true}
        onMethod={pickMethod}
        onNote={(n) => {
          setNoteSel(n);
          setGave(n === 'exact' ? due : minorOf(n));
        }}
        onGave={(m) => {
          setNoteSel(null);
          setGave(m);
        }}
        onPad={onCashPad}
        bigAsk={
          gave !== null && gave - due > minorOf(5000) && bigOk !== gave
            ? {
                onFix: () => (setGave(null), setNoteSel(null)),
                onYes: () => setBigOk(gave),
              }
            : null
        }
        onPaid={() => void pay()}
        top={splitTop}
        footTop={splitFoot}
        paidLabel={splitPaid}
      />
    );
  else if (method === 'card')
    payCol = (
      <PayCard
        totals={totals}
        due={due}
        busy={cardBusy}
        laneTimer={laneTimer}
        code={code}
        codeBad={codeBad}
        err={err ?? releaseText ?? heldText ?? (whyKey !== null ? dt(whyKey) : null)}
        locked={releaseText !== null || heldText !== null || whyKey !== null}
        sending={sending}
        onMethod={pickMethod}
        onPad={onCardPad}
        onDeclined={() => setDialog({ kind: 'declined' })}
        onWait={() => {
          setMethod(null);
          setSelKey(null);
          setBill(null);
        }}
        onPaid={() => void pay()}
        top={splitTop}
        footTop={splitFoot}
        paidLabel={splitPaid}
        split={split}
        machines={machineAsk ? { list: machines!, sel: machineId, onPick: pickMachine, busy: Object.fromEntries([...busyMachines].map(([id, x]) => [id, fill(t('billing.desk.machine_busy'), { identifier: shownId(x.identifier), device: x.device_name ?? '' })])) } : null}
      />
    );
  else
    payCol = (
      <PayQr
        totals={totals}
        due={due}
        wallets={wallets}
        wallet={wallet}
        reference={reference}
        qrImage={qrMode !== null ? (p.qrImage?.(qrMode) ?? null) : null}
        err={err ?? heldText ?? (whyKey !== null ? dt(whyKey) : null)}
        locked={heldText !== null || whyKey !== null}
        sending={sending}
        onMethod={pickMethod}
        onWallet={(id) => {
          setWallet(id);
          const wm = wallets.find((x) => x.mode_id === id);
          if (wm && bill) data.showPayQr({ bill_ref: refNow(bill), mode_id: id, amount_minor: dueAt(bill, wm) ?? 0 });
        }}
        onPaid={() => void pay()}
      />
    );

  // lane U4 (DU-26, frames TabletDesk, TabletPayAtTable): a tablet shows no pay column until it pays at the table
  const tabletPaying = p.tablet === true && (atTable || method !== null || done !== null);
  if (p.tablet === true && !tabletPaying && isValidElement(payCol) && payCol.type === PayPick) payCol = null;
  const payOff = offline || shift === 'none' || p.dayOpen === false;
  const tabletFoot =
    p.tablet !== true || done !== null || paidRow !== null || totals === null ? undefined : tabletPaying ? (
      <div className="dk-u4-bar">
        <button
          type="button"
          className="tk-btn tk-btn--lg tk-btn--block"
          onClick={() => {
            setAtTable(false);
            resetPay();
            data.showPayQr(null);
          }}
        >
          <Ico n="back" cls="ico flip" />
          {dt('common.back')}
        </button>
      </div>
    ) : (
      <div className="dk-u4-bar">
        <button type="button" className="tk-btn tk-btn--xl tk-btn--block tk-btn--ok" {...off(payOff)} onClick={() => !payOff && setAtTable(true)}>
          <Ico n="cash" />
          {dt('pay.how')} · <Money m={totals.cash.due ?? 0} /> / <Money m={totals.card.due ?? 0} />
        </button>
      </div>
    );
  const billCol =
    bill === null ? (
      <IdleCol />
    ) : (
      <BillCol
        bill={split ? wholeBill(bill) : reopenedOpen && refundDue > 0 ? { ...bill, splits: bill.splits.map((x) => ({ ...x, payments: [] })) } : bill}
        {...(p.flows ? { discountLabel: (c: string) => reasonLabel(c, p.flows!.discountReasons()) } : {})}
        method={method ?? done?.method ?? (paidRow !== null ? paidMethod : null)}
        methodRate={methodMode?.tax_rate_bp ?? (paidRow !== null ? (modeOf(modes, paidMethod)?.tax_rate_bp ?? null) : null)}
        methodDue={done !== null ? done.paid : method !== null ? (split ? wholeAt(bill, methodMode) : due) : paidRow !== null ? paidBillMinor(paidRow) : null}
        rates={rates}
        left={leftList}
        part={leftList !== null && methodMode !== null && !split ? partTotals(bill, { cls: methodMode.payment_class, rate: methodMode.tax_rate_bp ?? 0, due: fullDue, qr: method === 'qr' }) : null}
        {...((unsent.length > 0 || checkChanged !== null || reprintCheck || billChanged !== null) && done === null && bill.state !== 'closed'
          ? {
              extraTop: (
                <>
                  {billChanged !== null && (
                    <div className="tk-banner tk-banner--warn dk-x-r14">
                      <Ico n="warn" />
                      <span data-bill-changed>
                        <TText k="billing.desk.bill_changed" v={{ from: <Rs m={billChanged.from} />, to: <Rs m={billChanged.to} /> }} />
                      </span>
                    </div>
                  )}
                  {checkChanged !== null && (
                    <div className="tk-banner tk-banner--warn dk-x-r14">
                      <Ico n="warn" />
                      <span data-check-changed>
                        <TText k="billing.desk.check_changed" v={{ from: <Rs m={checkChanged.from} />, to: <Rs m={checkChanged.to} /> }} />
                      </span>
                    </div>
                  )}
                  {reprintCheck && (
                    <div className="tk-banner tk-banner--warn dk-x-r14" data-reprint-check>
                      <Ico n="print" />
                      <span className="grow">{t('billing.desk.check_reprint_p')}</span>
                      <button
                        type="button"
                        className="tk-btn tk-btn--primary"
                        {...off(offline)}
                        onClick={() => {
                          if (offline) return;
                          setReprintCheck(false);
                          setCheckChanged(null);
                          void data.printCheckBill({ bill_ref: refNow(bill) });
                        }}
                      >
                        {t('billing.desk.check_reprint')}
                      </button>
                    </div>
                  )}
                  {unsent.length > 0 && (
                    <div className="tk-banner tk-banner--warn dk-x-r14">
                      <Ico n="warn" />
                      <span data-unsent>{unsentText(unsent)}</span>
                    </div>
                  )}
                </>
              ),
            }
          : {})}
        acts={done === null && paidRow === null}
        actsDisabled={offline}
        {...(tabletFoot !== undefined ? { footer: tabletFoot } : {})}
        fiscalWaiting={fiscal !== null && fiscal.adapter_key !== 'none' ? fiscal.pending_count : null}
        fiscal={
          offline
            ? 'offline'
            : (bill.splits.find((x) => x.invoice !== null)?.invoice?.fiscal_state === 'not_required' || done?.fiscalNotNeeded === true || fiscal?.adapter_key === 'none')
              ? 'not_needed'
              : fiscal !== null && fiscal.adapter_health === 'ok' && fiscal.token_missing.length === 0 && fiscal.rejected_count === 0
                ? 'ok'
                : null
        }
        clock={clock}
        headChip={
          done !== null ? (
            <Chip tone="ok" icon="check">
              <DtText k="done.paid" v={{ n: <Rs m={done.paid} /> }} />
            </Chip>
          ) : paidRow !== null && fBill !== null && fBill.returns.length > 0 ? (
            <Chip tone="warn" icon="undo">
              {dt('trail.f.returns')}
            </Chip>
          ) : reopenedOpen ? (
            <Chip tone="warn" icon="undo">
              {dt('paid.reopened')}
            </Chip>
          ) : paidRow !== null ? (
            <Chip tone="ok" icon="check">
              <DtText k="done.paid" v={{ n: <Rs m={paidBillMinor(paidRow)} /> }} />
            </Chip>
          ) : rows.some((r) => r.approved && rowKey(r) === selKey) ? (
            <Chip tone="ok" icon="check">
              {dt('desk.badge.approved')}
            </Chip>
          ) : (split && bill.splits.some((x) => x.state === 'closed')) || paidOn(bill) > 0 ? (
            <Chip tone="info" icon="split">
              {dt('desk.badge.partly')}
            </Chip>
          ) : (
            headChip
          )
        }
        onServiceCharge={
          offline || done !== null || paidRow !== null
            ? null
            : async (on) => {
                if (!on) return void svcOff();
                const r = await data.setServiceCharge({ bill_ref: refNow(bill), on });
                if (r.ok) {
                  void reread();
                  if (on) {
                    setToast(
                      <>
                        <Ico n="check" /> <DtText k="svc.added" v={{ n: <Num>{shownId(bill.identifier)}</Num> }} />
                      </>,
                    );
                    setTimeout(() => setToast(null), 4000);
                  }
                }
              }
        }
        onAct={(a) => {
          if (a === 'check') {
            setReprintCheck(false);
            setCheckChanged(null);
            void data.printCheckBill({ bill_ref: refNow(bill) }).then((r) => r.ok && void reread());
          }
          else actOn(a);
        }}
      />
    );

  return (
    <div ref={rootRef} className={`dk-root dk-root--${p.tablet ? 'tablet' : 'kiosk'}`} data-desk-phase={phase}>
      {pre}
      <main className="dk-body">
        {!tabletPaying && (
          <Rail
            rows={rows}
            search={searchShown}
            mode={railMode === 'loading' ? 'normal' : railMode}
            rush={rush}
            now={now}
            asOf={asOf}
            selKey={done !== null ? null : selKey}
            seg={seg}
            paidCount={shift !== null && shift !== 'none' ? shift.bills_count : null}
            {...(p.flows !== undefined
              ? {
                  paidList: (
                    <PaidList
                      rows={paidRows}
                      q={q}
                      // ⚠️ 05 v1.0.47 QA-29 (F14): the day's list counts its own rows; the segment counts the shift's bills
                      count={null}
                      selId={paidRow?.bill_id ?? null}
                      reopenedIds={new Set(reopenedOpen && paidRow ? [paidRow.bill_id] : [])}
                      clock={clock}
                      onPick={(r) => void openPaid(r)}
                    />
                  ),
                }
              : {})}
            cardOn={lane === null ? null : { key: lane.key, timer: laneTimer }}
            cardPrices={cardPrices}
            selAmount={bill !== null && method !== null && done === null && paidRow === null && !split ? fullDue : null}
            takings={takings}
            onPick={(r) => void openBill(refOf(r), rowKey(r))}
            onSeg={(x) => {
              // ⚠️ 05 v1.0.47 QA-29 (F38): each segment reads the hub again when it is shown
              setSeg(x);
              if (x === 'pay') void loadRows();
            }}
            onRetry={() => void loadRows()}
            onSearchFocus={() => undefined}
            query={q}
            onQuery={(x) => {
              if (seg !== 'paid' || p.flows === undefined) setSeg('pay');
              setQ(x);
            }}
            onQueryKey={(k) => act.current(k === 'Enter' ? (q.trim().toUpperCase().startsWith('POSB:') ? { kind: 'scan', code: q.trim().toUpperCase() } : { kind: 'search_open' }) : k === 'Escape' ? { kind: 'search_clear' } : { kind: 'search_move', by: k === 'ArrowDown' ? 1 : -1 })}
            onTool={tool}
            waitedMin={Object.fromEntries(Object.entries(askedAt).map(([k, t]) => [k, Math.max(0, Math.floor((now - t) / 60_000))]))}
            showAllRush={showAllRush}
            {...(mine.length > 0 && seg === 'pay'
              ? {
                  mine: (
                    <div className="dk-mine" data-mine>
                      <Sec icon="shield" count={mine.length} tone="info">
                        {t('billing.desk.my_requests')}
                      </Sec>
                      {mine.map((x) => (
                        <div key={x.alert_id} className="dk-mine__r">
                          <span className="grow">
                            <b>{x.text}</b>
                            <small>
                              <TText k="billing.desk.my_request_wait" v={{ n: <Num>{Math.max(0, Math.floor((now - x.raised_at) / 60_000))}</Num> }} />
                            </small>
                          </span>
                          <button type="button" className="tk-btn" {...off(offline)} onClick={() => !offline && void takeBack(x.alert_id)}>
                            <Ico n="undo" />
                            {t('billing.desk.take_back')}
                          </button>
                        </div>
                      ))}
                    </div>
                  ),
                }
              : {})}
            onMore={() => setShowAllRush(true)}
          />
        )}
        {billCol}
        {payCol}
      </main>
      {toast !== null && (
        <div className="tk-toast tk-toast--ok dk-x-toast">
          <span className="grow">{toast}</span>
          <button type="button" className="tk-btn" onClick={() => void svcOff()}>
            {dt('bill.svc_remove')}
          </button>
        </div>
      )}
      {scanFlash !== null && (
        <div className="dk-scanflash">
          <Ico n="qr" />
          <DtText k="scan.opened" v={{ n: <Num>{scanFlash}</Num> }} />
        </div>
      )}
      {flow?.kind === 'discount' && bill !== null && p.flows && <DiscountSheet bill={bill} reasons={p.flows.discountReasons()} busy={flowBusy} err={flowErr} onCancel={() => setFlow(null)} onAsk={(a) => void doDiscount(a)} />}
      {flowToast !== null && (
        <div className={flowToast.tone === 'ok' ? 'tk-toast tk-toast--ok dk-x-toast' : 'tk-toast dk-u2-toast'} role="status">
          <span className="grow">{flowToast.node}</span>
          {flowToast.btn && (
            <button type="button" className="tk-btn" onClick={flowToast.btn.on}>
              {flowToast.btn.label}
            </button>
          )}
        </div>
      )}
      {flow?.kind === 'reopen' && bill !== null && paidRow !== null && (
        <ReopenSheet
          bill={bill}
          invoiceRef={paidRow.invoices[0]?.invoice_ref ?? ''}
          waitingMin={flowWait?.kind === 'reopen' ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(r, n) => void doReopen(r, n)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {flow?.kind === 'return' && bill !== null && paidRow !== null && (
        <ReturnSheet
          bill={bill}
          invoiceRef={paidRow.invoices[0]?.invoice_ref ?? ''}
          paidMethod={paidMethod}
          waitingMin={flowWait?.kind === 'return' ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(a) => void doReturn(a)}
          onWithdraw={() => void withdraw()}
          modeName={modeName}
          {...(p.flows?.returnPreview !== undefined && paidRow.invoices[0] !== undefined
            ? {
                preview: async (lines) => {
                  const r = await p.flows!.returnPreview!(paidRow.invoices[0]!.invoice_id, lines);
                  return r.ok ? r.data : null;
                },
              }
            : {})}
        />
      )}
      {flow?.kind === 'fixcode' && (
        <FixCodeDialog
          payment={flow.payment}
          busy={flowBusy}
          waitingMin={flowWait?.kind === 'fixcode' ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null}
          onClose={() => setFlow(null)}
          onAsk={(code) => void doFix(flow.payment, code)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {(flow?.kind === 'petty' || flow?.kind === 'drop') && shift !== null && shift !== 'none' && p.flows !== undefined
        ? (() => {
            // ⚠️ 05 v1.0.48 QB-11 (R2-28): this device's drawer by name (the hub's), never a hard-coded "Counter 1"
            const sub = deviceName ? (
              <TText k="billing.desk.shift_since" v={{ t: <Tm>{clock(shift.opened_at)}</Tm>, drawer: deviceName, n: <Rs m={shift.float_minor} /> }} />
            ) : (
              <TText k="billing.desk.shift_since_anon" v={{ t: <Tm>{clock(shift.opened_at)}</Tm>, n: <Rs m={shift.float_minor} /> }} />
            );
            const waitMin = (k: 'petty' | 'drop') => (flowWait !== null && flowWait.kind === k ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null);
            return flow.kind === 'drop' ? (
              <DropSheet sub={sub} waitingMin={waitMin('drop')} busy={flowBusy} err={flowErr} onClose={() => setFlow(null)} onDrop={(x) => void doPetty(x)} onWithdraw={() => void withdraw()} />
            ) : (
              <PettySheet
                sub={sub}
                limit={shift.limits.petty_cash_limit_minor}
                categories={p.flows.pettyCategories()}
                people={people}
                meId={p.flows.me()?.staff_id ?? null}
                advances={async (id) => {
                  const r = await data.advancesToday(id);
                  return r.ok ? r.data : null;
                }}
                waitingMin={waitMin('petty')}
                {...(flowWait?.kind === 'petty' && flowWait.sent_to !== undefined ? { sentTo: flowWait.sent_to } : {})}
                busy={flowBusy}
                err={flowErr}
                onClose={() => setFlow(null)}
                onRecord={(x) => void doPetty(x)}
                onWithdraw={() => void withdraw()}
                onSettle={(a) => (setFlowErr(null), setFlowWait(null), setFlow({ kind: 'settle', a }))}
              />
            );
          })()
        : null}
      {flow?.kind === 'settle' && (
        <SettleSheet
          a={flow.a}
          clock={clock}
          waitingMin={flowWait?.kind === 'settle' ? Math.max(0, Math.floor((now - flowWait.at) / 60_000)) : null}
          busy={flowBusy}
          err={flowErr}
          onClose={() => setFlow(null)}
          onAsk={(x) => void doSettle(x)}
          onWithdraw={() => void withdraw()}
        />
      )}
      {flow?.kind === 'more' && bill !== null && (
        <Dlg title={dt('bill.act.more')} p={<RowTitle r={bill} />} onClose={() => setFlow(null)} acts={null}>
          <div className="col">
            {bill.order_type === 'dine_in' && (
              <button type="button" className="tk-mi" onClick={() => (setFlow(null), void toggleService())}>
                <Ico n="percent" />
                {dt('bill.more.service')}
              </button>
            )}
            {p.flows?.showBillOnScreen !== undefined && (
              <button type="button" className="tk-mi" onClick={() => (setFlow(null), bill.bill_id !== null && p.flows?.showBillOnScreen?.(bill.bill_id))}>
                <Ico n="eye" />
                {dt('bill.more.screen')}
              </button>
            )}
            {/* CHANGES §8: the buyer CNIC / NTN sheet and Undo a free item stay today's 05 screens (not redrawn, not this lane) */}
            <button type="button" className="tk-mi" aria-disabled="true">
              <Ico n="user" />
              {dt('bill.more.buyer')}
            </button>
            <button type="button" className="tk-mi" aria-disabled="true">
              <Ico n="gift" />
              {dt('bill.more.comp')}
            </button>
          </div>
        </Dlg>
      )}
      {flow?.kind === 'drawer' && <DrawerDialog busy={flowBusy} err={flowErr} onClose={() => setFlow(null)} onOpen={(r) => void doDrawer(r)} />}
      {flow?.kind === 'split' && bill !== null && <SplitSheet bill={bill} billRef={refNow(bill)} busy={flowBusy} onCancel={() => setFlow(null)} onSplit={(x) => void doSplit(x)} />}
      {dialog !== null && <div className="tk-scrim" onClick={() => setDialog(null)} />}
      {dialog?.kind === 'cashok' && (
        <div className="tk-dlg dk-dlg--720" role="dialog" aria-modal="true" data-desk-dlg>
          <h2>{dt('cashok.title')}</h2>
          <p>
            <DtText k="cashok.p" v={{ g: <Rs m={dialog.gave} />, d: <Rs m={dialog.due} />, c: <Rs m={dialog.change} /> }} />
          </p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-safe onClick={() => (setDialog(null), setGave(null), setNoteSel(null))}>
              <Ico n="edit" />
              {dt('cashok.fix')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => (setDialog(null), void pay({ confirmed: true }))}>
              <DtText k="cashok.yes" v={{ c: <Rs m={dialog.change} /> }} />
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'charged' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-charged data-desk-dlg>
          <h2>{t('billing.desk.card_charged_q')}</h2>
          <p>
            {dialog.by !== null ? (
              <TText k="billing.desk.card_charged_p" v={{ name: dialog.by, time: <Tm>{clock(dialog.since)}</Tm> }} />
            ) : (
              <TText k="billing.desk.card_charged_p_anon" v={{ time: <Tm>{clock(dialog.since)}</Tm> }} />
            )}
          </p>
          <div className="tk-dlg__acts">
            <button
              type="button"
              className="tk-btn tk-btn--lg"
              onClick={() => {
                const b = bill;
                setDialog(null);
                if (b === null) return;
                cancelCard(b, dialog.key);
                void reread();
              }}
            >
              <Ico n="x" />
              {t('billing.desk.card_charged_no')}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--lg tk-btn--primary"
              data-safe
              onClick={() => {
                setDialog(null);
                setMethod('card');
                setLane({ key: dialog.key, identifier: dialog.identifier, since: dialog.since });
              }}
            >
              <Ico n="check" />
              {t('billing.desk.card_charged_yes')}
            </button>
          </div>
        </div>
      )}
      {svcAsk !== null && bill !== null && (
        <>
          <div className="tk-scrim" onClick={() => setSvcAsk(null)} />
          <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-svc-reason>
            <h2>{t('billing.sc.title')}</h2>
            <p>
              <RowTitle r={bill} />
            </p>
            <Reasons items={CHARGE_REMOVE_REASONS.map((c) => [c, t(`billing.sc.reason.${c}` as const)] as [string, ReactNode])} sel={svcAsk.reason} cols={2} onSel={(c) => setSvcAsk((x) => (x === null ? x : { ...x, reason: c }))} />
            {svcAsk.reason === 'other' && (
              <div className="dk-in">
                <input dir="auto" aria-label={dt('common.note')} maxLength={200} value={svcAsk.note} onChange={(e) => {
                  const v = e.currentTarget.value;
                  setSvcAsk((x) => (x === null ? x : { ...x, note: v }));
                }} />
              </div>
            )}
            <div className="tk-dlg__acts">
              <button type="button" className="tk-btn tk-btn--lg" onClick={() => setSvcAsk(null)}>
                {dt('common.cancel')}
              </button>
              {(() => {
                const ok = svcAsk.reason !== null && (svcAsk.reason !== 'other' || svcAsk.note.trim() !== '');
                return (
                  <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(!ok)} onClick={() => ok && void svcOff({ reason_code: svcAsk.reason!, ...(svcAsk.note.trim() ? { note: svcAsk.note.trim() } : {}) })}>
                    {t('billing.sc.remove')}
                  </button>
                );
              })()}
            </div>
          </div>
        </>
      )}
      {dialog?.kind === 'unsent' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-unsent-dlg data-desk-dlg>
          <h2>{t('billing.desk.unsent_title')}</h2>
          <p>{unsentText(dialog.lines)}</p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...off(sending)} onClick={() => !sending && answerUnsent('send_now')}>
              {t('billing.desk.unsent_send')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" {...off(sending)} onClick={() => !sending && answerUnsent('pack')}>
              {t('billing.desk.unsent_pack')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => voidUnsent(dialog.lines)}>
              {t('billing.desk.unsent_void')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" data-safe onClick={() => setDialog(null)}>
              {t('billing.desk.unsent_cancel')}
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'stray' && strayAsk !== null && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-stray data-desk-dlg>
          <h2>{t('billing.desk.card_charged_q')}</h2>
          <p>
            <TText k="billing.desk.stray_ask_p" v={{ amount: <Rs m={strayAsk.amount} />, code: <span dir="ltr">{strayAsk.code}</span> }} />
          </p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg" data-safe onClick={() => (setDialog(null), setStrayAsk(null))}>
              <Ico n="x" />
              {t('billing.desk.card_charged_no')}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--lg tk-btn--primary"
              onClick={() => {
                const b = bill;
                const x = strayAsk;
                setDialog(null);
                setStrayAsk(null);
                if (b !== null) void strayCard(b, x);
              }}
            >
              <Ico n="check" />
              {t('billing.desk.stray_yes')}
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'declined' && (
        <div className="tk-dlg dk-dlg--700" role="dialog" aria-modal="true" data-desk-dlg>
          <h2>{dt('card.failed')}?</h2>
          <p>{dt('card.declined_q')}</p>
          <div className="tk-dlg__acts">
            <button
              type="button"
              className="tk-btn tk-btn--lg"
              onClick={() => {
                setDialog(null);
                setMethod(null);
                setCode('');
                if (lane?.key === selKey) setLane(null);
                if (bill !== null) cancelCard(bill, selKey ?? '');
              }}
            >
              <Ico n="x" />
              {dt('card.failed')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" data-safe onClick={() => setDialog(null)}>
              <Ico n="check" />
              {dt('card.code')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
