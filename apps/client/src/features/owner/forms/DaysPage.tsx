import { needsNote, type Form, type FormField, type FormValue } from '@pos/domain';
import type { FormDayData, FormDaysData } from '@pos/events';
import type { ReactNode } from 'react';
import { useMedia } from '../../../app/phone';
import { Banner } from '../../../components/Banner';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { BackLink } from '../c01';
import { Page } from '../Shell';
import { dayText } from '../stock-shortage/texts';
import { useMinuteRead } from '../useMinuteRead';
import { BranchEnd, Chevron, Tabs, type BranchProps } from './FormsPage';
import { AsOf, Dots, limitsNode, sentText, timeNode, Value } from './texts';

type Listed = FormDaysData['days'][number];
type DayForms = NonNullable<FormDayData['forms']>;
type Said = { value?: FormValue | undefined; note?: string | undefined; cut?: true | undefined };

/** no room for two columns beside the owner app's menu (P9-20); owner-forms-17.css has the same width */
export const ONE_COLUMN = '(max-width: 1000px)';

// 17 v0.4 C-31 to C-34, picture 81: the last 14 business dates; a day is read when it is opened. On a wide screen it
// stands beside the list, and the newest day that has something is open already.
export function DaysPage({ api, branchId, branchIds, onBranch, dayId }: BranchProps & { dayId: string | null }) {
  const narrow = useMedia(ONE_COLUMN);
  const { data, error } = useMinuteRead(() => api.getFormDays(branchId), [api, branchId]);
  const listed = data?.days.find((d) => d.business_day_id === dayId);
  const open = dayId ?? (narrow ? null : (data?.days.find((d) => d.forms === 'known')?.business_day_id ?? null));
  // the open day is one of the branch of before: the other branch starts as when the page is opened
  const onOther = (branch: string) => {
    if (dayId !== null) window.location.hash = '#/forms/days';
    onBranch(branch);
  };
  if (narrow && dayId !== null) {
    return (
      <Page api={api} title={listed === undefined ? t('tfo.days') : dayText(listed)} start={<BackLink href="#/forms/days" list={t('tfo.days')} label={t('tfo.days')} />}>
        <div className="tfo">
          <OneDay key={dayId} api={api} branchId={branchId} dayId={dayId} />
        </div>
      </Page>
    );
  }
  return (
    <Page api={api} title={t('tfo.title')} end={<BranchEnd branchId={branchId} branchIds={branchIds} onBranch={onOther} />}>
      <div className="tfo">
        <Tabs on="days" />
        {error !== null && <Banner tone="danger" text={error} />}
        {data === null ? (
          error === null && <Skeleton lines={6} />
        ) : (
          <div className="tfo-cols">
            <section className="tfo-card">
              <AsOf data={data} />
              {data.days.length === 0 ? (
                <p>{t('tfo.no_days')}</p>
              ) : (
                <ul className="tfo-rows">
                  {data.days.map((d) => (
                    <DayRow key={d.business_day_id} day={d} current={d.business_day_id === open} />
                  ))}
                </ul>
              )}
            </section>
            {open !== null && <OneDay key={open} api={api} branchId={branchId} dayId={open} head />}
          </div>
        )}
      </div>
    </Page>
  );
}

function DayRow({ day, current }: { day: Listed; current: boolean }) {
  const name = <strong>{dayText(day)}</strong>;
  if (day.forms !== 'known' || day.counts === null) {
    return (
      <li className="tfo-row" data-day={day.business_day_id}>
        <span className="tfo-name">
          {name}
          <small>{t(day.forms === 'none' ? 'tfo.no_form' : 'tfo.unknown')}</small>
        </span>
      </li>
    );
  }
  return (
    <li className={`tfo-row${current ? ' is-open' : ''}`} data-day={day.business_day_id}>
      <a className="tfo-name" href={`#/forms/days/${encodeURIComponent(day.business_day_id)}`} aria-current={current ? 'true' : undefined}>
        {name}
        <Counts counts={day.counts} shared={day.shared} />
        {day.left_out > 0 && <small className="tfo-warn">{t('tfo.left_out')}</small>}
      </a>
      <Chevron />
    </li>
  );
}

function Counts({ counts, shared }: { counts: DayForms['counts']; shared: boolean }) {
  const chip = (tone: string, text: string) => <span className={`tfo-chip${tone}`}>{text}</span>;
  return (
    <span className="tfo-chips">
      {counts.missing > 0 ? chip(' tfo-chip--warn', fill(t('tfo.missing'), { n: String(counts.missing) })) : shared && chip(' tfo-chip--ok', `✓ ${t('tfo.all_filled')}`)}
      {counts.look > 0 && chip(' tfo-chip--warn', fill(t('tfo.look'), { n: String(counts.look) }))}
      {counts.sent > 0 && chip('', sentText(counts.sent))}
    </span>
  );
}

function OneDay({ api, branchId, dayId, head = false }: { api: CloudAdmin; branchId: string; dayId: string; head?: boolean }) {
  const { data, error } = useMinuteRead(() => api.getFormDay(dayId, branchId), [api, dayId, branchId]);
  return (
    <section className="tfo-card tfo-day" data-open-day="">
      {error !== null && <Banner tone="danger" text={error} />}
      {data === null ? error === null && <Skeleton lines={6} /> : <DayBody data={data} head={head} />}
    </section>
  );
}

function DayBody({ data, head }: { data: FormDayData; head: boolean }) {
  const { forms } = data;
  const title = head && <h2>{dayText(data)}</h2>;
  if (forms === undefined || forms === null) {
    return (
      <>
        {title}
        <p>{t(forms === null ? 'tfo.no_form' : 'tfo.unknown')}</p>
      </>
    );
  }
  const shared = forms.forms.filter((f) => f.when !== 'any');
  // one block for each any-time form, in the words of its newest submission; each submission in its own (C-8)
  const any = [...new Set(forms.sent.map((s) => s.form_id))];
  return (
    <>
      {title}
      {!head && <AsOf data={data} />}
      <Counts counts={forms.counts} shared={shared.length > 0} />
      {forms.left_out !== undefined && <p className="tfo-warn">{t('tfo.left_out')}</p>}
      {shared.map((f) => (
        <Shared key={`${f.form_id}/${f.rev}`} form={f} data={data} forms={forms} />
      ))}
      {any.map((id) => (
        <Sent key={id} id={id} data={data} forms={forms} />
      ))}
      {forms.more !== undefined && <p className="tfo-sub tfo-more">{fill(t('tfo.earlier'), { n: String(forms.more) })}</p>}
    </>
  );
}

const Head = ({ form, children }: { form: Form; children?: ReactNode }) => (
  <div className="tfo-head">
    <span className="tfo-sub">{t(`tfo.when.${form.when}`)}</span>
    <h3>
      <bdi>{form.name}</bdi>
    </h3>
    {children}
  </div>
);
/** the name and the time; without a name only the time */
const Who = ({ who, data, first }: { who: { staff_id: string | null; at: number }; data: FormDayData; first?: ReactNode }) => {
  const name = who.staff_id === null ? undefined : data.names[who.staff_id];
  return <Dots parts={[first ?? null, name === undefined ? null : <bdi>{name}</bdi>, timeNode(who.at, data.utc_offset_ms, data.business_date)]} />;
};
const Note = ({ note }: { note: string | undefined }) => (note === undefined ? null : <>“<bdi>{note}</bdi>”</>);
/** C-34: something was taken out; t-25 when the words are all gone, t-66 beside what is left */
const cutText = (f: FormField, a: Said): string => t((f.type === 'text' ? a.value : a.note) === undefined ? 'tfo.cut_all' : 'tfo.cut');

function Shared({ form, data, forms }: { form: Form; data: FormDayData; forms: DayForms }) {
  const answers = new Map(forms.answers.filter((a) => a.form_id === form.form_id).map((a) => [a.field_id, a]));
  const empty = (f: FormField) => {
    const a = answers.get(f.id);
    return a === undefined || (a.value === undefined && a.cut === undefined);
  };
  // C-31: what is missing first, the rest as the owner ordered it
  const missing = form.fields.filter((f) => f.required && empty(f));
  const rest = form.fields.filter((f) => !missing.includes(f));
  const canFill = form.when === 'opening' ? data.can_fill.opening : data.can_fill.closing;
  const row = (f: FormField) => {
    const a = answers.get(f.id);
    if (a === undefined || empty(f)) {
      return (
        <li key={f.id} className="tfo-answer" data-answer={f.id}>
          <strong>
            <bdi>{f.label}</bdi>
          </strong>
          <span className={`tfo-value ${f.required ? 'tfo-warn' : 'tfo-mute'}`}>{t(canFill ? 'tfo.not_yet' : 'tfo.not_filled')}</span>
          {f.required && <small>{t('tfo.required')}</small>}
          {a !== undefined && (
            <small>
              <Who who={a.changed ?? a} data={data} first={t('tfo.taken_back')} />
            </small>
          )}
        </li>
      );
    }
    const look = a.value !== undefined && needsNote(f, a.value);
    return (
      <li key={f.id} className="tfo-answer" data-answer={f.id}>
        <strong>
          <bdi>{f.label}</bdi>
        </strong>
        {a.value !== undefined && (
          <span className={`tfo-value${look ? ' tfo-warn' : ''}`}>
            <Value field={f} value={a.value} year={data.business_date.slice(0, 4)} />
          </span>
        )}
        {a.note !== undefined && (
          <p>
            <Note note={a.note} />
          </p>
        )}
        {a.cut && <small>{cutText(f, a)}</small>}
        <small>
          <Who who={a} data={data} first={look ? limitsNode(f) : null} />
        </small>
        {a.changed !== undefined && (
          <small>
            <Who who={a.changed} data={data} first={t('tfo.changed')} />
          </small>
        )}
      </li>
    );
  };
  return (
    <>
      <Head form={form} />
      <ul className="tfo-answers">{[...missing, ...rest].map(row)}</ul>
    </>
  );
}

function Sent({ id, data, forms }: { id: string; data: FormDayData; forms: DayForms }) {
  const sent = forms.sent.filter((s) => s.form_id === id);
  const of = (rev: number) => forms.forms.find((f) => f.form_id === id && f.rev === rev);
  const form = of(Math.max(...sent.map((s) => s.rev)));
  const counted = sent.filter((s) => s.answers !== null).length;
  if (form === undefined) return null;
  return (
    <>
      {/* with older ones left out the number of this form is not known; the day's own stands on top */}
      <Head form={form}>{counted > 0 && forms.more === undefined && <span className="tfo-sub">{sentText(counted)}</span>}</Head>
      <ul className="tfo-answers">
        {sent.map((s) => {
          const own = of(s.rev) ?? form;
          return (
            <li key={s.submission_id} className="tfo-answer" data-sent={s.submission_id}>
              <strong>
                <Who who={s} data={data} />
              </strong>
              {(s.changed !== undefined || s.answers === null) && (
                <small>
                  <Who who={s.changed ?? s} data={data} first={t(s.answers === null ? 'tfo.taken_back' : 'tfo.changed')} />
                </small>
              )}
              {s.answers !== null && (
                <p>
                  <Dots
                    parts={own.fields.map((f) => {
                      const said = s.answers!.find((a) => a.field_id === f.id);
                      return said === undefined ? null : <Short field={f} said={said} year={data.business_date.slice(0, 4)} />;
                    })}
                  />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** one answer inside a line: a tick says which one it is; "to look at" with its limits; the note after it */
function Short({ field, said, year }: { field: FormField; said: Said; year: string }) {
  const look = said.value !== undefined && needsNote(field, said.value);
  const limits = look ? limitsNode(field) : null;
  return (
    <>
      {field.type === 'tick' && (
        <>
          <bdi>{field.label}</bdi>{' '}
        </>
      )}
      {said.value !== undefined && (
        <span className={look ? 'tfo-warn' : undefined}>
          <Value field={field} value={said.value} year={year} />
        </span>
      )}
      {limits !== null && <span className="tfo-mute"> ({limits})</span>}
      {said.note !== undefined && (
        <>
          {' '}
          <Note note={said.note} />
        </>
      )}
      {said.cut && <span className="tfo-mute"> {cutText(field, said)}</span>}
    </>
  );
}
