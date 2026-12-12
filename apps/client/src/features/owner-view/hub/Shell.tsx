import { usePhone } from '../../../app/phone';
import { AppBar } from '../../../components/AppBar';
import { t } from '../../../i18n';

// 07 v0.9.3 §8 (G-13): /admin/owner/ starts with "← Hub admin". The tabs (Home, Sales, Leakage) are batch 6's.
export function OwnerViewHubShell() {
  const phone = usePhone();
  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={t('admin.nav_owner_view')} phone={phone} start={<a className="pos-btn pos-btn--ghost" href="/admin">{`← ${t('admin.owner.back')}`}</a>} />
      <main className="pos-content pos-admin__content" />
    </div>
  );
}
