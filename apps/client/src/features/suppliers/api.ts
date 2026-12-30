import {
  SuppliersOwedResponse,
  SuppliersResponse,
  PettyJoinsResponse,
  SupplierStatementResponse,
  SuppliersToPayResponse,
  type AddSupplierBillPayload,
  type AddSupplierPayload,
  type AgreeSupplierBalancePayload,
  type ChangeDeliverySupplierPayload,
  type ClosePurchaseOrderLinesPayload,
  type EnterOpeningBalancePayload,
  type JoinPettyCashPayload,
  type MarkSupplierBillPayload,
  type MovePurchaseOrderPayload,
  type PaySupplierFromCounterPayload,
  type PrintPurchaseOrderPayload,
  type PrintSupplierStatementPayload,
  type RecordSupplierPaymentRequest,
  type ReduceSupplierBillPayload,
  type SendPurchaseOrderPayload,
  type TakeSupplierMoneyBackPayload,
  type UndoSupplierEntryPayload,
  type UnjoinPettyCashPayload,
} from '@pos/events';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { errorKey } from '../../i18n/en';
import type { StaffApi } from '../staff/api';
import { useShell } from '../staff/shell/hooks';
import { named } from './format';

// 14 v0.3 §6 and the commands of §3: the device's supplier calls, over the shell's fetch, session and envelope.

export interface SupplierCommands {
  AddSupplier: AddSupplierPayload;
  EnterOpeningBalance: EnterOpeningBalancePayload;
  AddSupplierBill: AddSupplierBillPayload;
  ReduceSupplierBill: ReduceSupplierBillPayload;
  ChangeDeliverySupplier: ChangeDeliverySupplierPayload;
  AgreeSupplierBalance: AgreeSupplierBalancePayload;
  MarkSupplierBill: MarkSupplierBillPayload;
  PaySupplierFromCounter: PaySupplierFromCounterPayload;
  RecordSupplierPayment: RecordSupplierPaymentRequest;
  TakeSupplierMoneyBack: TakeSupplierMoneyBackPayload;
  UndoSupplierEntry: UndoSupplierEntryPayload;
  PrintSupplierStatement: PrintSupplierStatementPayload;
  WithdrawRequest: { alert_id: string };
  // ⚠️ 15 v0.3 O-31, O-33
  JoinPettyCash: JoinPettyCashPayload;
  UnjoinPettyCash: UnjoinPettyCashPayload;
  // ⚠️ 15 v0.3 O-9 – O-13, O-17: the orders are sent the same way
  SendPurchaseOrder: SendPurchaseOrderPayload;
  MovePurchaseOrder: MovePurchaseOrderPayload;
  ClosePurchaseOrderLines: ClosePurchaseOrderLinesPayload;
  PrintPurchaseOrder: PrintPurchaseOrderPayload;
}
export type Hub = Pick<StaffApi, 'command' | 'query'>;

export const supplierReads = (api: Pick<Hub, 'query'>) => ({
  names: () => api.query('/queries/suppliers', SuppliersResponse),
  owed: () => api.query('/queries/suppliers-owed', SuppliersOwedResponse),
  petty: () => api.query('/queries/petty-joins', PettyJoinsResponse),
  toPay: () => api.query('/queries/suppliers-to-pay', SuppliersToPayResponse),
  statement: (q: { supplier_id: string; from: string; to: string }) => api.query(`/queries/supplier-statement?${new URLSearchParams(q).toString()}`, SupplierStatementResponse),
});

/** why it was not saved, in words */
export function whyNot(e: HubError): string {
  if (e.kind === 'network') return t('inventory.err.network');
  if (e.kind === 'signed_out') return t('inventory.err.signed_out');
  if (e.code === 'PERMISSION_DENIED') return t('inventory.err.permission');
  if (e.code === 'VALIDATION_FAILED') return t('inventory.err.validation');
  if (e.code === 'SHIFT_NOT_OPEN') {
    if (e.details['reason'] !== 'drawer_of_other') return t('kh.err.no_shift');
    const name = e.details['staff_name'];
    return typeof name === 'string' ? t('kh.err.drawer_of').replace('{name}', named(name)) : t('kh.err.drawer_other');
  }
  const key = errorKey(e.code);
  return key === 'errors.UNKNOWN' ? t('inventory.err.generic').replace('{code}', e.code) : t(key);
}

export interface Send {
  busy: boolean;
  /** its last send got no answer: the same tap sends the same entry once more (00's command id) */
  lost: boolean;
  error: string | null;
  say: (error: string | null) => void;
  /** null = one already runs. Only the caller knows what a refusal means, so it is returned as well as said. */
  run: <K extends keyof SupplierCommands>(name: K, payload: SupplierCommands[K]) => Promise<HubResult<unknown> | null>;
}

/** no form stands behind these: after a lost answer the same payload is the same command, another one is its own */
const BY_ITS_KEY: ReadonlySet<string> = new Set(['PrintSupplierStatement', 'PrintPurchaseOrder', 'WithdrawRequest', 'MarkSupplierBill']);

/**
 * One send at a time. After a lost answer the next tap sends that same entry once more, whatever the page behind the form
 * says by now, so it is written once; the form's boxes are locked until an answer is here (`Lock`).
 */
export function useSend(): Send {
  const { api } = useShell();
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [error, say] = useState<string | null>(null);
  const running = useRef(false);
  const last = useRef<{ key: string; id: string; name: keyof SupplierCommands; payload: unknown } | null>(null);
  const run = useCallback<Send['run']>(
    async (name, payload) => {
      if (running.current) return null;
      running.current = true;
      const key = `${name}:${JSON.stringify(payload)}`;
      const mine = last.current !== null && (last.current.key === key || !BY_ITS_KEY.has(name)) ? last.current : { key, id: newUlid(), name, payload };
      last.current = mine;
      setBusy(true);
      say(null);
      const r = await api.command(mine.name, mine.payload, { commandId: mine.id });
      running.current = false;
      const noAnswer = !r.ok && r.error.kind !== 'api';
      if (!noAnswer) last.current = null;
      setLost(noAnswer);
      setBusy(false);
      if (!r.ok) say(whyNot(r.error));
      return r;
    },
    [api],
  );
  return { busy, lost, error, say, run };
}

export type Read<T> = { k: 'loading' } | { k: 'error'; error: HubError } | { k: 'ready'; data: T };
const EVERY_MS = 20_000;
/** the hub said no: what stood here is not this person's any more, or not there (no open shift) */
export const isRefusal = (e: HubError): boolean => e.kind !== 'network' && (e.kind === 'signed_out' || (e.status >= 400 && e.status < 500));

/**
 * A read kept fresh: again after a save here (`again`), when the hub or the page comes back, and every 20 s while the
 * page is seen, for what another tablet wrote. `still`: a form is open; what it was filled from does not move under the
 * person (P-28: the hub says when it is out of date). Without an answer what is shown stays; a refusal takes it away.
 */
export function useSupplierRead<T>(read: () => Promise<HubResult<T>>, key: string, still = false, everyMs = EVERY_MS): [Read<T>, () => Promise<void>] {
  const shell = useShell();
  const [got, setGot] = useState<{ key: string; r: Read<T> }>({ key, r: { k: 'loading' } });
  // an `again` kept from before the period changed reads the period of now
  const now = useRef({ read, key });
  now.current = { read, key };
  const no = useRef(0);
  const again = useCallback(async () => {
    const mine = (no.current += 1);
    const { read: ask, key: of } = now.current;
    const r = await ask();
    if (mine !== no.current) return;
    setGot((was) => {
      if (r.ok) return { key: of, r: { k: 'ready', data: r.data } };
      return was.key === of && was.r.k === 'ready' && !isRefusal(r.error) ? was : { key: of, r: { k: 'error', error: r.error } };
    });
  }, []);
  useEffect(() => {
    void again();
    return () => void (no.current += 1);
  }, [again, key]);
  const { live } = shell as { live: typeof shell.live | undefined };
  useEffect(() => {
    if (still) return;
    const seen = () => document.visibilityState !== 'hidden' && void again();
    const every = window.setInterval(seen, everyMs);
    const off = live?.subscribe((m) => (m.kind === 'reconnect' || m.kind === 'visible') && void again());
    return () => {
      window.clearInterval(every);
      off?.();
    };
  }, [again, still, live, everyMs]);
  return [got.key === key ? got.r : { k: 'loading' }, again];
}

export function useSupplierReads(): ReturnType<typeof supplierReads> {
  const { api } = useShell();
  return useMemo(() => supplierReads(api), [api]);
}
