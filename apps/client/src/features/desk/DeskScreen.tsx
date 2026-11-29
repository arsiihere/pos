import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HubError } from '../../api/hub-admin';
import { dt, DtText, type DeskKey } from './i18n';
import { Chip, Ico, Num, Rs, Tm } from './parts';
import { Rail, rowKey, type RailSeg } from './Rail';
import { BillCol, IdleCol } from './BillCol';
import { OpenShiftCard, PayCard, PayCash, PayDone, PayPick, PayQr, type MethodTotals } from './PayCol';
import { createDeskKeys, SCAN_FLUSH_MS, type DeskKeyAction, type DeskMethod, type DeskPhase } from './keymap';
import { clockText, majorOf, minorOf, mmss } from './format';
import { dueAt, groupRows, modeOf, openSplit, referenceOk, searchRows, walletModes } from './model';
import type { DeskBill, DeskData, DeskRow, DeskShift, PaymentModeRow } from './data/types';
import type { BillRef } from '../billing/contracts';
import type { FlowsData } from './data/flows-types';
import { isSplit, SplitLeft, SplitPeople, SplitSheet, wholeAt, wholeBill } from './flows/Split';
import { DiscountSheet, reasonLabel, type DiscountAsk } from './flows/Discount';
import './styles';
import './flows/styles';

// 05 v1.0.42 DU-1 – DU-14, DU-27 (frames Main = DeskPayCash, DeskHome, DeskBill, DeskPayCash*, DeskPaid, DeskPrintFailed,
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
  /** the device's drawer name ("Counter 1") */
  drawerName: string;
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
  /** the QR image of a static-QR mode (05a / DB-1 `qr.url`) */
  qrImage?: (mode: PaymentModeRow) => ReactNode;
  tablet?: boolean;
}

type Done = { method: DeskMethod; paid: number; gave: number | null; change: number; invoiceRef: string; fiscal: string | null; code: string | null; printed: 'ok' | 'failed'; at: number };
type Dialog = { kind: 'cashok'; gave: number; due: number; change: number } | { kind: 'declined' } | null;
/** lane U2: the flow sheet / dialog over the desk */
type Flow = { kind: 'split' } | { kind: 'discount' } | null;
/** lane U2: a toast of a flow (frames DiscountWaiting dark with Open, DiscountApproved green) */
type FlowToast = { node: ReactNode; tone: 'ok' | 'dark'; btn?: { label: ReactNode; on: () => void } } | null;

const errText = (e: HubError, closedName?: string): ReactNode => {
  if (e.kind === 'api' && e.code === 'BILL_NOT_OPEN' && typeof e.details['closed_by_name'] === 'string')
    return dt('desk.paid_elsewhere', { n: String(e.details['closed_by_name']), t: closedName ?? '' });
  return `${dt('pay.err.title')} · ${dt('pay.err.retry')}`;
};

const refOf = (r: { bill_id: string | null; seating_id: string | null; order_id: string | null }): BillRef =>
  r.seating_id !== null ? { seating_id: r.seating_id } : r.order_id !== null ? { order_id: r.order_id } : { bill_id: r.bill_id! };

export function DeskScreen(p: DeskScreenProps) {
  const { data } = p;
  const [rows, setRows] = useState<DeskRow[]>([]);
  const [read, setRead] = useState<'loading' | 'ok' | 'error' | 'offline'>('loading');
  const [readAt, setReadAt] = useState<number | null>(null);
  const [modes, setModes] = useState<PaymentModeRow[]>([]);
  const [shift, setShift] = useState<DeskShift | 'none' | null>(null);
  const [seg, setSeg] = useState<RailSeg>('pay');
  const [q, setQ] = useState('');
  const [selKey, setSelKey] = useState<string | null>(null);
  const [bill, setBill] = useState<DeskBill | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [method, setMethod] = useState<DeskMethod | null>(null);
  const [gave, setGave] = useState<number | null>(null);
  const [noteSel, setNoteSel] = useState<'exact' | number | null>(null);
  const [code, setCode] = useState('');
  const [wallet, setWallet] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [err, setErr] = useState<ReactNode | null>(null);
  const [blockPaid, setBlockPaid] = useState(false);
  const [headChip, setHeadChip] = useState<ReactNode | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [lane, setLane] = useState<{ key: string; identifier: string; since: number } | null>(null);
  const [toast, setToast] = useState<ReactNode | null>(null);
  const [scanFlash, setScanFlash] = useState<string | null>(null);
  const [drawerOther, setDrawerOther] = useState<string | null>(null);
  const [showAllRush, setShowAllRush] = useState(false);
  const [floatAmt, setFloatAmt] = useState<number>(500_000);
  const [floatChip, setFloatChip] = useState<'empty' | 5000 | 10000 | null>(5000);
  const [tick, setTick] = useState(0);
  const [flow, setFlow] = useState<Flow>(null);
  const [flowBusy, setFlowBusy] = useState(false);
  const [flowErr, setFlowErr] = useState<ReactNode | null>(null);
  const [flowToast, setFlowToast] = useState<FlowToast>(null);
  /** row key → when this desk asked a manager (the "Waiting for manager · n′" chip) */
  const [askedAt, setAskedAt] = useState<Record<string, number>>({});
  const approvedSeen = useRef<Set<string>>(new Set());
  const now = p.now();
  void tick;

  const clock = useCallback((ms: number) => clockText(ms, p.utcOffsetMs), [p.utcOffsetMs]);

  // ---- reads
  const loadRows = useCallback(async () => {
    const r = await data.openBills();
    if (r.ok) {
      setRows(r.data.bills);
      setRead('ok');
      setReadAt(r.data.read_at);
    } else setRead(r.error.kind === 'network' ? 'offline' : 'error');
  }, [data]);
  const loadShift = useCallback(async () => {
    const r = await data.shift();
    if (r.ok) {
      setShift(r.data);
      setDrawerOther(r.data.drawer_held_by?.staff_name ?? null);
    } else if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') setShift('none');
  }, [data]);
  useEffect(() => {
    void loadRows();
    void loadShift();
    void data.paymentModes().then((r) => r.ok && setModes(r.data));
  }, [data, loadRows, loadShift]);
  useEffect(() => p.subscribeLive?.(() => void loadRows()) ?? undefined, [p.subscribeLive, loadRows]);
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
              <Ico n="check" /> <DtText k="disc.approved" v={{ n: <Rs m={off} />, b: <Num>{r.identifier}</Num> }} />
            </>
          ),
          tone: 'ok',
        });
        if (rowKey(r) === selKey) setBill(b.data);
      });
    }
  }, [rows]);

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
    setMethod(null);
    setGave(null);
    setNoteSel(null);
    setCode('');
    setReference('');
    setErr(null);
    setBlockPaid(false);
    setHeadChip(null);
    setDialog(null);
  };
  const openBill = useCallback(
    async (ref: BillRef, key: string) => {
      const r = await data.bill(ref);
      if (!r.ok) return;
      setSelKey(key);
      setBill(r.data);
      setOpenedAt(p.now());
      setDone(null);
      resetPay();
      setQ('');
    },
    [data, p],
  );
  const reread = useCallback(async () => {
    if (bill === null) return;
    const r = await data.bill(bill.bill_id !== null ? { bill_id: bill.bill_id } : { seating_id: selKey ?? '' });
    if (r.ok) setBill(r.data);
  }, [bill, data, selKey]);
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
  const totals: MethodTotals | null =
    bill === null
      ? null
      : {
          cash: { due: dueAt(bill, cashMode), rate: cashMode?.tax_rate_bp ?? null, ...(drawerOther !== null ? { off: dt('drawerof.cash_off') } : {}) },
          card: { due: dueAt(bill, cardMode), rate: cardMode?.tax_rate_bp ?? null },
          qr: wallets.length === 0 ? null : { due: dueAt(bill, qrMode), rate: qrMode?.tax_rate_bp ?? null },
        };
  const methodMode = method === null ? null : modeOf(modes, method, wallet);
  const due = bill === null || methodMode === null ? 0 : (dueAt(bill, methodMode) ?? 0);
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

  const pickMethod = (m: DeskMethod) => {
    if (bill === null || offline) return;
    if (m === 'cash' && drawerOther !== null) return;
    setMethod(m);
    setErr(null);
    setBlockPaid(false);
    if (m === 'card' && (lane === null || lane.key === selKey)) setLane({ key: selKey ?? '', identifier: bill.identifier, since: lane?.since ?? p.now() });
    if (m !== 'card' && lane?.key === selKey) setLane(null);
    if (m === 'qr') {
      const w = wallet ?? wallets[0]?.mode_id ?? null;
      setWallet(w);
      const wm = wallets.find((x) => x.mode_id === w);
      if (wm) data.showPayQr({ bill_ref: refOf({ bill_id: bill.bill_id, seating_id: selKey, order_id: null }), mode_id: wm.mode_id, amount_minor: dueAt(bill, wm) ?? 0 });
    } else data.showPayQr(null);
  };

  // ---- lane U2: the flows (split, discount, more, …)
  const actOn = (a: 'split' | 'discount' | 'more') => {
    if (bill === null || offline) return;
    if (p.flows === undefined) return p.onAct?.(a, bill);
    setFlowErr(null);
    if (a === 'split') setFlow({ kind: 'split' });
    if (a === 'discount') setFlow({ kind: 'discount' });
  };
  const showToast = (t: FlowToast, ms = 6000) => {
    setFlowToast(t);
    setTimeout(() => setFlowToast((x) => (x === t ? null : x)), ms);
  };
  // D-2: the bill steps aside into "Waiting for a manager", the next bill opens, a toast offers it back
  const doDiscount = async (a: DiscountAsk) => {
    if (p.flows === undefined || bill === null) return;
    const ref = bill.bill_id !== null ? { bill_id: bill.bill_id } : refOf({ bill_id: null, seating_id: selKey, order_id: null });
    setFlowBusy(true);
    const r = await data.applyDiscount({ bill_ref: ref, ...a });
    setFlowBusy(false);
    if (!r.ok) return setFlowErr(errText(r.error));
    setFlow(null);
    if (!('pending' in r.data)) return void reread();
    const key = selKey ?? '';
    const asked = { ref, key, identifier: bill.identifier };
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
          <Ico n="shield" /> <DtText k="disc.moved" v={{ n: <Num>{asked.identifier}</Num> }} />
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
  const splitTop = split && bill !== null ? <SplitPeople bill={bill} method={method} dueNow={method === null ? null : due} /> : undefined;
  const splitFoot = split && bill !== null ? <SplitLeft bill={bill} dueNow={method === null ? null : due} onChange={() => setFlow({ kind: 'split' })} /> : undefined;
  const splitPaid =
    split && personNo !== null ? (
      <>
        {dt('pay.paid')} · <DtText k="split.person" v={{ n: <Num>{personNo}</Num> }} />
      </>
    ) : undefined;

  // ---- pay
  const nextRow = (): DeskRow | null => [...groups.asked, ...groups.manager].find((r) => rowKey(r) !== selKey) ?? null;
  const pay = async (o: { confirmed?: boolean } = {}) => {
    if (bill === null || methodMode === null || sending || whyKey !== null || blockPaid) return;
    const split = openSplit(bill);
    if (split === null) return;
    const ref: BillRef = bill.bill_id !== null ? { bill_id: bill.bill_id } : refOf({ bill_id: null, seating_id: selKey, order_id: null });
    if (method === 'cash' && (gave === null || gave < due)) return;
    if (method === 'card' && !referenceOk(methodMode, code)) return;
    if (method === 'qr' && reference.trim() === '') return;
    if (method === 'cash' && !o.confirmed && gave! - due > minorOf(5000)) {
      setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
      return;
    }
    setSending(true);
    setErr(null);
    const add = await data.addPayment({
      bill_ref: ref,
      split_no: split.split_no,
      mode_id: methodMode.mode_id,
      direction: 'in',
      amount_minor: due,
      expected_due_minor: due,
      ...(method === 'cash' ? { tendered_minor: gave! } : {}),
      ...(method === 'card' ? { reference: code } : method === 'qr' ? { reference } : {}),
      ...(o.confirmed ? { tender_confirmed: true as const } : {}),
    });
    if (!add.ok) {
      setSending(false);
      const e = add.error;
      if (e.kind === 'api' && e.code === 'TENDER_CONFIRM_REQUIRED') return setDialog({ kind: 'cashok', gave: gave!, due, change: gave! - due });
      if (e.kind === 'api' && (e.code === 'BILL_DUE_CHANGED' || e.code === 'BILL_TOTAL_CHANGED')) {
        const n = Number(e.details['due_minor'] ?? e.details['total_minor'] ?? 0);
        setErr(<DtText k="pay.total_changed" v={{ n: <Rs m={n} /> }} />);
        setBlockPaid(true);
        void reread();
        return;
      }
      if (e.kind === 'api' && e.code === 'SHIFT_NOT_OPEN' && e.details['reason'] === 'drawer_of_other') {
        setDrawerOther(String(e.details['staff_name'] ?? ''));
        setMethod(null);
        return;
      }
      if (e.kind === 'api' && e.code === 'BILL_NOT_OPEN') {
        const at = typeof e.details['closed_at'] === 'number' ? clock(e.details['closed_at']) : '';
        setErr(errText(e, at));
        setBlockPaid(true);
        setHeadChip(
          <Chip tone="ok" icon="check">
            <DtText k="done.paid" v={{ n: <Rs m={due} /> }} />
          </Chip>,
        );
        void loadRows();
        return;
      }
      if (e.kind === 'api' && e.code === 'PAYMENT_REFERENCE_INVALID') return;
      setErr(errText(e));
      return;
    }
    const close = await data.closeSplit({ bill_ref: ref, split_no: split.split_no, expected_total_minor: add.data.totals.as_paid.total_minor });
    setSending(false);
    if (!close.ok) {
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
      if (add.data.change_due_minor > 0) {
        setToast(
          <>
            <Ico n="cash" /> {dt('pay.change')} <Rs m={add.data.change_due_minor} />
          </>,
        );
        setTimeout(() => setToast(null), 6000);
      }
      return;
    }
    const closedFiscal = 'empty' in c ? null : null;
    setDone({
      method: method!,
      paid: due,
      gave: method === 'cash' ? gave : null,
      change: add.data.change_due_minor,
      invoiceRef: 'empty' in c ? '' : c.invoice_ref,
      fiscal: closedFiscal,
      code: method === 'card' ? code : method === 'qr' ? reference : null,
      printed: 'empty' in c || c.receipt.printer_name !== null ? 'ok' : 'failed',
      at: p.now(),
    });
    if (lane?.key === selKey) setLane(null);
    data.showPayQr(null);
    void loadRows();
    void loadShift();
  };

  const goNext = () => {
    const n = nextRow();
    setDone(null);
    setBill(null);
    setSelKey(null);
    resetPay();
    if (n !== null) void openBill(refOf(n), rowKey(n));
  };
  // D-6: exact / card / QR → next bill after 3 s; never by itself while change is due
  useEffect(() => {
    if (done === null || done.change > 0) return;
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

  const keys = useRef(createDeskKeys());
  const act = useRef<(a: DeskKeyAction) => void>(() => undefined);
  act.current = (a) => {
    switch (a.kind) {
      case 'search_type':
        setSeg('pay');
        setQ((x) => x + a.ch);
        return;
      case 'search_back':
        setQ((x) => x.slice(0, -1));
        return;
      case 'search_clear':
        setQ('');
        return;
      case 'search_open': {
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
        if (done !== null && bill?.splits[0]?.invoice) void data.printBillDocument({ doc: 'receipt', ref_id: bill.splits[0].invoice.invoice_id });
        return;
      case 'scan':
        void data.billByCode(a.code).then((r) => {
          if (!r.ok) return;
          setScanFlash(r.data.identifier);
          void openBill(r.data.bill_ref, Object.values(r.data.bill_ref)[0] as string);
          setTimeout(() => setScanFlash(null), 2000);
        });
        return;
      case 'search_move':
        return;
    }
  };
  // the key clock is the page clock (`now`), the same one a bill's open time is taken from (600 ms lock, D-6)
  const ctxRef = useRef({ phase, openedAt, now: p.now });
  ctxRef.current = { phase, openedAt, now: p.now };
  const flowRef = useRef<Flow>(flow);
  flowRef.current = flow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // lane U2: a flow sheet / dialog owns the keys (its fields type; Esc closes it)
      if (flowRef.current !== null) {
        if (e.key === 'Escape') setFlow(null);
        return;
      }
      const c = ctxRef.current;
      const out = keys.current.feed(e.key, c.now(), { phase: c.phase, billOpenedAt: c.openedAt });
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

  // ---- render
  const takings = {
    card_minor: shift !== null && shift !== 'none' ? shift.takings.filter((x) => x.payment_class === 'digital').reduce((a, x) => a + (x.in_minor ?? 0), 0) : null,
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
        <button type="button" className="tk-btn tk-btn--primary" onClick={() => p.onTool?.('drawer')}>
          <Ico n="lock" />
          {dt('drop.btn')}
        </button>
      </div>
    );

  const laneTimer = lane === null ? '0:00' : mmss(now - lane.since);
  const cardBusy = lane !== null && lane.key !== selKey ? { identifier: lane.identifier, timer: laneTimer } : null;
  const codeBad = method === 'card' && methodMode !== null && code.length > 0 && code.length < 6 ? true : method === 'card' && methodMode !== null && code.length === 6 && !referenceOk(methodMode, code);

  let payCol: ReactNode;
  if (shift === 'none' && p.dayOpen !== false)
    payCol = (
      <OpenShiftCard
        amount={floatAmt}
        chip={floatChip}
        drawerName={p.drawerName}
        sending={sending}
        onChip={(c) => {
          setFloatChip(c);
          setFloatAmt(c === 'empty' ? 0 : minorOf(c));
        }}
        onPad={(k) => {
          setFloatChip(null);
          setFloatAmt((a) => (k === '⌫' ? minorOf(Math.floor(majorOf(a) / 10)) : minorOf(Number(`${majorOf(a)}${k === '00' ? '00' : k}`.slice(0, 7)))));
        }}
        onOpen={async () => {
          setSending(true);
          const r = await data.openShift({ float_minor: floatAmt, as_drawer: true });
          setSending(false);
          if (r.ok) void loadShift();
        }}
      />
    );
  else if (done !== null) {
    const n = nextRow();
    payCol = (
      <PayDone
        method={done.method}
        paid={done.paid}
        gave={done.gave}
        change={done.change}
        invoiceRef={done.invoiceRef}
        fiscalNumber={bill?.splits[0]?.invoice?.fiscal_number ?? done.fiscal}
        code={done.code}
        printed={done.printed}
        next={n?.identifier ?? null}
        waitChange
        nextIn={Math.max(0, 3 - Math.floor((now - done.at) / 1000))}
        onPrintTo={() => undefined}
        onReprint={() => act.current({ kind: 'print_again' })}
        onNext={goNext}
      />
    );
  } else if (bill === null || totals === null) payCol = <PayPick totals={{ cash: { due: null, rate: cashMode?.tax_rate_bp ?? null }, card: { due: null, rate: cardMode?.tax_rate_bp ?? null }, qr: wallets.length ? { due: null, rate: qrMode?.tax_rate_bp ?? null } : null }} disabled why={offline ? 'pay.why.offline' : null} whyDanger onPick={pickMethod} />;
  else if (method === null) payCol = <PayPick totals={totals} disabled={offline || shift === 'none'} why={offline ? 'pay.why.offline' : whyKey} whyDanger={offline} onPick={pickMethod} top={splitTop} footTop={splitFoot} />;
  else if (method === 'cash')
    payCol = (
      <PayCash
        totals={totals}
        due={due}
        gave={gave}
        noteSel={noteSel}
        why={whyKey}
        err={err}
        busy={sending}
        doneDisabled={blockPaid}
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
        err={err}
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
        err={err}
        sending={sending}
        onMethod={pickMethod}
        onWallet={(id) => {
          setWallet(id);
          const wm = wallets.find((x) => x.mode_id === id);
          if (wm && bill) data.showPayQr({ bill_ref: bill.bill_id !== null ? { bill_id: bill.bill_id } : { seating_id: selKey ?? '' }, mode_id: id, amount_minor: dueAt(bill, wm) ?? 0 });
        }}
        onPaid={() => void pay()}
      />
    );

  const billCol =
    bill === null ? (
      <IdleCol />
    ) : (
      <BillCol
        bill={split ? wholeBill(bill) : bill}
        {...(p.flows ? { discountLabel: (c: string) => reasonLabel(c, p.flows!.discountReasons()) } : {})}
        method={method ?? done?.method ?? null}
        methodRate={methodMode?.tax_rate_bp ?? null}
        methodDue={done !== null ? done.paid : method !== null ? (split ? wholeAt(bill, methodMode) : due) : null}
        rates={rates}
        acts={done === null}
        actsDisabled={offline}
        fiscalWaiting={null}
        clock={clock}
        headChip={
          done !== null ? (
            <Chip tone="ok" icon="check">
              <DtText k="done.paid" v={{ n: <Rs m={done.paid} /> }} />
            </Chip>
          ) : rows.some((r) => r.approved && rowKey(r) === selKey) ? (
            <Chip tone="ok" icon="check">
              {dt('desk.badge.approved')}
            </Chip>
          ) : split && bill.splits.some((x) => x.state === 'closed') ? (
            <Chip tone="info" icon="split">
              {dt('desk.badge.partly')}
            </Chip>
          ) : (
            headChip
          )
        }
        onServiceCharge={
          offline || done !== null
            ? null
            : async (on) => {
                const r = await data.setServiceCharge({ bill_ref: bill.bill_id !== null ? { bill_id: bill.bill_id } : { seating_id: selKey ?? '' }, on });
                if (r.ok) {
                  void reread();
                  if (on) {
                    setToast(
                      <>
                        <Ico n="check" /> <DtText k="svc.added" v={{ n: <Num>{bill.identifier}</Num> }} />
                      </>,
                    );
                    setTimeout(() => setToast(null), 4000);
                  }
                }
              }
        }
        onAct={(a) => {
          if (a === 'check') void data.printCheckBill({ bill_ref: bill.bill_id !== null ? { bill_id: bill.bill_id } : { seating_id: selKey ?? '' } });
          else actOn(a);
        }}
      />
    );

  return (
    <div className={`dk-root dk-root--${p.tablet ? 'tablet' : 'kiosk'}`} data-desk-phase={phase}>
      {pre}
      <main className="dk-body">
        <Rail
          rows={rows}
          search={search}
          mode={railMode === 'loading' ? 'normal' : railMode}
          rush={rush}
          now={now}
          asOf={asOf}
          selKey={done !== null ? null : selKey}
          seg={seg}
          paidCount={shift !== null && shift !== 'none' ? shift.bills_count : null}
          cardOn={lane === null ? null : { key: lane.key, timer: laneTimer }}
          takings={takings}
          onPick={(r) => void openBill(refOf(r), rowKey(r))}
          onSeg={setSeg}
          onRetry={() => void loadRows()}
          onSearchFocus={() => undefined}
          onTool={(t) => p.onTool?.(t)}
          waitedMin={Object.fromEntries(Object.entries(askedAt).map(([k, t]) => [k, Math.max(0, Math.floor((now - t) / 60_000))]))}
          showAllRush={showAllRush}
          onMore={() => setShowAllRush(true)}
        />
        {billCol}
        {payCol}
      </main>
      {toast !== null && (
        <div className="tk-toast tk-toast--ok dk-x-toast">
          <span className="grow">{toast}</span>
          <button type="button" className="tk-btn" onClick={() => bill && void data.setServiceCharge({ bill_ref: { bill_id: bill.bill_id ?? '' }, on: false }).then(() => (setToast(null), void reread()))}>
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
      {flow?.kind === 'split' && bill !== null && <SplitSheet bill={bill} busy={flowBusy} onCancel={() => setFlow(null)} onSplit={(x) => void doSplit(x)} />}
      {dialog !== null && <div className="tk-scrim" onClick={() => setDialog(null)} />}
      {dialog?.kind === 'cashok' && (
        <div className="tk-dlg dk-dlg--720" role="dialog">
          <h2>{dt('cashok.title')}</h2>
          <p>
            <DtText k="cashok.p" v={{ g: <Rs m={dialog.gave} />, d: <Rs m={dialog.due} />, c: <Rs m={dialog.change} /> }} />
          </p>
          <div className="tk-dlg__acts">
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" onClick={() => (setDialog(null), setGave(null))}>
              <Ico n="edit" />
              {dt('cashok.fix')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg" onClick={() => (setDialog(null), void pay({ confirmed: true }))}>
              <DtText k="cashok.yes" v={{ c: <Rs m={dialog.change} /> }} />
            </button>
          </div>
        </div>
      )}
      {dialog?.kind === 'declined' && (
        <div className="tk-dlg dk-dlg--700" role="dialog">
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
              }}
            >
              <Ico n="x" />
              {dt('card.failed')}
            </button>
            <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" onClick={() => setDialog(null)}>
              <Ico n="check" />
              {dt('card.code')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
