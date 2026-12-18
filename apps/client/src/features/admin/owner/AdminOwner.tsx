import { useState } from 'react';
import { useLanguage } from '../../../app/language';
import { usePhone } from '../../../app/phone';
import { LanguageRow } from '../../owner/LanguageRow';
import { AppBar } from '../../../components/AppBar';
import { Banner } from '../../../components/Banner';
import { Icon } from '../../../components/Icon';
import { t } from '../../../i18n';
import { OwnerView } from '../../owner-view/OwnerView';
import { AdminSignIn } from '../kitchen-screens/KitchenScreens';
import type { HubOwnerApi } from './api';

// 07 v0.9.3 §8 hub page, A4, G-13: /admin/owner/ — "← Hub admin", then the same screens the owner app shows, read
// from the hub (§6.1, hubOwnerApi). Admin session + `view-reports`; without it the page reads nothing and says why
// (the hub's 403 stays the authority). No All branches and no "Not live" here: the hub is the branch.

function BackToHub() {
  return (
    <a className="ov-back" href="/admin">
      <Icon name="back" />
      {t('admin.owner.back')}
    </a>
  );
}

export function AdminOwnerApp({ api }: { api: HubOwnerApi }) {
  // ⚠️ 01a v2.18 LS-3 (07 v0.9.10 §8): a picked language redraws the page now (keyed by it)
  const lang = useLanguage();
  return <AdminOwnerPage key={lang} api={api} />;
}

function AdminOwnerPage({ api }: { api: HubOwnerApi }) {
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  if (!signedIn) {
    return <AdminSignIn api={api} title={t('admin.nav_owner_view')} chip="admin.owner.sign_in" noAdmins="food_cost.no_admins" onLoggedIn={() => setSignedIn(true)} />;
  }
  if (!api.canViewReports()) return <NoReports />;
  return (
    <>
      <OwnerView api={api.owner} branchName="" start={<BackToHub />} />
      <p className="ov-note-s ov-same">{t('admin.owner.same')}</p>
      {/* ⚠️ 01a v2.18 LS-3: Language — English / اردو, next to the same-figures note */}
      <LanguageRow className="ov-lang--hub" />
    </>
  );
}

function NoReports() {
  const phone = usePhone();
  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={t('admin.nav_owner_view')} phone={phone} start={<BackToHub />} />
      <main className="pos-content pos-admin__content">
        <Banner tone="warn" text={t('admin.owner.no_perm')} detail={t('admin.owner.no_perm_b')} />
      </main>
    </div>
  );
}
