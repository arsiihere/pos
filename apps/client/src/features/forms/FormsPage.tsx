import type { AnyFormWire, FormsData, SharedFormWire } from '@pos/events';
import { useEffect, useRef, useState } from 'react';
import { navigate } from '../../app/router';
import { t } from '../../i18n';
import { Page } from '../inventory/parts';
import { useShell } from '../staff/shell/hooks';
import { AnyForm } from './AnyForm';
import { EVERY_MS, LOST_MS, useForms } from './api';
import { SharedForm } from './SharedForm';
import { count, day as dayText, ltr, tf } from './words';
import './styles';

// 17 v0.4 C-25, §8.2 (pictures 83 – 87): `#/forms` and `#/forms/<form_id>`, with `?from=` for the way back.

export type From = 'inventory' | 'manager' | 'day-close';
const FROM: Record<From, () => string> = { inventory: () => t('inventory.title'), manager: () => t('shell.manager.title'), 'day-close': () => t('billing.dayclose.nav') };
export const fromOf = (route: string): From | null => {
  const f = new URLSearchParams(route.split('?')[1] ?? '').get('from');
  return f !== null && f in FROM ? (f as From) : null;
};
export const formsHref = (from: From, form_id?: string): string => `/forms${form_id === undefined ? '' : `/${encodeURIComponent(form_id)}`}?from=${from}`;

export function FormsPage({ route, home }: { route: string; /** where it goes back to when the address does not say */ home: From }) {
  const shell = useShell();
  const from = fromOf(route) ?? home;
  const id = /^\/forms\/([^/?]+)/.exec(route)?.[1];
  const form_id = id === undefined ? null : decodeURIComponent(id);
  const [lost, setLost] = useState(false);
  const [read, again] = useForms(lost ? LOST_MS : EVERY_MS);
  useEffect(() => setLost(false), [read]);
  const back = () => navigate(form_id === null ? `/${from}` : formsHref(from));
  const data = read.k === 'ready' ? read.data : null;
  // C-13: a shared form belongs to the day it was opened on; another day's is not filled by mistake
  const openedOn = useRef<{ form: string | null; day: string } | null>(null);
  if (data !== null && openedOn.current?.form !== form_id) openedOn.current = { form: form_id, day: data.business_day_id };
  const one = form_id === null ? null : (data?.forms.find((f) => f.form.form_id === form_id) ?? null);
  // P9-27: an any-time form that stood here and is gone was deleted (t-51); t-55 is for an address that never had one
  const stood = useRef<{ form: string; name: string } | null>(null);
  if (one?.kind === 'any') stood.current = { form: one.form.form_id, name: one.form.name };
  const deleted = one === null && form_id !== null && stood.current?.form === form_id ? stood.current : null;
  const title = one?.form.name ?? deleted?.name ?? tf('title');
  const right = data === null ? undefined : <span>{tf(data.state === 'open' ? 'day_open' : 'day_closed', { date: `${dayText(data.business_date)}${data.session_no > 1 ? ` ${ltr(`(${data.session_no})`)}` : ''}` })}</span>;
  return (
    <Page key={form_id ?? 'list'} title={title} onBack={back} backLabel={form_id === null ? FROM[from]() : tf('title')} right={right}>
      <div className="kh tf">
        {!shell.online && (
          <div className="kh-note tf-away" role="status">
            <b>{tf('away')}</b>
          </div>
        )}
        {read.k === 'loading' && <p>{t('kh.loading')}</p>}
        {read.k === 'error' && (
          <div className="kh-note" role="alert">
            <b>{tf('not_checked')}</b>
            <div className="kh-btns">
              <button type="button" className="btn" onClick={() => void again()}>
                {t('inventory.retry')}
              </button>
            </div>
          </div>
        )}
        {read.k === 'ready' && form_id === null && <List data={data} onOpen={(f) => navigate(formsHref(from, f))} />}
        {read.k === 'ready' && form_id !== null && one === null && (
          <div className="kh-note" role="status">
            <b>{tf(deleted === null ? 'no_form' : 'form_gone')}</b>
          </div>
        )}
        {data !== null && one?.kind === 'shared' &&
          (openedOn.current?.day === data.business_day_id ? (
            <SharedForm day={data} of={one} onLost={setLost} again={again} />
          ) : (
            <div className="kh-note" role="status">
              <b>{tf('too_late')}</b>
            </div>
          ))}
        {data !== null && one?.kind === 'any' && <AnyForm key={`${one.form.form_id}:${shell.me?.staff_id ?? ''}`} day={data} of={one} againForms={again} />}
      </div>
    </Page>
  );
}

function sharedState(f: SharedFormWire): { text: string; tone: string } {
  const look = f.look > 0 ? ` · ${count('look', f.look)}` : '';
  return f.missing > 0 ? { text: count('not_filled', f.missing) + look, tone: 'kh-wrn' } : { text: `✓ ${tf('all_filled')}${look}`, tone: f.look > 0 ? 'kh-wrn' : 'kh-grn' };
}
const anyState = (f: AnyFormWire): { text: string; tone: string } => ({ text: f.sent === 0 ? tf('sent_none') : count('sent_n', f.sent), tone: 'kh-sub' });

function List({ data, onOpen }: { data: FormsData | null; onOpen: (form_id: string) => void }) {
  const forms = data?.forms ?? [];
  const group = (when: 'opening' | 'closing' | 'any') => {
    const some = forms.filter((f) => f.form.when === when);
    if (some.length === 0) return null;
    return (
      <section className="kh-card tf-list" key={when} data-when={when}>
        <h2>{tf(when)}</h2>
        {some.map((f) => {
          const s = f.kind === 'shared' ? sharedState(f) : anyState(f);
          return (
            <div className="kh-li" key={f.form.form_id}>
              <span>
                <b dir="auto">{f.form.name}</b>
                <br />
                <span className={s.tone}>{s.text}</span>
              </span>
              <button type="button" className="btn" data-open-form={f.form.form_id} aria-label={`${tf('open')}: ${f.form.name}`} onClick={() => onOpen(f.form.form_id)}>
                {tf('open')}
              </button>
            </div>
          );
        })}
      </section>
    );
  };
  const left = [group('opening'), group('closing')];
  const any = group('any');
  return (
    <>
      {data !== null && data.left_out > 0 && (
        <div className="kh-note" role="status">
          <b>{tf('left_out')}</b>
        </div>
      )}
      {forms.length === 0 && (data === null || data.left_out === 0) && <p>{tf('none')}</p>}
      <div className="tf-cols">
        {left.some((x) => x !== null) && <div className="tf-stack">{left}</div>}
        {any}
      </div>
    </>
  );
}
