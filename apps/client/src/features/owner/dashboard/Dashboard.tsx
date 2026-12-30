import { useMemo } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { navigate } from '../../../app/router';
import { Icon } from '../../../components/Icon';
import { t } from '../../../i18n';
import { AllBranches } from '../../owner-view/AllBranches';
import { OwnerView } from '../../owner-view/OwnerView';
import { useBranchName } from '../branch';
import { DeliveryPricesLine } from '../delivery-prices/DeliveryPrices';
import { StockShortageLine } from '../stock-shortage/StockShortage';
import { MenuButton } from '../Shell';
import { cloudBranches, cloudOwnerApi } from './api';

// 07 v0.9.3 §8 owner app (A4, D22): #/dashboard is one allowed branch's Dashboard, or All branches when the owner has
// several (a card opens #/dashboard/<branch_id>). The screens are the shared owner-view ones, read through
// cloudOwnerApi. The branch picker and the remembered branch stay for the config pages.
export function Dashboard(props: { api: CloudAdmin; branchIds: readonly string[]; branchId: string | null; onBranch: (branchId: string) => void }) {
  // Q07-64 (v0.9.7 §21): the owner view sits in the kit's scrolling content area, so every size scrolls (row jumps
  // scroll this box only, Q07-58)
  return (
    <div className="pos-content ov-content">
      <DashboardBody {...props} />
    </div>
  );
}

function DashboardBody({ api, branchIds, branchId, onBranch }: { api: CloudAdmin; branchIds: readonly string[]; branchId: string | null; onBranch: (branchId: string) => void }) {
  const name = useBranchName();
  // Q07-38: a branch id in the link that this owner may not see is said so; nothing is read, no other branch shows
  if (branchId !== null && !branchIds.includes(branchId)) {
    return (
      <div className="ov-root" data-where="cloud">
        <section className="ov-card ov-error" role="alert" data-state="no-access">
          <p>{t('owner_view.error.no_access')}</p>
          <a className="pos-btn" href="#/dashboard">
            {t(branchIds.length > 1 ? 'owner_view.nav.all_branches' : 'owner_view.nav.dashboard')}
          </a>
        </section>
      </div>
    );
  }
  const shown = branchIds.length === 1 ? (branchIds[0] ?? null) : branchId !== null && branchIds.includes(branchId) ? branchId : null;
  const owner = useMemo(() => (shown === null ? null : cloudOwnerApi(api, shown)), [api, shown]);

  if (owner === null || shown === null) {
    return <AllBranches load={(pick) => cloudBranches(api, pick)} branchName={name} onOpen={(id) => navigate(`/dashboard/${encodeURIComponent(id)}`)} start={<MenuButton />} />;
  }
  const start = (
    <>
      <MenuButton />
      {branchIds.length > 1 && (
        <a className="ov-back" href="#/dashboard" data-all-branches>
          <Icon name="back" />
          {t('owner_view.nav.all_branches')}
        </a>
      )}
    </>
  );
  const notice = (
    <>
      <DeliveryPricesLine api={api} branchId={shown} onOpen={() => onBranch(shown)} />
      <StockShortageLine api={api} branchId={shown} onOpen={() => onBranch(shown)} />
    </>
  );
  return <OwnerView key={shown} api={owner} branchName={name(shown)} start={start} notice={notice} />;
}
