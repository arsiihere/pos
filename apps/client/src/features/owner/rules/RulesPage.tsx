import { RULE_OFF, type LateRuleValues } from '@pos/domain';
import type { RulesData } from '@pos/events';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CloudAdmin, Role } from '../../../api/cloud-admin';
import { usePhone } from '../../../app/phone';
import type { OwnerRoute } from '../../../app/router';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Dialog } from '../../../components/Dialog';
import { SavedChip, useFlash } from '../../../components/FlashChip';
import { Icon } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { StaleBanner } from '../../../components/StaleBanner';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { BackLink } from '../c01';
import { useCloudDown } from '../cloud';
import { errorText, isKeyMismatch, useIdempotencyKey } from '../form';
import { useDirtyForm, useLeave } from '../guard';
import { loadWholeMenu, type WholeMenu } from '../menu-pages';
import { Page } from '../Shell';
import { GivingFields, givingAnswer } from './Giving';
import { aboveOf, ALL, backToUsual, badRows, carryOver, changesOf, differentOnes, draftOf, exampleOf, found, GIVING_KEYS, hasOwn, isBad, LATE_KEYS, limitsOf, ownText, setOwn, soldAt, targetKey, valueOf, valuesOf, type Draft, type LateKey, type Sold, withAbove, type Target, type View } from './model';
import '../forms/styles';

// 23 v0.2 §2 (pictures 20 and 22): #/rules says how everything works now, a tap opens one card's numbers: "Late times", and
// 24's "Giving out" (picture 28); 21 and 22 add theirs.

const EVERYWHERE = '';
const COOKING = ['late.orange_pct', 'late.orange_min', 'late.alert_pct', 'late.alert_min', 'late.press_start_min'] as const;
const LATE = ['late.orange_pct', 'late.orange_min', 'late.alert_pct', 'late.alert_min'] as const;
const isPct = (key: LateKey): boolean => key.endsWith('_pct');
const FOUND_MAX = 30;

export type RulesRoute = Extract<OwnerRoute, { name: 'rules' | 'rules_late' | 'rules_giving' }>;

interface Loaded {
  scope: string | null;
  data: RulesData;
  stored: Draft;
}

export function RulesPage({ api, route, branchIds }: { api: CloudAdmin; route: RulesRoute; branchIds: readonly string[] }) {
  const asked = route.name === 'rules_late' && route.branch !== null && branchIds.includes(route.branch) ? route.branch : null;
  const [menu, setMenu] = useState<WholeMenu | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  // one branch only: its own page, there is no "All branches" to choose
  const [scope, setScope] = useState<string | null>(asked ?? (branchIds.length === 1 ? branchIds[0]! : null));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Target | null>(null);
  const [tries, setTries] = useState(0);
  const saved = useFlash();
  const command = useIdempotencyKey();
  const phone = usePhone();
  const branchName = useBranchName();
  const leave = useLeave();
  const down = useCloudDown(api);

  useEffect(() => {
    let live = true;
    void Promise.all([loadWholeMenu(api), api.listRoles()]).then(([r, list]) => {
      if (!live) return;
      if (!r.ok) return setLoadError(errorText(r.error) ?? t('errors.UNKNOWN'));
      if (!list.ok) return setLoadError(errorText(list.error) ?? t('errors.UNKNOWN'));
      setRoles(list.data.roles);
      setMenu(r.data);
      // E-9: "All branches" belongs to an owner of every branch
      if (!r.data.can_edit_tenant) setScope((s) => s ?? branchIds[0] ?? null);
    });
    return () => {
      live = false;
    };
  }, [api, tries]);
  useEffect(() => {
    let live = true;
    void api.getRules(scope).then((r) => {
      if (!live) return;
      if (!r.ok) return setLoadError(errorText(r.error) ?? t('errors.UNKNOWN'));
      const stored = draftOf(r.data.rows, scope);
      setLoaded({ scope, data: r.data, stored });
      setDraft(stored);
    });
    return () => {
      live = false;
    };
  }, [api, scope, tries]);

  const ready = menu !== null && loaded !== null && loaded.scope === scope;
  const sold = useMemo<Sold>(() => (menu === null ? { items: [], targets: [] } : soldAt(menu, scope)), [menu, scope]);
  const view = useMemo<View>(() => ({ scope, above: (loaded?.data.rows ?? []).filter((r) => r.branch_id === null), items: sold.items }), [scope, loaded, sold]);
  const bad = badRows(draft);
  const changes = ready ? changesOf(loaded.stored, draft) : [];
  const changed = changes.length > 0 || bad.length > 0;
  useDirtyForm(changed ? { name: t('rules.title'), fields: [t(route.name === 'rules_giving' ? 'rules.giving.title' : 'rules.late.title')] } : null);

  const late = route.name === 'rules_late';
  const giving = route.name === 'rules_giving';
  const title = t(late ? 'rules.late.title' : giving ? 'rules.giving.title' : 'rules.title');
  // "< Rules" keeps this page mounted: what was discarded on the way out is gone on all of its pages
  useEffect(() => {
    setDraft((d) => loaded?.stored ?? d);
    setOpen(null);
  }, [route.name]);
  const wide = menu?.can_edit_tenant === true;
  const picker = branchIds.length > 1 && ready && (
    <label className="pos-row pos-appbar__branch">
      <span className="pos-field__label">{t('owner.branch')}</span>
      <select
        className="pos-select"
        name="branch"
        value={scope ?? EVERYWHERE}
        disabled={busy}
        onChange={(e) => {
          const next = e.target.value === EVERYWHERE ? null : e.target.value;
          leave(() => {
            setError(null);
            setStale(false);
            setScope(next);
          });
        }}
      >
        {wide && <option value={EVERYWHERE}>{t('staff.all_branches')}</option>}
        {branchIds.map((id) => (
          <option key={id} value={id}>
            {branchName(id)}
          </option>
        ))}
      </select>
    </label>
  );
  const shell = (body: ReactNode, end?: ReactNode) => (
    <Page api={api} title={title} start={late || giving ? <BackLink href="#/rules" list={t('rules.title')} label={t('rules.title')} /> : undefined} after={phone ? undefined : picker || undefined} end={phone ? undefined : end}>
      {phone && picker && <div className="pos-branchpick">{picker}</div>}
      <div className="tfo rul">{body}</div>
    </Page>
  );
  if (loadError !== null) {
    const again = () => {
      setLoadError(null);
      setTries((n) => n + 1);
    };
    return shell(<><Banner tone="danger" text={loadError} /><button type="button" className="pos-btn" onClick={again}>{t('tables.retry')}</button></>);
  }
  if (!ready) return shell(<Skeleton lines={8} />);

  const now = valuesOf(view, draft, ALL);
  // E-7: a hub from before this version follows only the percent of its branch (E-12)
  const old = loaded.data.old_hubs.filter((id) => scope === null || id === scope);
  const tooOld = old.length > 0 && (scope !== null || old.length >= branchIds.length);
  const hubs = old.length > 0 && <Banner tone="warn" text={tooOld ? t(scope === null ? 'rules.hub_old_all' : 'rules.hub_old') : fill(t('rules.hub_old_some'), { branches: old.map(branchName).join(', ') })} />;
  const ownCount = (keys: readonly LateKey[]) => differentOnes(sold, withAbove(view, draft), keys).length;

  if (!late && !giving) {
    const row = (name: string, question: string, answer: string, keys: readonly LateKey[], example?: string) => (
      <li className="tfo-row" data-rule={name}>
        <a className="tfo-name" href="#/rules/late">
          <small>{question}</small>
          <strong>{answer}</strong>
          {example !== undefined && <small>{example}</small>}
        </a>
        {ownCount(keys) > 0 && <span className="rul-chip rul-chip--own">{fill(t('rules.n_own'), { n: String(ownCount(keys)) })}</span>}
        <span className="tfo-go" aria-hidden="true">
          <Icon name="forward" flip />
        </span>
      </li>
    );
    return shell(
      <>
        <p className="tfo-sub">{t('rules.intro')}</p>
        {hubs}
        <div className="tfo-cols">
          <section className="tfo-card" data-card="late">
            <h2 className="rul-head">
              <Icon name="clock" />
              {t('rules.late.title')}
            </h2>
            <ul className="tfo-rows">
              {row('orange', t('rules.late.q_orange'), lateSentence(now), LATE, exampleText(now))}
              {row('press_start', t('rules.late.q_press'), now.press_start_min === RULE_OFF ? t('rules.late.press_off') : minutesText('rules.late.a_press', now.press_start_min), ['late.press_start_min'])}
              {row('stands', t('rules.late.q_stands'), now.stands_min === RULE_OFF ? t('rules.late.stands_off') : minutesText('rules.late.a_stands', now.stands_min), ['late.stands_min'])}
            </ul>
          </section>
          <section className="tfo-card" data-card="giving">
            <h2 className="rul-head">
              <Icon name="swap" />
              {t('rules.giving.title')}
            </h2>
            <ul className="tfo-rows">
              {GIVING_KEYS.map((key) => (
                <li key={key} className="tfo-row" data-rule={key}>
                  <a className="tfo-name" href="#/rules/giving-out">
                    <small>{t(`rules.${key}` as const)}</small>
                    <strong>{givingAnswer(view, draft, key, roles)}</strong>
                  </a>
                  <span className="tfo-go" aria-hidden="true">
                    <Icon name="forward" flip />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </>,
    );
  }

  const save = async () => {
    if (bad.length > 0) {
      const field = document.querySelector<HTMLInputElement>('.rul input[aria-invalid]');
      if (giving) document.querySelector<HTMLInputElement>('.rul input[name="role"]')?.focus();
      else if (field === null) setOpen(sold.targets.find((x) => LATE_KEYS.some((k) => isBad(draft, x, k))) ?? null);
      else field.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const r = await api.putRules({ branch_id: scope, expected_version: loaded.data.version, changes }, command.key);
    if (r.ok) {
      const rows = [...loaded.data.rows.filter((x) => x.branch_id !== scope), ...draftRows(draft, scope)];
      setLoaded({ scope, data: { ...loaded.data, version: r.data.version, rows }, stored: draft });
      saved.flash();
      command.renew();
    } else {
      if (r.error.kind === 'api' && r.error.code === 'CONFIG_STALE') {
        command.renew();
        setStale(true);
      } else {
        if (isKeyMismatch(r.error)) command.renew();
        setError(errorText(r.error) ?? t('errors.UNKNOWN'));
      }
    }
    setBusy(false);
  };
  const reload = async () => {
    const r = await api.getRules(scope);
    if (!r.ok) return setError(errorText(r.error) ?? t('errors.UNKNOWN'));
    const stored = draftOf(r.data.rows, scope);
    setDraft(carryOver(loaded.stored, draft, stored));
    setLoaded({ scope, data: r.data, stored });
    setStale(false);
  };
  const change = (next: Draft) => {
    command.renew();
    setDraft(next);
  };
  const saveButton = (
    <BusyButton primary busy={busy} disabled={!changed || down || stale} onClick={() => void save()} {...(phone ? { size: 'lg block' as const } : {})}>
      {t('rules.save')}
    </BusyButton>
  );

  const keys = giving ? GIVING_KEYS : LATE_KEYS;
  const usual = scope === null || branchIds.length === 1;
  const own = hasOwn(draft, ALL, keys);
  return shell(
    <>
      <p className="tfo-sub">
        {giving ? t(own ? (scope === null ? 'rules.giving.for_all' : 'rules.giving.for_branch') : usual ? 'rules.intro' : 'rules.giving.as_all') : t(own ? (scope === null ? 'rules.for_all' : 'rules.for_branch') : usual ? 'rules.are_usual' : 'rules.as_all')}
      </p>
      {hubs}
      {stale && <StaleBanner onReload={() => void reload()} />}
      {error !== null && <Banner tone="danger" text={error} />}
      {giving ? (
        <GivingFields view={view} draft={draft} roles={roles} disabled={busy || tooOld} onChange={change} />
      ) : (
        <div className="tfo-cols">
          <section className="tfo-card" data-card="numbers">
            <Fields view={view} draft={draft} target={ALL} onChange={change} disabled={busy} only={tooOld ? 'late.orange_pct' : null} />
          </section>
          <div className="tfo-col">
            <p className="rul-example" data-example="">{exampleText(now)}</p>
            <Different sold={sold} view={view} draft={draft} disabled={busy || tooOld} onOpen={setOpen} />
          </div>
        </div>
      )}
      <div className="rul-foot">
        {phone && <SavedChip shown={saved.shown} />}
        <button type="button" className="pos-btn pos-btn--lg" disabled={busy || !own} onClick={() => change(backToUsual(draft, ALL, keys))}>
          {t(usual ? 'rules.back_to_usual' : 'rules.same_as_all')}
        </button>
        {phone && saveButton}
      </div>
      {open !== null && (
        <OneTarget key={targetKey(open)} view={view} draft={draft} target={open} onClose={() => setOpen(null)} onUse={(next) => (change(next), setOpen(null))} />
      )}
    </>,
    <>
      <SavedChip shown={saved.shown} />
      {saveButton}
    </>,
  );
}

const draftRows = (draft: Draft, scope: string | null): RulesData['rows'] => changesOf({}, draft).map((c) => ({ ...c, branch_id: scope }));

// -------------------------------------------------------------------------------------------------------------- the words
const minutesText = (key: 'rules.late.a_press' | 'rules.late.a_stands', n: number): string => fill(t(n === 1 ? `${key}_one` : key), { n: String(n) });
const lateSentence = (v: LateRuleValues): string =>
  v.alert_pct === RULE_OFF ? fill(t('rules.late.a_no_alert'), { orange: String(v.orange_pct) }) : fill(t('rules.late.a_orange'), { orange: String(v.orange_pct), alert: String(v.alert_pct) });
function exampleText(v: LateRuleValues, cook_ms?: number | null): string {
  const e = cook_ms === null || cook_ms === undefined || cook_ms <= 0 ? exampleOf(v) : exampleOf(v, cook_ms);
  const holes = { time: String(e.time), orange: String(e.orange) };
  return e.alert === null ? fill(t('rules.late.example_no_alert'), holes) : fill(t('rules.late.example'), { ...holes, alert: String(e.alert) });
}
/** the numbers of a line in "Different for …": all its own ones, or the four main ones of what it follows */
const FOLLOWED = LATE_KEYS.filter((k) => k !== 'late.orange_min' && k !== 'late.alert_min');
function shortText(v: LateRuleValues, keys: readonly LateKey[]): string {
  const one = (key: LateKey, label: 'orange' | 'alert' | 'press' | 'ready' | 'orange_min' | 'alert_min'): string | null => {
    if (!keys.includes(key)) return null;
    const value = valueOf(v, key);
    return value === RULE_OFF && label !== 'orange_min' && label !== 'alert_min' ? t(`rules.late.s_${label}_off`) : fill(t(`rules.late.s_${label}`), { n: String(value) });
  };
  return [one('late.orange_pct', 'orange'), one('late.orange_min', 'orange_min'), one('late.alert_pct', 'alert'), one('late.alert_min', 'alert_min'), one('late.press_start_min', 'press'), one('late.stands_min', 'ready')].filter((x) => x !== null).join(' · ');
}

// ------------------------------------------------------------------------------------------------------------- the parts
/** The six numbers of one target. What it only follows stands there in grey; typing makes it its own, emptying gives it back. */
function Fields({ view, draft, target, onChange, disabled = false, only }: { view: View; draft: Draft; target: Target; onChange: (next: Draft) => void; disabled?: boolean; only: LateKey | null }) {
  const now = valuesOf(view, draft, target);
  const follows = valuesOf(view, draft, target, true);
  const all = target.kind === 'all';
  const row = (key: LateKey) => {
    const own = ownText(draft, target, key);
    const above = valueOf(follows, key);
    const differs = own !== null && 'differs' in own;
    const text = own !== null && 'text' in own ? own.text : null;
    const off = !differs && (text === null ? above === RULE_OFF : text === RULE_OFF);
    const wrong = isBad(draft, target, key);
    const { min, max, off: canOff, default: usual } = limitsOf(key);
    const still = disabled || (only !== null && key !== only) || (key === 'late.alert_min' && now.alert_pct === RULE_OFF);
    const unit = t(isPct(key) ? 'branches.timing.unit_pct' : 'branches.timing.unit_min');
    const name = t(`rules.${key}` as const);
    return (
      <li key={key} className="rul-row" data-key={key}>
        <label className="rul-label" htmlFor={`rul-${targetKey(target)}-${key}`}>
          {name}
        </label>
        {canOff && (
          <button
            type="button"
            className="tfo-type"
            aria-pressed={off}
            aria-label={`${name}: ${t('rules.off')}`}
            disabled={still}
            onClick={() => {
              const to = off ? (above === RULE_OFF ? String(usual) : null) : RULE_OFF;
              onChange(setOwn(draft, target, key, to !== null && to === String(above) && all ? null : to));
            }}
          >
            {t('rules.off')}
          </button>
        )}
        <span className="rul-box">
          <input
            id={`rul-${targetKey(target)}-${key}`}
            className={`pos-input${text === null && !all ? ' is-above' : ''}`}
            name={key}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            aria-invalid={wrong || undefined}
            placeholder={off ? '–' : differs ? t('rules.differs') : above === RULE_OFF ? '' : String(above)}
            value={off ? '' : (text ?? (all ? String(above) : ''))}
            disabled={still || off}
            onChange={(e) => {
              const typed = e.target.value;
              onChange(setOwn(draft, target, key, (typed === '' && !all) || (all && typed === String(above)) ? null : typed));
            }}
            onBlur={() => {
              if (text === '') onChange(setOwn(draft, target, key, null));
            }}
          />
          <span className="rul-unit">{unit}</span>
        </span>
        {wrong && (
          <span className="tfo-wrong" role="alert">
            {fill(t(isPct(key) ? 'branches.timing_pct_range' : 'branches.timing_minutes_range'), { min: String(min), max: String(max) })}
          </span>
        )}
      </li>
    );
  };
  return (
    <>
      <h2>{t('rules.late.cooking')}</h2>
      <ul className="tfo-rows">{COOKING.map(row)}</ul>
      {now.alert_pct === RULE_OFF && <p className="tfo-sub">{t('rules.late.order_stays')}</p>}
      <h2>{t('rules.late.ready')}</h2>
      <ul className="tfo-rows">{row('late.stands_min')}</ul>
    </>
  );
}

const subOf = (target: Target): string => {
  if (target.kind !== 'item') return t('rules.category');
  const dish = fill(t('rules.dish_in'), { category: target.category.name });
  return target.sizes > 1 ? `${fill(t('rules.all_sizes'), { n: String(target.sizes) })} · ${dish}` : dish;
};
const nameOf = (target: Target): string => (target.kind === 'all' ? '' : target.kind === 'item' && target.size !== null ? `${target.name} · ${target.size}` : target.name);

function Different({ sold, view, draft, disabled, onOpen }: { sold: Sold; view: View; draft: Draft; disabled: boolean; onOpen: (target: Target) => void }) {
  const [typed, setTyped] = useState('');
  // a dish or category with numbers set for all branches has them here too, until the branch gives it its own
  const both = withAbove(view, draft);
  const all = typed.trim() === '' ? differentOnes(sold, both) : found(sold, typed);
  const shown = all.slice(0, FOUND_MAX);
  return (
    <section className="tfo-card" data-card="different">
      <h2>{t('rules.different')}</h2>
      <span className="rul-search">
        <Icon name="search" />
        <input className="pos-input" type="search" name="rul-search" autoComplete="off" aria-label={t('rules.search')} placeholder={t('rules.search')} value={typed} disabled={disabled} onChange={(e) => setTyped(e.target.value)} />
      </span>
      {shown.length === 0 && <p className="tfo-sub">{t(typed.trim() === '' ? 'rules.none_own' : 'rules.none_found')}</p>}
      <ul className="tfo-rows">
        {shown.map((target) => {
          const keys = LATE_KEYS.filter((k) => ownText(both, target, k) !== null);
          const set = keys.length > 0;
          const own = hasOwn(draft, target);
          const differs = keys.some((k) => 'differs' in ownText(both, target, k)!);
          const chip = own ? 'rules.own' : set ? 'rules.same_as_all' : target.kind === 'item' ? 'rules.same_as_category' : hasOwn(both, ALL) ? null : 'rules.usual';
          return (
            <li key={targetKey(target)} className="tfo-row" data-target={targetKey(target)}>
              <button type="button" className="tfo-name" disabled={disabled} onClick={() => onOpen(target)}>
                <strong>
                  <bdi>{nameOf(target)}</bdi>
                </strong>
                <small>{subOf(target)}</small>
                <small className={set ? 'rul-own' : ''}>{differs ? t('rules.differs_long') : shortText(valuesOf(view, draft, target), set ? keys : FOLLOWED)}</small>
              </button>
              {chip !== null && <span className={`rul-chip${own ? ' rul-chip--own' : ''}`}>{t(chip)}</span>}
            </li>
          );
        })}
      </ul>
      {all.length > shown.length && <p className="tfo-sub">{fill(t('rules.more'), { n: String(all.length - shown.length) })}</p>}
    </section>
  );
}

function OneTarget({ view, draft, target, onClose, onUse }: { view: View; draft: Draft; target: Target; onClose: () => void; onUse: (next: Draft) => void }) {
  const [mine, setMine] = useState(draft);
  const wrong = LATE_KEYS.some((k) => isBad(mine, target, k));
  return (
    <Dialog
      title={nameOf(target)}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pos-btn" disabled={!hasOwn(mine, target)} onClick={() => setMine(backToUsual(mine, target))}>
            {t(hasOwn(aboveOf(view), target) ? 'rules.same_as_all' : target.kind === 'item' ? 'rules.same_as_category' : 'rules.back_to_usual')}
          </button>
          <button type="button" className="pos-btn pos-btn--primary" disabled={wrong} onClick={() => onUse(mine)}>
            {t('rules.use')}
          </button>
        </>
      }
    >
      <div className="tfo rul rul-one">
        <p className="tfo-sub">{subOf(target)}</p>
        <p className="tfo-sub">{t('rules.grey')}</p>
        <Fields view={view} draft={mine} target={target} onChange={setMine} only={null} />
        <p className="rul-example">{exampleText(valuesOf(view, mine, target), target.kind === 'item' ? target.cook_ms : null)}</p>
      </div>
    </Dialog>
  );
}
