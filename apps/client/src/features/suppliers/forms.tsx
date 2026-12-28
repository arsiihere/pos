import type { SupplierWire } from '@pos/events';
import { useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { Ico } from '../alerts/ui';
import { EntryFirst, Field, FormDialog, HubAway, keepFocus, SendButton, StateLine, useCanSend } from '../inventory/parts';
import { formatRupees } from '../owner/money';
import type { Send } from './api';
import { named } from './format';

// 14 v0.3 §8 (pictures 38 – 43): the boxes the suppliers' forms share.

/** "22,000" or "1,057.50" while typing, up to 999,999,999; an Urdu or Arabic keyboard's digits are digits */
export const typedRupees = (text: string): string => {
  const latin = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 15)).replace(/\u066b/g, '.');
  const [whole = '', ...rest] = latin.split('.');
  const d = whole.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 9);
  const paisa = rest.length === 0 ? '' : `.${rest.join('').replace(/\D/g, '').slice(0, 2)}`;
  return d === '' && paisa === '' ? '' : `${Number(d).toLocaleString('en-US')}${paisa}`;
};
export const minorOf = (text: string): number | null => {
  if (text === '') return null;
  const [whole = '', paisa = ''] = text.replace(/,/g, '').split('.');
  return Number(whole) * 100 + Number(paisa.padEnd(2, '0'));
};
/** an amount that stands, as the box shows it */
export const boxOf = (minor: number): string => (minor <= 0 ? '' : typedRupees(formatRupees(minor)));

/** what was typed stands still while nobody knows whether it was written: the next tap sends exactly that again */
export function Lock({ send, children }: { send: Send; children: ReactNode }) {
  return (
    <fieldset className="kh-lock" disabled={send.lost}>
      {children}
    </fieldset>
  );
}

export function AmountBox({ label, name = 'amount', value, bad = false, onChange }: { label: string; name?: string; value: string; bad?: boolean; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <span className={`kh-in kh-amt${bad ? ' is-bad' : ''}`} dir="ltr">
        <span aria-hidden="true">Rs</span>
        <input name={name} inputMode="decimal" autoComplete="off" aria-invalid={bad || undefined} value={value} onChange={(e) => onChange(typedRupees(e.target.value))} />
      </span>
    </Field>
  );
}

export function TextBox({ label, name, value, max, bad = false, onChange }: { label: string; name: string; value: string; max: number; bad?: boolean; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="kh-in" name={name} dir="auto" maxLength={max} autoComplete="off" aria-invalid={bad || undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export function DateBox({ label, name = 'date', value, min, max, bad = false, onChange }: { label: string; name?: string; value: string; min?: string; max: string; bad?: boolean; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <input className="kh-in" type="date" name={name} min={min} max={max} aria-invalid={bad || undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** one of a few, each a card of its own with what it means */
export function Choice<K extends string>({ label, name, value, options, onPick, three = false }: { label: string; name: string; value: K | null; options: ReadonlyArray<{ k: K; text: string; sub?: string }>; onPick: (k: K) => void; three?: boolean }) {
  return (
    <div className={`kh-seg${three ? ' is-3' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.k} className={o.k === value ? 'is-on' : undefined}>
          <input type="radio" name={name} value={o.k} checked={o.k === value} onChange={() => onPick(o.k)} />
          <span>
            {o.text}
            {o.sub !== undefined && <small>{o.sub}</small>}
          </span>
        </label>
      ))}
    </div>
  );
}

/** the end of a form: what is wrong, then Cancel and the send button, always in view */
export function Foot({ send, label, onCancel, onSend, disabled = false }: { send: Send; label: string; onCancel: () => void; onSend: () => void; disabled?: boolean }) {
  const canSend = useCanSend(send.lost);
  return (
    <div className="kh-ft" onMouseDown={keepFocus}>
      {send.error !== null && <StateLine tone="danger" text={send.error} />}
      {!canSend && <HubAway />}
      <EntryFirst />
      <div className="kh-btns is-fill">
        <button type="button" className="btn" disabled={send.busy} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <SendButton label={label} busy={send.busy} running={send.busy} lost={send.lost} disabled={disabled} onClick={onSend} />
      </div>
    </div>
  );
}

/** a second tap: the careful answer first, the one that sends after it */
export function SureDialog({ title, text, no, yes, send, onNo, onYes }: { title: string; text?: ReactNode; no: string; yes: string; send: Send; onNo: () => void; onYes: () => void }) {
  return (
    <FormDialog title={title} onClose={onNo} error={send.error} cancel={no} busy={send.busy} lost={send.lost} submit={<SendButton label={yes} busy={send.busy} running={send.busy} lost={send.lost} onClick={onYes} />}>
      {text !== undefined && <p className="kh-ask">{text}</p>}
    </FormDialog>
  );
}

const key = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** P-19, KR-14: search the list; a name that is not in it can be added at once ("New supplier: Ali") */
export function SupplierPicker({ typed = null, name, list, value, bad = false, but, onPick, onNew }: { /** what stands in the search box, when the form keeps it */ typed?: { text: string; onText: (v: string) => void } | null; /** the picked one's name, while the list is not read */ name?: string; list: readonly SupplierWire[]; value: string | null; bad?: boolean; /** not this one (P-17) */ but?: string | null; onPick: (id: string | null) => void; onNew?: ((name: string) => void) | undefined }) {
  const [own, setOwn] = useState('');
  const [text, setText] = typed === null ? [own, setOwn] : [typed.text, typed.onText];
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const picked = value === null ? undefined : (list.find((s) => s.supplier_id === value) ?? (name === undefined ? undefined : { name }));
  if (picked !== undefined) {
    return (
      <div className="inv-fld inv-pick is-on" data-supplier-pick="">
        <span className="inv-fld__l">{t('kh.supplier')}</span>
        <div className="inv-pick__on">
          <b dir="auto">{picked.name}</b>
          <button
            type="button"
            onClick={() => {
              onPick(null);
              if (typed === null) setText('');
              setOpen(true);
              requestAnimationFrame(() => box.current?.focus());
            }}
          >
            {t('inventory.pick.change')}
          </button>
        </div>
      </div>
    );
  }
  const needle = key(text);
  const may = list.filter((s) => s.active && s.supplier_id !== but);
  const found = may.filter((s) => needle === '' || key(s.name).includes(needle));
  const off = needle === '' ? undefined : list.find((s) => !s.active && key(s.name) === needle);
  const isNew = onNew !== undefined && needle !== '' && !list.some((s) => key(s.name) === needle);
  return (
    <div className="inv-fld inv-pick" data-supplier-pick="" onBlur={(e) => e.relatedTarget !== null && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <label className="inv-pick__s">
        <span className="inv-fld__l">{t('kh.supplier')}</span>
        <span className="inv-pick__in">
          <Ico name="search" />
          <input ref={box} name="supplier" type="text" dir="auto" maxLength={60} autoComplete="off" aria-invalid={bad || undefined} placeholder={t('kh.pick.search')} value={text} onFocus={() => setOpen(true)} onChange={(e) => setText(e.target.value)} />
        </span>
      </label>
      {(open || needle !== '') && (
        <ul className="inv-pick__l">
          {found.map((s) => (
            <li key={s.supplier_id}>
              <button type="button" data-pick={s.supplier_id} onClick={() => onPick(s.supplier_id)}>
                <b dir="auto">{s.name}</b>
              </button>
            </li>
          ))}
          {isNew && (
            <li>
              <button type="button" data-new-supplier="" onClick={() => onNew(text.trim().replace(/\s+/g, ' '))}>
                <b>+ {fill(t('kh.pick.new'), { name: named(text.trim()) })}</b>
              </button>
            </li>
          )}
          {off !== undefined && <li className="inv-pick__g">{fill(t('kh.pick.off'), { name: named(off.name) })}</li>}
          {found.length === 0 && !isNew && off === undefined && <li className="inv-pick__g">{t('kh.pick.none')}</li>}
        </ul>
      )}
    </div>
  );
}
