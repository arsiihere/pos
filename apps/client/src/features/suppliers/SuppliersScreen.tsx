import { TypedSupplierName, type SupplierOwed, type SuppliersOwedResponse, type SupplierWire } from '@pos/events';
import { useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { useShell } from '../staff/shell/hooks';
import { FormDialog, Page, SendButton, StateLine } from '../inventory/parts';
import { useSend, useSupplierRead, useSupplierReads, whyNot } from './api';
import { AddBillForm, MoveForm, type Moving } from './BillForms';
import { Lock, TextBox } from './forms';
import { day, named, rs } from './format';
import { PettyPage } from './Petty';
import { Failed, SupplierPage, type Reach } from './SupplierPage';
import './styles';

// 14 v0.3 §8 (picture 35): the device's Suppliers screen: whom we owe, the oldest first, and the way to each page.

type View = { k: 'list' } | { k: 'supplier'; id: string; name: string } | { k: 'bill' } | { k: 'loose' } | { k: 'petty' } | { k: 'move'; of: Moving };
const LIST: View = { k: 'list' };

type Loose = SuppliersOwedResponse['no_supplier'][number];
/** P-18: two deliveries of one day are told apart by their goods, the typed name, and who wrote them when */
const looseText = (r: Loose): string => fill(t(r.goods.length === 0 ? 'kh.delivery_of' : 'kh.delivery_goods_of'), { day: day(r.date), goods: r.goods.map(named).join(t('kh.comma')) });
const looseBy = (r: Loose, at: (ms: number) => string): string => [r.typed, r.by_name].filter((x) => x !== null).map(named).concat(named(at(r.recorded_at))).join(t('kh.comma'));

export function SuppliersScreen({ inventory }: { /** this device has the Inventory screen */ inventory: boolean }) {
  const reads = useSupplierReads();
  const [view, setView] = useState<View>(LIST);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [read, again] = useSupplierRead(reads.owed, 'owed', view.k === 'bill' || view.k === 'move');
  const { clock } = useShell();
  const clockOf = (ms: number): string => timeText(ms, clock.utcOffsetMs);
  const reach: Reach = { inventory };
  const done = (to: View) => (text: string) => {
    setSaid(text);
    setView(to);
    void again();
  };
  if (read.k !== 'ready') {
    return (
      <Page title={t('kh.title')}>
        <div className="kh">{read.k === 'error' ? <Failed text={whyNot(read.error)} again={() => void again()} /> : <p>{t('kh.loading')}</p>}</div>
      </Page>
    );
  }
  const data = read.data;
  const list: SupplierWire[] = data.suppliers;
  if (view.k === 'supplier') return <SupplierPage key={view.id} supplier_id={view.id} name={view.name} today={data.today} list={list} reach={reach} onBack={() => setView(LIST)} onGone={() => void again()} />;
  if (view.k === 'petty') return <PettyPage key="petty" onBack={() => setView(LIST)} onGone={() => void again()} />;
  if (view.k === 'bill') {
    return (
      <Page key="bill" title={t('kh.add_bill')} onBack={() => setView(LIST)} backLabel={t('kh.title')}>
        <div className="kh">
          <AddBillForm list={list} supplier_id={null} today={data.today} onCancel={() => (setView(LIST), void again())} onDone={done(LIST)} />
        </div>
      </Page>
    );
  }
  if (view.k === 'move') {
    return (
      <Page key="move" title={t('kh.move')} onBack={() => setView({ k: 'loose' })} backLabel={t('kh.loose')}>
        <div className="kh">
          <MoveForm list={list} of={view.of} onCancel={() => (setView({ k: 'loose' }), void again())} onDone={done(data.no_supplier.length > 1 ? { k: 'loose' } : LIST)} />
        </div>
      </Page>
    );
  }
  if (view.k === 'loose') {
    return (
      <Page key="loose" title={t('kh.loose')} onBack={() => (setSaid(null), setView(LIST))} backLabel={t('kh.title')}>
        <div className="kh">
          {said !== null && <StateLine tone="ok" text={said} />}
          <section className="kh-card kh-narrow">
            <p>{t('kh.loose.about')}</p>
            {data.no_supplier.map((r) => (
              <div className="kh-li" key={r.receipt_event_id} data-loose={r.receipt_event_id}>
                <span>
                  <b>{looseText(r)}</b>
                  <br />
                  <span className="kh-sub">{looseBy(r, clockOf)}</span>
                </span>
                <span className="kh-li__e">
                  {r.amount_minor === null ? <span className="kh-wrn">{t('kh.no_amount')}</span> : <b className="kh-nw">{rs(r.amount_minor)}</b>}
                  <button type="button" className="btn" onClick={() => (setSaid(null), setView({ k: 'move', of: { receipt_event_id: r.receipt_event_id, date: r.date, amount_minor: r.amount_minor, from: null, goods: `${looseText(r)}${t('kh.comma')}${looseBy(r, clockOf)}` } }))}>
                    {t('kh.loose.pick')}
                  </button>
                </span>
              </div>
            ))}
          </section>
        </div>
      </Page>
    );
  }
  return (
    <>
      <List
        data={data}
        said={said}
        onNew={() => setAdding(true)}
        onBill={() => (setSaid(null), setView({ k: 'bill' }))}
        onLoose={() => (setSaid(null), setView({ k: 'loose' }))}
        onPetty={() => (setSaid(null), setView({ k: 'petty' }))}
        onOpen={(s) => (setSaid(null), setView({ k: 'supplier', id: s.supplier_id, name: s.name }))}
      />
      {adding && (
        <NewSupplier
          onOpen={(s) => {
            setAdding(false);
            setView({ k: 'supplier', id: s.supplier_id, name: s.name });
            void again();
          }}
          onClose={() => (setAdding(false), void again())}
          onDone={(s) => {
            setAdding(false);
            setView({ k: 'supplier', id: s.supplier_id, name: s.name });
            void again();
          }}
        />
      )}
    </>
  );
}

function List({ data, said, onNew, onBill, onLoose, onPetty, onOpen }: { data: SuppliersOwedResponse; said: string | null; onNew: () => void; onBill: () => void; onLoose: () => void; onPetty: () => void; onOpen: (s: SupplierOwed) => void }) {
  // the hub's order: the oldest open bill first
  const owed = data.suppliers.filter((s) => s.balance_minor > 0 || (s.balance_minor === 0 && (s.to_follow > 0 || s.waiting !== null)));
  const have = data.suppliers.filter((s) => s.balance_minor < 0);
  const rest = data.suppliers.filter((s) => !owed.includes(s) && !have.includes(s));
  const cards = (title: string, some: readonly SupplierOwed[]) =>
    some.length === 0 ? null : (
      <>
        <h2>{title}</h2>
        <div className="kh-grid">
          {some.map((s) => (
            <Card key={s.supplier_id} s={s} onOpen={() => onOpen(s)} />
          ))}
        </div>
      </>
    );
  return (
    <Page
      title={t('kh.title')}
      right={
        <button type="button" className="kh-new" onClick={onNew}>
          + {t('kh.new_supplier')}
        </button>
      }
    >
      <div className="kh">
        {said !== null && <StateLine tone="ok" text={said} />}
        <section className="kh-card" data-total={data.total_owed_minor}>
          <div className="kh-row">
            <div>
              <p className="kh-sub">{t('kh.we_owe')}</p>
              <div className="kh-big">{rs(data.total_owed_minor)}</div>
              {data.to_follow > 0 && <p className="kh-sub">{data.to_follow === 1 ? t('kh.to_follow_one') : fill(t('kh.to_follow'), { n: String(data.to_follow) })}</p>}
            </div>
            <div className="kh-btns">
              <button type="button" className="btn btn--primary" disabled={!data.suppliers.some((s) => s.active)} onClick={onBill}>
                {t('kh.add_bill')}
              </button>
              <button type="button" className="btn" data-petty-open="" onClick={onPetty}>
                {t('pj.title')}
              </button>
            </div>
          </div>
        </section>
        {data.suppliers.length === 0 && <p>{t('kh.list.none')}</p>}
        {cards(t('kh.list.whom'), owed)}
        {cards(t('kh.list.they_have'), have)}
        {cards(t('kh.list.nothing'), rest)}
        {data.no_supplier.length > 0 && (
          <section className="kh-card kh-row">
            <b>{data.no_supplier.length === 1 ? t('kh.loose.one') : fill(t('kh.loose.many'), { n: String(data.no_supplier.length) })}</b>
            <div className="kh-btns">
              <button type="button" className="btn" onClick={onLoose}>
                {t('kh.look')}
              </button>
            </div>
          </section>
        )}
      </div>
    </Page>
  );
}

function Card({ s, onOpen }: { s: SupplierOwed; onOpen: () => void }) {
  const have = s.balance_minor < 0;
  const under = have
    ? t('kh.list.next_bill')
    : s.open_bills === 0
      ? ''
      : s.open_bills === 1
        ? fill(t('kh.list.bill_one'), { day: s.oldest_open === null ? '' : day(s.oldest_open) })
        : fill(t(s.oldest_open === null ? 'kh.list.bills' : 'kh.list.bills_from'), { n: String(s.open_bills), day: s.oldest_open === null ? '' : day(s.oldest_open) });
  const states: [string, string][] = [
    ...(s.waiting !== null ? [['kh-wrn', t('kh.waiting')] as [string, string]] : []),
    ...(s.late_minor > 0 ? [['kh-red', fill(t('kh.list.late'), { amount: rs(s.late_minor) })] as [string, string]] : []),
    ...(s.to_follow > 0 ? [['kh-wrn', s.to_follow === 1 ? t('kh.list.follow_one') : fill(t('kh.list.follow'), { n: String(s.to_follow) })] as [string, string]] : []),
    ...(have ? [['kh-grn', t('kh.advance')] as [string, string]] : []),
  ];
  return (
    <button type="button" className="kh-card kh-sup" data-supplier={s.supplier_id} onClick={onOpen}>
      <b dir="auto">{s.name}</b>
      <b className={`kh-nw kh-sup__a${have ? ' kh-grn' : ''}`}>{rs(s.balance_minor)}</b>
      <span className="kh-sub">{s.active ? under : t('kh.owner.off')}</span>
      <span className="kh-sup__s">
        {states.map(([tone, text]) => (
          <span key={text} className={tone}>
            {text}
          </span>
        ))}
      </span>
    </button>
  );
}

/** KR-14: the name alone; the owner app completes it */
export function NewSupplier({ start = '', onClose, onDone, onOpen }: { start?: string; onClose: () => void; /** P-3: the way to the one who has this name already */ onOpen?: (s: { supplier_id: string; name: string }) => void; onDone: (s: { supplier_id: string; name: string }) => void }) {
  const send = useSend();
  const [name, setName] = useState(start);
  const [taken, setTaken] = useState<{ supplier_id: string; active: boolean } | null>(null);
  const save = async () => {
    setTaken(null);
    if (name.trim() === '') return send.say(t('kh.f.name_wrong'));
    if (!TypedSupplierName.safeParse(name).success) return send.say(t('kh.f.name_number'));
    const r = await send.run('AddSupplier', { name: name.trim() });
    if (r === null) return;
    if (r.ok) return onDone(r.data as { supplier_id: string; name: string });
    if (r.error.kind !== 'api' || r.error.code !== 'SUPPLIER_NAME_TAKEN') return;
    const { supplier_id, active } = r.error.details as { supplier_id: string; active: boolean };
    setTaken({ supplier_id, active });
    if (!active) send.say(fill(t('kh.pick.off'), { name: named(name.trim()) }));
  };
  return (
    <FormDialog title={t('kh.new_supplier')} cancel={t('common.cancel')} onClose={onClose} error={send.error} busy={send.busy} lost={send.lost} submit={<SendButton label={t('kh.save')} busy={send.busy} running={send.busy} lost={send.lost} onClick={() => void save()} />}>
      <Lock send={send}>
        <TextBox label={t('kh.f.name')} name="name" max={60} value={name} bad={send.error !== null} onChange={(v) => (send.say(null), setTaken(null), setName(v))} />
      </Lock>
      {taken !== null && onOpen !== undefined && (
        <div className="kh-btns">
          <button type="button" className="btn" onClick={() => onOpen({ supplier_id: taken.supplier_id, name: name.trim() })}>
            {fill(t('kh.owner.open_name'), { name: named(name.trim()) })}
          </button>
        </div>
      )}
      <p className="kh-sub">{t('kh.new.help')}</p>
    </FormDialog>
  );
}
