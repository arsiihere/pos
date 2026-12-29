import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { day, named } from '../../suppliers/format';

/** P-31, P-32: until when the entries are here, and whether some are still missing */
export interface Fresh {
  as_of: number | null;
  state: 'ok' | 'loading' | 'behind';
}
export function Freshness({ data }: { data: Fresh }) {
  if (data.state === 'ok') return null;
  return (
    <p className="kh-note" role="status" data-fresh={data.state}>
      {t(data.state === 'loading' ? 'kh.owner.loading' : 'kh.owner.behind')}
    </p>
  );
}
/** "28 Dec, 4:10 PM", in the page's language */
export const asOfText = (ms: number): string => `${day(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms))}${t('kh.comma')}${named(new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(ms))}`;
/** `have`: it is the other way, they have money of ours (P-40) */
export const weOwe = (as_of: number | null, have = false): string => (as_of === null ? t(have ? 'kh.list.they_have' : 'kh.we_owe') : fill(t(have ? 'kh.owner.have_at' : 'kh.owner.we_owe_at'), { t: asOfText(as_of) }));

export function BranchPick({ branchId, branchIds, onBranch }: { branchId: string; branchIds: readonly string[]; onBranch: (id: string) => void }) {
  const branchName = useBranchName();
  if (branchIds.length < 2) return null;
  return (
    <label className="pos-field">
      <span className="pos-field__label">{t('owner.branch')}</span>
      <select className="pos-select" name="branch" value={branchId} onChange={(e) => onBranch(e.target.value)}>
        {branchIds.map((id) => (
          <option key={id} value={id}>
            {branchName(id)}
          </option>
        ))}
      </select>
    </label>
  );
}
