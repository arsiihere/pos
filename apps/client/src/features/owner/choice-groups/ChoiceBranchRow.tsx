import { useEffect, useState } from 'react';
import type { CloudAdmin, MenuItem, ModifierGroup, ModifierGroupBranch } from '../../../api/cloud-admin';
import { BranchRow, useRowSave, type RegisterRowSave } from '../../../components/BranchRow';
import { Icon } from '../../../components/Icon';
import { Switch } from '../../../components/Switch';
import { fill } from '../../../i18n/en';
import { t } from '../../../i18n';
import { useBranchName } from '../branch';
import { apiCode, referenceText } from '../c01';
import { errorText } from '../form';
import { formatRupees, parseRupees, shownRupees } from '../money';
import { baseText, findChoiceGroup, nothingOffered, omittedAt } from './choice';

// 01c-S10 (§8 "Views", §6.12a, V19; Q15): one "At each branch" row of a choice group. Collapsed: the branch
// name and chips ("All 3 offered" / "1 switched off" / "Garlic naan Rs 70" / 01c-B04 / 01c-B05). Expanded:
// every active option with "Offered here" and "Price here" (empty = the base price). The row Save sends the
// WHOLE difference list at this branch (entries equal to the default are left out; [] resets everything) with
// this row's version, no Idempotency-Key. F1 (01c-B05): a required group with nothing offered warns, and the
// save is still allowed. 409 CONFIG_STALE → 01c-B03 on this row only.
const MAX_PRICE = 1_000_000_000;

interface Entry {
  option_id: string;
  is_offered: boolean;
  price_minor_override: number | null;
}

interface Draft {
  offered: boolean;
  price: string;
}

function draftOf(group: ModifierGroup, entry: ModifierGroupBranch): Record<string, Draft> {
  return Object.fromEntries(
    group.options.map((o) => {
      const row = entry.options.find((x) => x.option_id === o.option_id);
      const price = row?.price_minor_override ?? null;
      return [
        o.option_id,
        {
          offered: row?.is_offered ?? true,
          price: price === null ? '' : formatRupees(price),
        },
      ];
    }),
  );
}

export function ChoiceBranchRow({
  api,
  group: loadedGroup,
  entry,
  items,
  menuDone,
  archived = false,
  onDirty,
  register,
}: {
  api: CloudAdmin;
  group: ModifierGroup;
  entry: ModifierGroupBranch;
  items: ReadonlyMap<string, MenuItem>;
  menuDone: boolean;
  // An archived group's rows are shown, not edited (a PUT would get 422 modifier_group_id archived, §6.12a).
  archived?: boolean;
  onDirty: (branchId: string, dirty: boolean) => void;
  register: RegisterRowSave;
}) {
  const branchName = useBranchName();
  // The group as last read: a stale row's Reload rebuilds from the fresh option list too.
  const [group, setGroup] = useState(loadedGroup);
  const [stored, setStored] = useState(entry);
  const [draft, setDraft] = useState(() => draftOf(loadedGroup, entry));
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [priceError, setPriceError] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const name = branchName(stored.branch_id);
  const options = [...group.options].sort((a, b) => a.sort_order - b.sort_order || a.option_id.localeCompare(b.option_id));

  // The difference list the draft stands for; a price that does not parse keeps the row dirty and is caught on Save.
  const diff = options.flatMap((o): Entry[] => {
    const d = draft[o.option_id] ?? { offered: true, price: '' };
    if (!d.offered)
      return [
        {
          option_id: o.option_id,
          is_offered: false,
          price_minor_override: null,
        },
      ];
    if (d.price.trim() === '') return [];
    const parsed = parseRupees(d.price);
    return [
      {
        option_id: o.option_id,
        is_offered: true,
        price_minor_override: parsed.ok ? parsed.value : NaN,
      },
    ];
  });
  const storedDiff = options.flatMap((o): Entry[] => {
    const row = stored.options.find((x) => x.option_id === o.option_id);
    return row === undefined || (row.is_offered && row.price_minor_override === null) ? [] : [row];
  });
  const dirty =
    diff.length !== storedDiff.length ||
    diff.some((d, i) => {
      const s = storedDiff[i];
      return (
        s === undefined || s.option_id !== d.option_id || s.is_offered !== d.is_offered || s.price_minor_override !== d.price_minor_override
      );
    });
  useEffect(() => onDirty(stored.branch_id, dirty), [onDirty, stored.branch_id, dirty]);

  const drafted = { branch_id: stored.branch_id, options: diff };
  const f1 = nothingOffered(group, drafted);
  const omitted = menuDone && omittedAt(group, drafted, items);

  function reset(next: ModifierGroupBranch, nextGroup: ModifierGroup = group) {
    setGroup(nextGroup);
    setStored(next);
    setDraft(draftOf(nextGroup, next));
    setStale(false);
    setError(undefined);
    setPriceError(null);
  }

  async function reread() {
    const found = await findChoiceGroup(api, group.modifier_group_id);
    if (!found.ok) {
      setError(errorText(found.error) ?? undefined);
      return;
    }
    const fresh = found.data.group;
    const next = fresh?.branches.find((b) => b.branch_id === stored.branch_id);
    if (fresh === null || next === undefined) setError(t('errors.NOT_FOUND_stale'));
    else reset(next, fresh);
  }

  async function save(): Promise<boolean> {
    setError(undefined);
    setPriceError(null);
    const bad = diff.find((d) => Number.isNaN(d.price_minor_override) || (d.price_minor_override ?? 0) > MAX_PRICE);
    if (bad !== undefined) {
      setPriceError({
        id: bad.option_id,
        text: t('choice_group.price_invalid'),
      });
      return false;
    }
    setBusy(true);
    const result = await api.putModifierGroupBranch(group.modifier_group_id, stored.branch_id, {
      expected_version: stored.version,
      options: diff,
    });
    setBusy(false);
    if (result.ok) {
      reset(result.data.branch);
      return true;
    }
    const code = apiCode(result.error);
    if (code === 'CONFIG_STALE') setStale(true);
    else if (code === 'CONFIG_REFERENCE_INVALID' && result.error.kind === 'api') {
      const field = result.error.details['field'];
      // options.N… is an index into the difference list as sent (§8 "Errors").
      const at = typeof field === 'string' ? /^options\.(\d+)/.exec(field) : null;
      const sentEntry = at === null ? undefined : diff[Number(at[1])];
      if (field === 'modifier_group_id') setError(t('choice_group.branch_archived'));
      else if (sentEntry !== undefined)
        setPriceError({
          id: sentEntry.option_id,
          text: referenceText(result.error.details),
        });
      else setError(referenceText(result.error.details));
    } else if (code === 'MODIFIER_GROUP_NOT_FOUND') setError(t('choice_group.gone_title'));
    else if (code === 'BRANCH_NOT_FOUND') setError(t('choice_group.branch_gone'));
    else setError(errorText(result.error) ?? undefined);
    return false;
  }
  // ⚠️ 01c v1.8 ST-5: the page Save saves this row
  useRowSave(register, stored.branch_id, dirty, save);

  const offeredCount = options.filter((o) => draft[o.option_id]?.offered !== false).length;
  const chips = (
    <>
      {f1 ? (
        <span className="pos-chip pos-chip--warn">
          <Icon name="alert" />
          {t('choice_group.nothing_here')}
        </span>
      ) : offeredCount === options.length ? (
        <span className="pos-chip pos-chip--ok">
          <Icon name="check" />
          {fill(t('choice_group.all_offered'), { n: String(options.length) })}
        </span>
      ) : (
        <span className="pos-chip">
          <Icon name="x" />
          {fill(t('choice_group.n_off'), {
            n: String(options.length - offeredCount),
          })}
        </span>
      )}
      {diff
        .filter((d) => d.is_offered && !Number.isNaN(d.price_minor_override))
        .map((d) => (
          <span key={d.option_id} className="pos-chip pos-chip--accent">
            {options.find((o) => o.option_id === d.option_id)?.name}{' '}
            <span className="num">{`${t('owner.menu.rupees')} ${shownRupees(d.price_minor_override ?? 0)}`}</span>
          </span>
        ))}
      {omitted && (
        <span className="pos-chip pos-chip--warn">
          <Icon name="alert" />
          {fill(t('choice_groups.omitted'), { branch: name })}
        </span>
      )}
    </>
  );

  return (
    <BranchRow
      name={name}
      chips={chips}
      dirty={dirty}
      busy={busy}
      stale={stale}
      error={error}
      problem={priceError !== null}
      onReload={() => void reread()}
    >
      {f1 && (
        <div className="pos-banner pos-banner--warn" role="status" data-f1="">
          <Icon name="alert" />
          <p>
            {fill(t('choice_group.f1'), { group: group.name, branch: name })}
            <small>{t('choice_group.f1_save')}</small>
          </p>
        </div>
      )}
      <div className="pos-brow__opts">
        {options.map((o) => {
          const d = draft[o.option_id] ?? { offered: true, price: '' };
          const set = (change: Partial<Draft>) =>
            setDraft((prev) => ({
              ...prev,
              [o.option_id]: { ...d, ...change },
            }));
          return (
            <div key={o.option_id} className={`pos-brow__opt${d.offered ? '' : ' is-off'}`} data-option-id={o.option_id}>
              <span>
                {o.name}
                <small>{baseText(o)}</small>
              </span>
              <Switch
                checked={d.offered}
                disabled={archived}
                label={t('choice_group.offered_here')}
                name={fill(t('choice_group.offered_named'), { name: o.name })}
                onChange={(next) => set(next ? { offered: true } : { offered: false, price: '' })}
              />
              <label className={`pos-field${priceError?.id === o.option_id ? ' pos-field--error' : ''}`}>
                <span className="pos-input-affix">
                  <span>{t('owner.menu.rupees')}</span>
                  <input
                    className="pos-input pos-input--mono"
                    name="price_here"
                    inputMode="decimal"
                    placeholder={t('choice_group.same_as_base')}
                    aria-label={fill(t('choice_group.price_here_named'), {
                      name: o.name,
                    })}
                    value={d.price}
                    disabled={archived || !d.offered}
                    onChange={(e) => set({ price: e.target.value })}
                  />
                </span>
                {priceError?.id === o.option_id && <span className="pos-field__error">{priceError.text}</span>}
              </label>
            </div>
          );
        })}
      </div>
    </BranchRow>
  );
}
