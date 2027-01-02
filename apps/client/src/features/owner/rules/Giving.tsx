import { RULES } from '@pos/domain';
import type { ReactNode } from 'react';
import type { Role } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { chosenRoles, givingText, setGiving, textOf, type Draft, type GivingKey, type View } from './model';

// 24 v0.3 T-8 (picture 28): the card "Giving out": who may take back a dish, whether it needs an OK, and paid bills.

interface Props {
  view: View;
  draft: Draft;
  roles: readonly Role[];
}
const idsOf = (roles: readonly Role[]) => roles.map((r) => r.role_id);

/** how it works now, in words */
export function givingAnswer(view: View, draft: Draft, key: GivingKey, roles: readonly Role[]): string {
  const text = givingText(view, draft, key);
  if (key === 'handover.back_who') {
    const chosen = chosenRoles(text, idsOf(roles));
    return chosen === null ? t('rules.giving.everybody') : roles.filter((r) => chosen.includes(r.role_id)).map((r) => r.name).join(', ');
  }
  return t(key === 'handover.back_ok' && text === 'yes' ? 'rules.giving.ok_yes' : text === 'yes' ? 'rules.giving.yes' : 'rules.giving.no');
}

export function GivingFields({ view, draft, roles, disabled, onChange }: Props & { disabled: boolean; onChange: (next: Draft) => void }) {
  const set = (key: GivingKey, text: string) => onChange(setGiving(view, draft, key, text));
  const who = givingText(view, draft, 'handover.back_who');
  const chosen = chosenRoles(who, idsOf(roles));
  const card = (key: GivingKey, choices: ReadonlyArray<{ value: string; label: string; on: boolean }>, below?: ReactNode) => (
    <section className="tfo-card" data-card={key}>
      <fieldset className="tfo-whens" disabled={disabled}>
        <legend>
          <h2>{t(`rules.${key}` as const)}</h2>
        </legend>
        {choices.map((c) => (
          <label key={c.value} className="tfo-when rul-choice">
            <input type="radio" name={key} value={c.value} checked={c.on} onChange={() => set(key, c.value)} />
            <span>
              <strong>{c.label}</strong>
            </span>
            {c.value === textOf(RULES[key].default) && <span className="rul-chip rul-chip--own">{t('rules.usual')}</span>}
          </label>
        ))}
        {below}
      </fieldset>
    </section>
  );
  const pick = (key: 'handover.back_ok' | 'handover.back_paid', order: ReadonlyArray<'yes' | 'no'>) =>
    card(key, order.map((value) => ({ value, label: t(value === 'no' ? 'rules.giving.no' : key === 'handover.back_ok' ? 'rules.giving.ok_yes' : 'rules.giving.yes'), on: givingText(view, draft, key) === value })));
  return (
    <div className="tfo-cols rul-giving">
      {card(
        'handover.back_who',
        [
          { value: 'all', label: t('rules.giving.everybody'), on: chosen === null },
          { value: '[]', label: t('rules.giving.only_roles'), on: chosen !== null },
        ],
        chosen !== null && (
          <div className="rul-roles" role="group" aria-label={t('rules.giving.only_roles')}>
            {roles.map((r) => (
              <label key={r.role_id} className="tfo-check">
                <input
                  type="checkbox"
                  name="role"
                  value={r.role_id}
                  checked={chosen.includes(r.role_id)}
                  onChange={(e) => set('handover.back_who', textOf(e.target.checked ? [...chosen, r.role_id] : chosen.filter((id) => id !== r.role_id)))}
                />
                <bdi>{r.name}</bdi>
              </label>
            ))}
            {chosen.length === 0 && (
              <p className="tfo-wrong" role="alert">
                {t('rules.giving.choose_role')}
              </p>
            )}
            <p className="tfo-sub">{t('rules.giving.roles_too')}</p>
          </div>
        ),
      )}
      {pick('handover.back_ok', ['no', 'yes'])}
      {pick('handover.back_paid', ['yes', 'no'])}
    </div>
  );
}
