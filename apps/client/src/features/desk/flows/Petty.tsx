import { useEffect, useState, type ReactNode } from 'react';
import { dt, DtText, TText, type DeskKey } from '../i18n';
import { Ico, Rs, Tm } from '../parts';
import type { AdvancesToday } from '../data/types';
import type { DrawerReason, PettyPayload } from '../data/flows-types';
import { AskCard, Dlg, minorOfText, Reasons, SegLocal, Sheet, Waiting, WaitingFoot } from './parts';
import { NoteField, noteNeeded, noteReady } from '../reason-note';

// 05 v1.0.43 DU-19 (frames PettySheet, PettyWaiting, PettyAdvance, AdvanceSettle, DrawerOpen, CashDropSheet;
// gen/frames_flows.py `petty_*`, `drawer`; frames_r2.py `petty_advance`, `advance_settle`; frames_more.py `drop_sheet`):
// petty cash out / in up to the branch limit at once (R2-7, `limits.petty_cash_limit_minor`, DB-20), above it a
// manager; a staff advance never to yourself, the cap line live (`advances-today`, DB-18), always a manager (DG-1 –
// DG-4); a settle always a manager (DG-3); Open drawer with a reason (G-17); a cash drop with a bag no., a manager
// confirms (DB-9). Every limit comes from the shift view, never a constant.

/** settings `petty_categories` ids → the hand-off keys (any other shows its own name, owner data) */
// ⚠️ 05 v1.0.79 QA18-7: + the built-in "Staff advance" category (Urdu: عملے کو ایڈوانس, never the English data name)
const CAT_KEY: Record<string, DeskKey> = { ice: 'petty.c.ice', supplies: 'petty.c.supplies', gas: 'petty.c.gas', transport: 'petty.c.transport', utilities: 'petty.c.utilities', staff_advance: 'petty.adv', other: 'petty.c.other' };
/** a petty-cash category's label: a built-in one in the reader's language, the owner's own as named */
export const categoryLabel = (c: { category_id: string; name: string }): string => (CAT_KEY[c.category_id] ? dt(CAT_KEY[c.category_id]!) : c.name);

/** ⚠️ 05 v1.0.58 QA6 NIT ("Cash-in shows cash-out reasons"): the spending reasons of the hand-off (ice, supplies, gas,
 *  transport, utilities) are cash OUT only — Cash in lists the owner's other categories and "Other" (all of them when
 *  that would leave none). The settings carry no direction (01), so the known spending ids decide. */
const SPEND_ONLY = new Set(['ice', 'supplies', 'gas', 'transport', 'utilities']);
export function categoriesFor<C extends { category_id: string }>(tab: 'out' | 'in' | 'adv', all: readonly C[]): C[] {
  if (tab !== 'in') return [...all];
  const kept = all.filter((c) => !SPEND_ONLY.has(c.category_id));
  return kept.length > 0 ? kept : [...all];
}

/** "50,000" while typing rupees */
const grouped = (s: string) => {
  const d = s.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 7);
  return d === '' ? '' : Number(d).toLocaleString('en-US');
};

function AmountIn({ label, value, onChange, focus = true, icon = 'cash' }: { label: DeskKey; value: string; onChange: (v: string) => void; focus?: boolean; icon?: 'cash' | 'bill' }) {
  return (
    <div className="dk-fld">
      <label>{dt(label)}</label>
      {/* ⚠️ 05 v1.0.48 QB-11 (R2-26): a tap anywhere on the box puts the cursor in the field */}
      <div className={`dk-in${focus ? ' is-focus' : ''}`} onClick={(e) => e.currentTarget.querySelector('input')?.focus()}>
        <Ico n={icon} />
        <input className="money" dir="ltr" inputMode="numeric" aria-label={dt(label)} placeholder="Rs 0" value={value} onChange={(e) => onChange(grouped(e.currentTarget.value))} />
      </div>
    </div>
  );
}

function TextIn({ label, value, onChange, mono }: { label: DeskKey; value: string; onChange: (v: string) => void; mono?: boolean }) {
  return (
    <div className="dk-fld">
      <label>{dt(label)}</label>
      <div className="dk-in">
        <input className={mono ? 'mono' : undefined} dir={mono ? 'ltr' : 'auto'} aria-label={dt(label)} maxLength={mono ? 20 : 200} value={value} onChange={(e) => onChange(e.currentTarget.value)} />
      </div>
    </div>
  );
}

const Err = ({ err }: { err: ReactNode | null }) =>
  err === null ? null : (
    <div className="dk-why dk-why--danger">
      <Ico n="warn" />
      {err}
    </div>
  );

export type PettyTab = 'out' | 'in' | 'adv';

export interface PettyProps {
  /** "Since 12:45 PM · Counter 1 drawer · started with Rs 5,000" */
  sub: ReactNode;
  limit: number;
  /** ⚠️ 05 v1.0.52 QA4-21 (R4-21): the shift's cash out already recorded without a manager (the hub's sum) */
  used?: number;
  categories: Array<{ category_id: string; name: string }>;
  people: Array<{ staff_id: string; name: string }> | null;
  meId: string | null;
  advances: (staff_id: string) => Promise<AdvancesToday | null>;
  waitingMin: number | null;
  /** ⚠️ 05 v1.0.48 QB-7 (R2-8): who the hub sent the request to (the raise's `sent_to`) */
  sentTo?: string[];
  busy: boolean;
  err: ReactNode | null;
  onClose: () => void;
  onRecord: (p: PettyPayload) => void;
  onWithdraw: () => void;
  onSettle: (a: { entry_id: string; amount_minor: number; recorded_at: number; name: string }) => void;
}

export function PettySheet(p: PettyProps) {
  const [tab, setTab] = useState<PettyTab>('out');
  const [cat, setCat] = useState<string | null>(null);
  const [amt, setAmt] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [adv, setAdv] = useState<AdvancesToday | null>(null);
  const amount = minorOfText(amt);
  const waiting = p.waitingMin !== null;
  useEffect(() => {
    if (who === null) return setAdv(null);
    let live = true;
    void p.advances(who).then((a) => live && setAdv(a));
    return () => void (live = false);
  }, [who]);
  const name = p.people?.find((x) => x.staff_id === who)?.name ?? '';

  let body: ReactNode;
  let foot: ReactNode;
  if (tab === 'adv') {
    const over = adv !== null && amount !== null && amount > adv.left_minor;
    const ready = !waiting && !p.busy && who !== null && amount !== null && amount > 0 && !over && adv !== null;
    body = (
      <>
        <div className="dk-fld">
          <label>{dt('adv.to')}</label>
          <div className="dk-reasons dk-reasons--5">
            {(p.people ?? []).map((x) =>
              x.staff_id === p.meId ? (
                <button key={x.staff_id} type="button" aria-disabled="true">
                  {x.name}
                  <small className="dk-u2-self">{dt('adv.self')}</small>
                </button>
              ) : (
                <button key={x.staff_id} type="button" className={x.staff_id === who ? 'is-sel' : ''} onClick={() => !waiting && setWho(x.staff_id)}>
                  {x.name}
                </button>
              ),
            )}
          </div>
        </div>
        <AmountIn label="petty.amount" value={amt} onChange={(v) => !waiting && setAmt(v)} />
        {adv !== null &&
          (over ? (
            <div className="dk-why dk-why--danger">
              <Ico n="warn" />
              <DtText k="adv.cap_over" v={{ n: name, l: <Rs m={adv.left_minor} /> }} />
            </div>
          ) : (
            <div className="dk-why dk-u2-ok">
              <Ico n="checkc" />
              <DtText k="adv.today" v={{ n: name, m: <Rs m={adv.used_minor} />, c: <Rs m={adv.cap_minor} />, l: <Rs m={adv.left_minor} /> }} />
            </div>
          ))}
        {adv?.open_advances.map((a) => (
          <div key={a.entry_id} className="dk-kv">
            {dt('adv.open')} · {a.recipient_name} <Rs m={a.amount_minor} />
            <button type="button" className="tk-btn dk-x-h48" onClick={() => p.onSettle({ entry_id: a.entry_id, amount_minor: a.amount_minor, recorded_at: a.recorded_at, name: a.recipient_name ?? '' })}>
              {dt('adv.settle')}
            </button>
          </div>
        ))}
        <TextIn label="common.note" value={note} onChange={setNote} />
        <Err err={p.err} />
        {waiting ? <Waiting min={p.waitingMin!} onWithdraw={p.onWithdraw} {...(p.sentTo ? { sentTo: p.sentTo } : {})} /> : <AskCard icon="shield" title="adv.always" sub="mgr.answer_phone" />}
      </>
    );
    foot = waiting ? (
      <WaitingFoot onClose={p.onClose} />
    ) : (
      <>
        <button type="button" className="tk-btn tk-btn--lg" onClick={p.onClose}>
          {dt('common.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && p.onRecord({ kind: 'advance', amount_minor: amount!, advance_staff_id: who!, ...(note.trim() ? { note: note.trim() } : {}) })}>
          <Ico n="shield" />
          <DtText k="adv.ask" v={{ n: <Rs m={amount ?? 0} />, m: name }} />
        </button>
      </>
    );
  } else {
    // ⚠️ 05 v1.0.52 QA4-21 (R4-21, QD-2): the limit is per shift — the second Rs 5,000 asks a manager, and says so
    const used = tab === 'out' ? (p.used ?? 0) : 0;
    const over = amount !== null && used + amount > p.limit;
    const ready = !waiting && !p.busy && cat !== null && amount !== null && amount > 0;
    body = (
      <>
        <div className="dk-fld">
          <label>{dt('petty.what')}</label>
          <Reasons items={categoriesFor(tab, p.categories).map((c) => [c.category_id, categoryLabel(c)] as [string, ReactNode])} sel={cat} onSel={(c) => !waiting && setCat(c)} />
        </div>
        <AmountIn label="petty.amount" value={amt} onChange={(v) => !waiting && setAmt(v)} />
        {tab === 'out' && <TextIn label="petty.to" value={to} onChange={setTo} />}
        {over ? (
          <div className="dk-why">
            <Ico n="shield" />
            <DtText k="petty.limit_over" v={{ n: <Rs m={p.limit} /> }} />
          </div>
        ) : (
          <div className="dk-why dk-u2-ok">
            <Ico n="checkc" />
            {used > 0 ? <TText k="billing.desk.petty_used" v={{ n: <Rs m={p.limit} />, u: <Rs m={used} /> }} /> : <DtText k="petty.limit_ok" v={{ n: <Rs m={p.limit} /> }} />}
          </div>
        )}
        <Err err={p.err} />
        {waiting && <Waiting min={p.waitingMin!} onWithdraw={p.onWithdraw} {...(p.sentTo ? { sentTo: p.sentTo } : {})} />}
      </>
    );
    foot = waiting ? (
      <WaitingFoot onClose={p.onClose} />
    ) : (
      <>
        <button type="button" className="tk-btn tk-btn--lg" onClick={p.onClose}>
          {dt('common.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && p.onRecord({ kind: tab, amount_minor: amount!, category_id: cat!, ...(tab === 'out' && to.trim() ? { paid_to: to.trim() } : {}) })}>
          <Ico n={over ? 'shield' : 'drawer'} />
          {tab === 'out' && over ? (
            // ⚠️ 05 v1.0.52 QA4-21 (R4-21): above the limit it asks a manager — never "Take out · open drawer"
            <TText k="billing.desk.petty_ask" v={{ n: <Rs m={amount ?? 0} /> }} />
          ) : tab === 'out' ? (
            <DtText k="petty.save" v={{ n: <Rs m={amount ?? 0} /> }} />
          ) : (
            // urdu-todo: no hand-off key for "Put in {n}"; the tab's own label and the amount
            <>
              {dt('petty.in')} · <Rs m={amount ?? 0} />
            </>
          )}
        </button>
      </>
    );
  }

  return (
    <Sheet title={dt('petty.title')} sub={p.sub} width={tab === 'adv' ? 900 : 820} onClose={p.onClose} foot={foot}>
      <SegLocal<PettyTab>
        items={[
          ['out', dt('petty.out')],
          ['in', dt('petty.in')],
          ['adv', dt('petty.adv')],
        ]}
        sel={tab}
        onSel={(k) => {
          if (waiting) return;
          setTab(k);
          setAmt('');
        }}
      />
      {body}
    </Sheet>
  );
}

/** AdvanceSettle: what came back + what was spent, a manager says yes (DG-3) */
export function SettleSheet({ a, clock, waitingMin, busy, err, onClose, onAsk, onWithdraw }: { a: { entry_id: string; amount_minor: number; recorded_at: number; name: string }; clock: (ms: number) => string; waitingMin: number | null; busy: boolean; err: ReactNode | null; onClose: () => void; onAsk: (p: { entry_id: string; returned_minor: number; spent_minor: number; note?: string }) => void; onWithdraw: () => void }) {
  const [back, setBack] = useState('');
  const [spent, setSpent] = useState(grouped(String(a.amount_minor / 100)));
  const [note, setNote] = useState('');
  const b = minorOfText(back) ?? 0;
  const sp = minorOfText(spent) ?? 0;
  const waiting = waitingMin !== null;
  const ready = !waiting && !busy && b + sp === a.amount_minor;
  return (
    <Sheet
      title={dt('adv.settle_t')}
      sub={
        <>
          {dt('adv.open')} · {a.name} <Rs m={a.amount_minor} />
        </>
      }
      width={820}
      onClose={onClose}
      foot={
        waiting ? (
          <WaitingFoot onClose={onClose} />
        ) : (
          <>
            <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
              {dt('common.cancel')}
            </button>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && onAsk({ entry_id: a.entry_id, returned_minor: b, spent_minor: sp, ...(note.trim() ? { note: note.trim() } : {}) })}>
              <Ico n="shield" />
              {dt('adv.settle_btn')}
            </button>
          </>
        )
      }
    >
      <p className="muted dk-x-p17">
        <DtText k="adv.settle_p" v={{ n: a.name, m: <Rs m={a.amount_minor} />, t: <Tm>{clock(a.recorded_at)}</Tm> }} />
      </p>
      <div className="dk-grid2 dk-u2-gap16">
        <AmountIn
          label="adv.returned"
          value={back}
          onChange={(v) => {
            if (waiting) return;
            setBack(v);
            const left = a.amount_minor - (minorOfText(v) ?? 0);
            setSpent(left >= 0 ? grouped(String(left / 100)) : '0');
          }}
        />
        <AmountIn label="adv.spent" icon="bill" focus={false} value={spent} onChange={(v) => !waiting && setSpent(v)} />
      </div>
      <TextIn label="common.note" value={note} onChange={setNote} />
      <Err err={err} />
      {waiting && <Waiting min={waitingMin!} onWithdraw={onWithdraw} />}
    </Sheet>
  );
}

const DRAWER: Array<[DrawerReason, DeskKey]> = [
  ['change_for_customer', 'drawer.r.change'],
  ['check_cash', 'drawer.r.check'],
  ['other', 'drawer.r.other'],
];

/**
 * ⚠️ 05 v1.0.88 QA24-12: "Other" asks its note here (the hub refuses an open-drawer "Other" without one: §6.10) — the
 * one rule of a reason's note (reason-note.tsx) drives the field's label and the Open button; the note goes with it.
 */
export function DrawerDialog({ busy, err, onClose, onOpen }: { busy: boolean; err: ReactNode | null; onClose: () => void; onOpen: (r: DrawerReason, note: string | null) => void }) {
  const [r, setR] = useState<DrawerReason | null>(null);
  const [note, setNote] = useState('');
  const ready = noteReady(r, note) && !busy;
  return (
    <Dlg
      title={dt('drawer.title')}
      p={dt('drawer.p')}
      width={680}
      onClose={onClose}
      acts={
        <>
          <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
            {dt('common.cancel')}
          </button>
          <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && onOpen(r!, note.trim() === '' ? null : note.trim())}>
            <Ico n="drawer" />
            {dt('drawer.go')}
          </button>
        </>
      }
    >
      <Reasons items={DRAWER.map(([c, k]) => [c, dt(k)] as [DrawerReason, ReactNode])} sel={r} onSel={setR} />
      {noteNeeded(r) && <NoteField needed reasonLabel={dt('drawer.r.other')} value={note} autoFocus onChange={setNote} />}
      <Err err={err} />
    </Dlg>
  );
}

/**
 * ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling 2026-12-02, reverses R5-22): the quick amounts are plain fixed values — Rs 5,000,
 * Rs 10,000, Rs 20,000 — never capped to the drawer: the cashier never sees what the drawer should hold (blind count,
 * B23). ⚠️ 05 v1.0.59 QA7-5 (R7-5): a drop is never refused at the ask; only the approval checks it (the manager's card
 * shows the drawer).
 */
export const DROP_CHIPS: readonly number[] = [500_000, 1_000_000, 2_000_000];

export function DropSheet({ sub, waitingMin, busy, err, onClose, onDrop, onWithdraw }: { sub: ReactNode; waitingMin: number | null; busy: boolean; err: ReactNode | null; onClose: () => void; onDrop: (p: PettyPayload) => void; onWithdraw: () => void }) {
  const [amt, setAmt] = useState('');
  const [bag, setBag] = useState('');
  const amount = minorOfText(amt);
  const waiting = waitingMin !== null;
  const ready = !waiting && !busy && amount !== null && amount > 0 && bag.trim() !== '';
  return (
    <Sheet
      title={dt('drop.title')}
      sub={sub}
      width={780}
      onClose={onClose}
      foot={
        waiting ? (
          <WaitingFoot onClose={onClose} />
        ) : (
          <>
            <button type="button" className="tk-btn tk-btn--lg" onClick={onClose}>
              {dt('common.cancel')}
            </button>
            <button type="button" className="tk-btn tk-btn--xl tk-btn--primary" {...(ready ? {} : { 'aria-disabled': true as const })} onClick={() => ready && onDrop({ kind: 'drop', amount_minor: amount!, bag_no: bag.trim() })}>
              <Ico n="drawer" />
              <DtText k="drop.go" v={{ n: <Rs m={amount ?? 0} /> }} />
            </button>
          </>
        )
      }
    >
      <p className="muted dk-x-p17">{dt('drop.p')}</p>
      <AmountIn label="drop.amount" value={amt} onChange={(v) => !waiting && setAmt(v)} />
      <div className="dk-chips">
        {DROP_CHIPS.map((c) => (
          <button key={c} type="button" className={amount === c ? 'is-sel' : ''} dir="ltr" onClick={() => !waiting && setAmt(grouped(String(c / 100)))}>
            {`Rs ${(c / 100).toLocaleString('en-US')}`}
          </button>
        ))}
      </div>
      <TextIn label="drop.bag" value={bag} onChange={setBag} mono />
      <Err err={err} />
      {/* ⚠️ 05 v1.0.59 QA7-5 (R7-5): never refused at the ask; it always goes to a manager — "Sent to a manager" */}
      {waiting ? <Waiting min={waitingMin!} onWithdraw={onWithdraw} anyManager /> : <AskCard icon="phone" title="disc.needs" />}
    </Sheet>
  );
}
