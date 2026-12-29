import type { ReceiptWire, SupplierWire } from '@pos/events';
import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { useSupplierRead } from '../suppliers/api';
import { Choice, SupplierPicker, TextBox } from '../suppliers/forms';
import { named, rs } from '../suppliers/format';
import type { InventoryApi } from './api';
import type { ReceiveForm, Settle } from './draft';
import { settleChoices, settleOf, type FormItem } from './forms';

// 14 v0.3 P-10, P-19 (picture 38): the supplier of a delivery and how it is paid, on Receive and on a correction.

const NONE: readonly SupplierWire[] = [];

/** the supplier from the list, or a new one; it is kept with its name, so the form reads without the list */
export function SupplierField({ api, goods, bad, onNew, onChange }: { api: InventoryApi; goods: ReceiveForm; bad: string | null; onNew: (name: string, done: (s: { supplier_id: string; name: string }) => void) => void; onChange: (f: ReceiveForm) => void }) {
  const [read] = useSupplierRead(api.suppliers, 'suppliers');
  const list = read.k === 'ready' ? read.data.suppliers : NONE;
  const pick = (s: { supplier_id: string; name: string; cadence?: SupplierWire['cadence'] }) => onChange({ ...goods, supplier: s.name, supplier_id: s.supplier_id, daily: s.cadence === 'daily', settle: undefined });
  return (
    <div className="inv-sup kh">
      <SupplierPicker
        list={list}
        name={goods.supplier}
        value={goods.supplier_id ?? null}
        bad={bad === 'supplier'}
        typed={{ text: goods.supplier, onText: (supplier) => onChange({ ...goods, supplier }) }}
        onPick={(id) => {
          const s = id === null ? undefined : list.find((x) => x.supplier_id === id);
          if (s === undefined) onChange({ ...goods, supplier: '', supplier_id: undefined, daily: undefined, settle: undefined });
          else pick(s);
        }}
        onNew={(name) => onNew(name, pick)}
      />
    </div>
  );
}

/** the four choices; a correction that gives a delivery its first supplier has two (`only`) */
export function SettleField({ goods, items, only, bad, onChange }: { goods: ReceiveForm; items: readonly FormItem[]; only?: readonly Settle[]; bad: string | null; onChange: (f: ReceiveForm) => void }) {
  if (goods.supplier_id === undefined) return null;
  const may = only ?? settleChoices(goods, items);
  const value = settleOf(goods, may);
  return (
    <div className="kh kh-settle" data-settle={value}>
      <h2>{t('kh.settle')}</h2>
      <Choice label={t('kh.settle')} name="settle" value={value} options={may.map((k) => ({ k, text: t(`kh.settle.${k}`), sub: t(`kh.settle.${k}_sub`) }))} onPick={(settle) => onChange({ ...goods, settle })} />
      {value === 'owner' && <TextBox label={t('kh.note')} name="paid-note" max={200} value={goods.paid_note ?? ''} bad={bad === 'paid-note'} onChange={(paid_note) => onChange({ ...goods, paid_note })} />}
    </div>
  );
}

/** 14 P-10: what of this delivery is already paid, before it is undone or given to another supplier */
export function PaidSoFar({ api, event_id, receipt, moved = false }: { api: InventoryApi; event_id: string; receipt: ReceiptWire | undefined; moved?: boolean }) {
  const [read, setRead] = useState<{ of: string; r: ReceiptWire | undefined } | null>(null);
  const known = receipt !== undefined;
  useEffect(() => {
    if (known) return;
    let on = true;
    void api.receipts({ event_id }).then((r) => on && r.ok && setRead({ of: event_id, r: r.data.receipts[0] }));
    return () => {
      on = false;
    };
  }, [api, event_id, known]);
  const r = receipt ?? (read?.of === event_id ? read.r : undefined);
  const paid = r?.bill?.supplier_id == null ? 0 : r.bill.paid_minor;
  if (paid <= 0) return null;
  return (
    <p className="inv-info" role="status" data-paid={paid}>
      {fill(t(moved ? 'kh.move.paid' : 'kh.recv.paid_stays'), { amount: rs(paid), name: named(r?.supplier ?? '') })}
    </p>
  );
}
