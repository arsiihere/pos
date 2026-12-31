import { FORMS_MAX, FORM_WHENS, type Form, type FormWhen } from '@pos/domain';
import type { BranchFormsData } from '@pos/events';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { CloudAdmin, CloudError } from '../../../api/cloud-admin';
import { navigate, type OwnerRoute } from '../../../app/router';
import { newUlid } from '../../../app/ulid';
import { Banner } from '../../../components/Banner';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { StaleBanner } from '../../../components/StaleBanner';
import { t } from '../../../i18n';
import { useBranchName } from '../branch';
import { apiCode, BackLink } from '../c01';
import { errorText, useReveal } from '../form';
import { BranchSelect, Page } from '../Shell';
import { useCloudDown } from '../cloud';
import { DaysPage } from './DaysPage';
import { FormEditor } from './FormEditor';
import { neighbour, swapped, type FormDraft } from './model';
import { fieldsText } from './texts';
import './styles';

export interface BranchProps {
  api: CloudAdmin;
  branchId: string;
  branchIds: readonly string[];
  onBranch: (branchId: string) => void;
}
export type FormsRoute = Extract<OwnerRoute, { name: 'forms' | 'form_new' | 'form_edit' | 'form_days' | 'form_day' }>;

/** the branch in the app bar: to choose from, or its name when there is one only (picture 78) */
export function BranchEnd({ branchId, branchIds, onBranch }: Omit<BranchProps, 'api'>) {
  const branchName = useBranchName();
  return branchIds.length > 1 ? <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} /> : <span className="tfo-branch">{branchName(branchId)}</span>;
}
export function Tabs({ on }: { on: 'forms' | 'days' }) {
  const tab = (key: 'forms' | 'days', href: string, text: string) => (
    <a className="tfo-tab" href={href} aria-current={on === key ? 'page' : undefined}>
      {text}
    </a>
  );
  return (
    <nav className="tfo-tabs" aria-label={t('tfo.title')}>
      {tab('forms', '#/forms', t('tfo.yours'))}
      {tab('days', '#/forms/days', t('tfo.days'))}
    </nav>
  );
}

// 17 v0.4 C-30: #/forms, one branch: making its forms, and reading its last 14 days (pictures 78 to 81).
export function FormsPage({ route, ...props }: BranchProps & { route: FormsRoute }) {
  // another page begins at its top, also from far down a long one: "Saved" and the opened day stand there
  useReveal('id' in route ? route.id : route.name, ['.pos-appbar']);
  return route.name === 'form_days' || route.name === 'form_day' ? <DaysPage {...props} dayId={route.name === 'form_day' ? route.id : null} /> : <Making {...props} route={route} />;
}

/** what a refused save says; stale = "Changed elsewhere" */
export type Refused = { stale: true } | { stale: false; text: string };
const refused = (error: CloudError): Refused => (apiCode(error) === 'CONFIG_STALE' ? { stale: true } : { stale: false, text: errorText(error) ?? t('errors.UNKNOWN') });

function Making({ api, route, ...branch }: BranchProps & { route: FormsRoute }) {
  const { branchId } = branch;
  const [data, setData] = useState<BranchFormsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api.getBranchForms(branchId);
    if (r.ok) setData(r.data);
    setError(r.ok ? null : errorText(r.error));
  }, [api, branchId]);
  useEffect(() => void load(), [load]);
  // P9-33: "Saved" is about the save just made; it ends when a form is opened
  useEffect(() => {
    if (route.name !== 'forms') setSaid(null);
  }, [route.name]);

  /** null = saved */
  const save = async (forms: readonly FormDraft[]): Promise<Refused | null> => {
    setSaid(null);
    const r = await api.putBranchForms(branchId, { expected_version: data!.version, forms: [...forms] });
    if (!r.ok) return refused(r.error);
    setData(r.data);
    return null;
  };

  if (data === null || route.name === 'forms') {
    const list = route.name === 'forms';
    return (
      <Page api={api} title={list ? t('tfo.title') : t('tfo.new')} start={list ? undefined : <Back />} end={list ? <BranchEnd {...branch} /> : undefined}>
        <div className="tfo">
          {list && <Tabs on="forms" />}
          {error !== null && <Banner tone="danger" text={error} />}
          {data === null ? error === null && <Skeleton lines={6} /> : <FormList api={api} forms={data.forms} save={save} said={said} onReload={load} />}
        </div>
      </Page>
    );
  }
  const form = route.name === 'form_edit' ? (data.forms.find((f) => f.form_id === route.id) ?? null) : null;
  if (route.name === 'form_edit' && form === null) {
    return (
      <Page api={api} title={t('tfo.title')} start={<Back />}>
        <Banner tone="warn" text={t('errors.NOT_FOUND_stale')} />
      </Page>
    );
  }
  return (
    <FormEditor
      key={form?.form_id ?? 'new'}
      api={api}
      form={form}
      others={data.forms}
      save={save}
      onReload={load}
      onSaved={() => {
        setSaid(t('common.saved'));
        navigate('/forms');
      }}
    />
  );
}

export const Back = () => <BackLink href="#/forms" list={t('tfo.yours')} label={t('tfo.yours')} />;

export function Arrows({ name, up, down }: { name: string; up: (() => void) | null; down: (() => void) | null }) {
  const arrow = (key: 'up' | 'down', go: (() => void) | null) => (
    <button type="button" className="tfo-arrow" aria-label={`${t(`tfo.${key}`)}: ${name}`} disabled={go === null} onClick={() => go?.()}>
      <span aria-hidden="true">{key === 'up' ? '↑' : '↓'}</span>
    </button>
  );
  return (
    <span className="tfo-arrows">
      {arrow('up', up)}
      {arrow('down', down)}
    </span>
  );
}
export const Chevron = () => (
  <span className="tfo-go" aria-hidden="true">
    <Icon name="forward" flip />
  </span>
);

function FormList({ api, forms: stored, save, said, onReload }: { api: CloudAdmin; forms: readonly Form[]; save: (forms: readonly FormDraft[]) => Promise<Refused | null>; said: string | null; onReload: () => Promise<void> }) {
  // the new order shows at once, and goes back when it was not saved
  const [moved, setMoved] = useState<readonly Form[] | null>(null);
  const [wrong, setWrong] = useState<Refused | null>(null);
  const down = useCloudDown(api);
  const forms = moved ?? stored;
  const move = async (i: number, j: number) => {
    const next = swapped(forms, i, j);
    setMoved(next);
    setWrong(await save(next));
    setMoved(null);
  };
  const still = moved !== null || down || wrong?.stale === true;
  const step = (i: number, by: 1 | -1) => {
    const j = neighbour(forms, i, by);
    return still || j === null ? null : () => void move(i, j);
  };
  const card = (when: FormWhen): ReactNode =>
    forms.some((f) => f.when === when) && (
      <section className="tfo-card" data-when={when}>
        <h2>{t(`tfo.when.${when}`)}</h2>
        <ul className="tfo-rows">
          {forms.map(
            (f, i) =>
              f.when === when && (
                <li key={f.form_id} className="tfo-row">
                  <a className="tfo-name" href={`#/forms/${f.form_id}`}>
                    <strong>
                      <bdi>{f.name}</bdi>
                    </strong>
                    <small>{fieldsText(f.fields.length)}</small>
                  </a>
                  <Arrows name={f.name} up={step(i, -1)} down={step(i, 1)} />
                  <Chevron />
                </li>
              ),
          )}
        </ul>
      </section>
    );
  const add =
    forms.length >= FORMS_MAX ? (
      <p className="tfo-sub">{t('tfo.full.forms')}</p>
    ) : (
      <a className="pos-btn pos-btn--primary tfo-new" href="#/forms/new">
        {`+ ${t('tfo.new')}`}
      </a>
    );
  return (
    <>
      {said !== null && <Banner tone="ok" text={said} />}
      {wrong?.stale === true && (
        <StaleBanner
          onReload={() => {
            void onReload().then(() => setWrong(null));
          }}
        />
      )}
      {wrong?.stale === false && <Banner tone="danger" text={wrong.text} />}
      {forms.length === 0 ? (
        <section className="tfo-card tfo-none">
          <p>{t('tfo.none')}</p>
          {add}
        </section>
      ) : (
        <div className="tfo-cols">
          {FORM_WHENS.slice(0, 2).some((w) => forms.some((f) => f.when === w)) && (
            <div className="tfo-col">
              {card('opening')}
              {card('closing')}
            </div>
          )}
          <div className="tfo-col">
            {card('any')}
            {add}
          </div>
        </div>
      )}
    </>
  );
}

/** a form not saved yet */
export const emptyForm = (): FormDraft => ({ form_id: newUlid(), name: '', when: 'opening', fields: [] });
