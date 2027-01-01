import { useRef, useState } from 'react';
import type { HubError } from '../../api/hub-admin';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { errorKey, fill, type MessageKey } from '../../i18n/en';
import { Field, FormDialog, Page, SendButton, StateLine } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import '../suppliers/styles';

// 13 v1.3 §8 "Manager tools → Customers" (12r v0.10 §6.8, 12r-plan 5.1): find a customer (Q3 `customer-search`) and archive
// him (L4), or take him off the blacklist (B-4, command 10: all his open entries, a note is required; 12r QA R-59). `blacklist-customer` holders on a listed device only; the shell's gate and the hub both say so. The look is
// the Suppliers screen's (`.kh-*`, the staff dialog).

interface Found {
  customer_id: string;
  name: string | null;
  primary_phone: string | null;
  blacklisted: boolean;
  orders_count: number;
}
type List = { items: Found[]; more: string | null };

export const ARCHIVE_REASONS = ['privacy_request', 'duplicate', 'other'] as const;
type Reason = (typeof ARCHIVE_REASONS)[number];

function words(e: HubError): string {
  if (e.kind === 'network') return t('inventory.err.network');
  if (e.kind === 'signed_out') return t('inventory.err.signed_out');
  if (e.code === 'VALIDATION_FAILED') return t('cust.type_more');
  if (e.code === 'PERMISSION_DENIED') return t('inventory.err.permission');
  const key = errorKey(e.code);
  return key === 'errors.UNKNOWN' ? t('inventory.err.generic').replace('{code}', e.code) : t(key);
}
const nameOf = (c: Found): string => c.name ?? t('cust.no_name');

export function CustomersScreen({ onBack }: { onBack: () => void }) {
  const { api } = useShell();
  const [q, setQ] = useState('');
  const [list, setList] = useState<List | null>(null);
  const [asked, setAsked] = useState(''); // what `list` answers: "more" goes on with it
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [open, setOpen] = useState<Found | null>(null);
  const [lifting, setLifting] = useState<Found | null>(null);
  const no = useRef(0);

  const search = async (text: string, cursor: string | null) => {
    if (text.length < 2) return setError(t('cust.type_more'));
    const mine = (no.current += 1);
    setBusy(true);
    setError(null);
    setSaid(null);
    const params = new URLSearchParams({ q: text, ...(cursor === null ? {} : { cursor }) });
    const r = await api.page<{ items: Found[] }>(`/queries/customer-search?${params.toString()}`);
    if (mine !== no.current) return;
    setBusy(false);
    if (!r.ok) return setError(words(r.error));
    setAsked(text);
    setList((was) => ({ items: cursor === null || was === null ? r.data.data.items : [...was.items, ...r.data.data.items], more: r.data.next_cursor }));
  };

  return (
    <Page title={t('cust.title')} onBack={onBack} backLabel={t('cust.back')}>
      <div className="kh">
        {said !== null && <StateLine tone="ok" text={said} />}
        <form
          className="kh-card kh-narrow"
          onSubmit={(e) => {
            e.preventDefault();
            void search(q.trim(), null);
          }}
        >
          <Field label={t('cust.find')}>
            <input className="kh-in" name="q" dir="auto" maxLength={40} autoComplete="off" value={q} onChange={(e) => (setError(null), setQ(e.target.value))} />
          </Field>
          {error !== null && <StateLine tone="danger" text={error} />}
          <div className="kh-btns">
            <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy || undefined}>
              {t('cust.search')}
            </button>
          </div>
        </form>
        {list !== null && (
          <section className="kh-card kh-narrow">
            {list.items.length === 0 && <p>{t('cust.none')}</p>}
            {list.items.map((c) => (
              <div className="kh-li" key={c.customer_id} data-customer={c.customer_id}>
                <span>
                  <b dir="auto">{nameOf(c)}</b>
                  <br />
                  <span className="kh-sub">
                    <bdi dir="ltr">{c.primary_phone}</bdi> · {c.orders_count === 1 ? t('cust.order_one') : fill(t('cust.orders'), { n: String(c.orders_count) })}
                  </span>
                  {c.blacklisted && (
                    <>
                      <br />
                      <span className="kh-red">{t('cust.blacklisted')}</span>
                    </>
                  )}
                </span>
                <span className="kh-li__e">
                  {c.blacklisted && (
                    <button type="button" className="btn" onClick={() => (setSaid(null), setLifting(c))}>
                      {t('cust.lift')}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => (setSaid(null), setOpen(c))}>
                    {t('cust.archive')}
                  </button>
                </span>
              </div>
            ))}
            {list.more !== null && (
              <div className="kh-btns">
                <button type="button" className="btn" disabled={busy} onClick={() => void search(asked, list.more)}>
                  {t('cust.more')}
                </button>
              </div>
            )}
          </section>
        )}
      </div>
      {lifting !== null && (
        <LiftDialog
          customer={lifting}
          onClose={() => setLifting(null)}
          onDone={() => {
            setList((was) => (was === null ? null : { ...was, items: was.items.map((c) => (c.customer_id === lifting.customer_id ? { ...c, blacklisted: false } : c)) }));
            setSaid(fill(t('cust.lifted'), { name: nameOf(lifting) }));
            setLifting(null);
          }}
        />
      )}
      {open !== null && (
        <ArchiveDialog
          customer={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setList((was) => (was === null ? null : { ...was, items: was.items.filter((c) => c.customer_id !== open.customer_id) }));
            setSaid(t('cust.archived'));
            setOpen(null);
          }}
        />
      )}
    </Page>
  );
}

/** 13 B-4: every open entry is lifted, with one note */
function LiftDialog({ customer, onClose, onDone }: { customer: Found; onClose: () => void; onDone: () => void }) {
  const { api } = useShell();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useRef({ command: newUlid(), lift: newUlid() });
  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await api.command('LiftCustomerBlacklist', { customer_id: customer.customer_id, lift_id: ids.current.lift, note: note.trim() }, { commandId: ids.current.command });
    setBusy(false);
    if (r.ok) return onDone(); // `changed: false`: somebody else took him off meanwhile
    const noAnswer = r.error.kind !== 'api';
    if (!noAnswer) ids.current = { command: newUlid(), lift: newUlid() };
    setLost(noAnswer);
    setError(words(r.error));
  };
  return (
    <FormDialog
      title={fill(t('cust.lift_ask'), { name: nameOf(customer) })}
      cancel={t('common.cancel')}
      onClose={onClose}
      error={error}
      busy={busy}
      lost={lost}
      submit={<SendButton label={t('cust.lift')} busy={busy} running={busy} lost={lost} disabled={note.trim() === ''} onClick={() => void send()} />}
    >
      <Field label={t('cust.why')}>
        <input className="kh-in" name="lift-note" dir="auto" maxLength={200} autoComplete="off" disabled={lost} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/** §6.8: what is erased, that it cannot be undone, and what stays; the reason is picked, never prefilled. */
function ArchiveDialog({ customer, onClose, onDone }: { customer: Found; onClose: () => void; onDone: () => void }) {
  const { api } = useShell();
  const [reason, setReason] = useState<Reason | null>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useRef(newUlid());
  const send = async () => {
    setBusy(true);
    setError(null);
    const r = await api.command('ArchiveCustomer', { customer_id: customer.customer_id, reason }, { commandId: id.current });
    setBusy(false);
    if (r.ok) return onDone();
    // no answer: the same tap sends the same command again (00's command id); a refusal ends it
    const noAnswer = r.error.kind !== 'api';
    if (!noAnswer) id.current = newUlid();
    setLost(noAnswer);
    setError(words(r.error));
  };
  return (
    <FormDialog
      title={fill(t('cust.ask'), { name: nameOf(customer) })}
      cancel={t('common.cancel')}
      onClose={onClose}
      error={error}
      busy={busy}
      lost={lost}
      submit={<SendButton label={t('cust.archive_go')} busy={busy} running={busy} lost={lost} disabled={reason === null} onClick={() => void send()} />}
    >
      <div className="kh">
        <p>
          <b>{t('cust.erased_t')}</b> {t('cust.erased')}
        </p>
        <p>
          <b>{t('cust.stays_t')}</b> {t('cust.stays')}
        </p>
        <p className="kh-red">{t('cust.no_undo')}</p>
      </div>
      <div className="inv-fld">
        <span className="inv-fld__l">{t('cust.why')}</span>
        <div className="inv-chips" role="group" aria-label={t('cust.why')}>
          {ARCHIVE_REASONS.map((r) => (
            <button key={r} type="button" aria-pressed={reason === r} disabled={lost} onClick={() => setReason(r)}>
              {t(`cust.why.${r}` as MessageKey)}
            </button>
          ))}
        </div>
      </div>
    </FormDialog>
  );
}
