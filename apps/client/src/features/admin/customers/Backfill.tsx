import { useState } from 'react';
import { usePhone } from '../../../app/phone';
import { newUlid } from '../../../app/ulid';
import { AppBar } from '../../../components/AppBar';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { AdminSignIn, errorText } from '../kitchen-screens/KitchenScreens';
import type { BackfillResult, CustomersAdminApi } from './api';

// 13 v1.1 §6.1 #11, §6.1a, row H-2 (00 HPA; owner 13-Q5: in the pilot; no design hand-off — the existing admin page
// pattern, as the Fiscal page): the hub admin "Backfill customers" page. One button runs BackfillCustomers to the
// end: call after call (200 orders each) until `remaining` is 0, the totals adding up on screen. Each call is a new
// command_id (each is a new batch from the hub's cursor). A refusal stops the run and shows the error.
export function BackfillApp({ api }: { api: CustomersAdminApi }) {
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  if (!signedIn) {
    return <AdminSignIn api={api} title={t('customers_backfill.title')} chip="customers_backfill.sign_in" noAdmins="customers_backfill.no_admins" onLoggedIn={() => setSignedIn(true)} />;
  }
  return <Backfill api={api} />;
}

/** Safety stop: 500 calls × 200 orders = 100 000 orders, far above a branch's history; a runaway loop ends here. */
export const MAX_CALLS = 500;

function Backfill({ api }: { api: CustomersAdminApi }) {
  const phone = usePhone();
  const [busy, setBusy] = useState(false);
  const [totals, setTotals] = useState<BackfillResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setDone(false);
    let sum: BackfillResult = { created: 0, linked: 0, remaining: 0 };
    setTotals(sum);
    for (let i = 0; i < MAX_CALLS; i += 1) {
      const answer = await api.backfill(newUlid());
      if (!answer.ok) {
        setProblem(errorText(answer.error));
        break;
      }
      sum = { created: sum.created + answer.data.created, linked: sum.linked + answer.data.linked, remaining: answer.data.remaining };
      setTotals(sum);
      if (answer.data.linked === 0 || answer.data.remaining === 0) {
        setDone(true);
        break;
      }
    }
    setBusy(false);
  };

  return (
    <div className="pos-page pos-page--fit">
      <AppBar title={t('customers_backfill.title')} phone={phone} />
      <main className="pos-content pos-admin__content">
        <section className="ad-stack">
          <div className="ad-sec__h">
            <div>
              <h2>{t('customers_backfill.title')}</h2>
              <p>{t('customers_backfill.help')}</p>
            </div>
          </div>
          <button type="button" className="pos-btn" disabled={busy} onClick={() => void run()}>
            {busy ? t('customers_backfill.running') : t('customers_backfill.run')}
          </button>
          {totals !== null && (
            <p data-backfill-totals role="status">
              {fill(t('customers_backfill.totals'), { linked: String(totals.linked), created: String(totals.created), remaining: String(totals.remaining) })}
            </p>
          )}
          {done && problem === null && <p data-backfill-done>{t('customers_backfill.done')}</p>}
          {problem !== null && (
            <p className="pos-field__error" role="alert">
              {problem}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
