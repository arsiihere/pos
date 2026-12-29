import { useCallback, useEffect, useRef, useState } from 'react';
import type { HubError } from '../../../api/hub-admin';
import { usePhone } from '../../../app/phone';
import { newUlid } from '../../../app/ulid';
import { AppBar } from '../../../components/AppBar';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { AdminSignIn, errorText } from '../kitchen-screens/KitchenScreens';
import type { Qr, TableCard, TableCardsApi, TableCardsData } from './api';

// 02q R12-3, R12-4: the cards that stand on the tables. What is on the screen is what the printer gets: four cards of A6
// on a sheet of A4. The words on a card are in both languages, whatever language this page is in.

export function TableCardsApp({ api }: { api: TableCardsApi }) {
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  if (!signedIn) return <AdminSignIn api={api} title={t('table_cards.title')} chip="table_cards.sign_in" noAdmins="table_cards.no_admins" onLoggedIn={() => setSignedIn(true)} />;
  return <TableCards api={api} onSignedOut={() => setSignedIn(false)} />;
}

const QrCode = ({ qr, label }: { qr: Qr; label: string }) => (
  <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
    <path d={qr.d} />
  </svg>
);

/** QA P5-23: the paper does not grow, so a long name gets smaller letters, by its length and its longest word */
function nameSize(name: string): string | undefined {
  const word = Math.max(...name.split(/\s+/).map((w) => w.length));
  if (name.length <= 9) return undefined;
  if (name.length <= 20 && word <= 12) return 'tc-name--m';
  return name.length <= 36 && word <= 16 ? 'tc-name--s' : 'tc-name--xs';
}

function Card({ table, wifi }: { table: TableCard & { card: NonNullable<TableCard['card']> }; wifi: TableCardsData['wifi'] }) {
  return (
    <article className="tc-card" dir="ltr">
      <h3 className={nameSize(table.name)}><bdi>{table.name}</bdi></h3>
      <div className={`tc-steps${wifi === null ? ' tc-steps--one' : ''}`}>
        {wifi !== null && (
          <section>
            <p lang="en">1. Join our Wi-Fi</p>
            <p lang="ur" dir="rtl">وائی فائی سے جڑیں</p>
            <QrCode qr={wifi.qr} label={`Wi-Fi ${wifi.ssid}`} />
            <small className={wifi.ssid.length + (wifi.password?.length ?? 0) > 40 ? 'tc-wifi--long' : 'tc-wifi'}>
              <span>Wi-Fi / <span lang="ur">وائی فائی</span></span>
              <b><bdi>{wifi.ssid}</bdi></b>
              {wifi.password !== null && (
                <>
                  <span>Password / <span lang="ur">پاس ورڈ</span></span>
                  <b><bdi>{wifi.password}</bdi></b>
                </>
              )}
            </small>
          </section>
        )}
        <section>
          <p lang="en">{wifi === null ? '' : '2. '}See the menu, order</p>
          <p lang="ur" dir="rtl">مینو دیکھیں، آرڈر دیں</p>
          <QrCode qr={table.card.qr} label={table.card.url} />
          <small><bdi>{table.card.url.replace('http://', '')}</bdi></small>
        </section>
      </div>
      <footer>
        <span lang="en">Point your phone’s camera at the code</span>
        <span lang="ur" dir="rtl">فون کا کیمرا کوڈ پر رکھیں</span>
      </footer>
    </article>
  );
}

function TableCards({ api, onSignedOut }: { api: TableCardsApi; onSignedOut: () => void }) {
  const phone = usePhone();
  const [data, setData] = useState<TableCardsData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [floor, setFloor] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** one card alone on the paper */
  const [only, setOnly] = useState<string | null>(null);

  /** QA P5-17: the session is over: the PIN, as on the other admin pages */
  const leave = useRef(onSignedOut);
  const failed = useCallback((error: HubError) => (error.kind === 'signed_out' ? leave.current() : setProblem(errorText(error))), []);
  const load = useCallback(async () => {
    let r = await api.cards();
    if (r.ok && r.data.door !== null) {
      const without = r.data.floors.flatMap((f) => f.tables.filter((x) => x.card === null).map((x) => x.table_id));
      if (without.length > 0) {
        const made = await api.ensure(without.slice(0, 500), newUlid());
        if (!made.ok) return failed(made.error);
        r = await api.cards();
      }
    }
    if (!r.ok) return failed(r.error);
    setProblem(null);
    setData(r.data);
  }, [api, failed]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (only === null) return;
    window.print();
    setOnly(null);
  }, [only]);

  const replace = async (table_id: string) => {
    setBusy(true);
    const r = await api.newCode(table_id, newUlid());
    if (r.ok) await load();
    else failed(r.error);
    setAsked(null);
    setBusy(false);
  };

  const tables = (data?.floors ?? []).filter((f) => floor === '' || f.floor_id === floor).flatMap((f) => f.tables);
  const ready = tables.filter((x): x is TableCard & { card: NonNullable<TableCard['card']> } => x.card !== null);
  return (
    <div className="pos-page tc-page">
      <div className="tc-noprint">
        <AppBar title={t('table_cards.title')} phone={phone} />
        <main className="pos-content pos-admin__content">
          <p>{t('table_cards.help')}</p>
          {problem !== null && <p className="pos-field__error" role="alert">{problem}</p>}
          {data === null && problem === null && <Skeleton lines={4} />}
          {data !== null && data.door === null && <p role="status">{t('table_cards.no_door')}</p>}
          {data !== null && data.door !== null && data.wifi === null && <p role="status">{t('table_cards.no_wifi')}</p>}
          {data !== null && data.door !== null && data.floors.every((f) => f.tables.length === 0) && <p role="status">{t('table_cards.empty')}</p>}
          {ready.length > 0 && (
            <div className="tc-tools">
              <label className="pos-field">
                <span className="pos-field__label">{t('table_cards.show')}</span>
                <select className="pos-select" name="floor" value={floor} onChange={(e) => setFloor(e.target.value)}>
                  <option value="">{t('table_cards.all')}</option>
                  {data!.floors.filter((f) => f.tables.length > 0).map((f) => <option key={f.floor_id} value={f.floor_id}>{f.name}</option>)}
                </select>
              </label>
              <button type="button" className="pos-btn pos-btn--primary" onClick={() => window.print()}>{fill(t('table_cards.print_n'), { n: String(ready.length) })}</button>
            </div>
          )}
        </main>
      </div>
      <div className="tc-sheet">
        {ready.map((x) => (
          <div key={x.table_id} className={`tc-slot${only !== null && only !== x.table_id ? ' tc-noprint' : ''}`} data-table={x.table_id}>
            <Card table={x} wifi={data!.wifi} />
            <div className="tc-noprint tc-under">
              {asked === x.table_id ? (
                <>
                  <p>{fill(t('table_cards.new_code_ask'), { table: x.name })}</p>
                  <button type="button" className="pos-btn pos-btn--primary" disabled={busy} onClick={() => void replace(x.table_id)}>{t('table_cards.new_code_yes')}</button>
                  <button type="button" className="pos-btn" disabled={busy} onClick={() => setAsked(null)}>{t('table_cards.new_code_no')}</button>
                </>
              ) : (
                <>
                  <button type="button" className="pos-btn" onClick={() => setOnly(x.table_id)}>{t('table_cards.print_one')}</button>
                  <button type="button" className="pos-btn" onClick={() => setAsked(x.table_id)}>{t('table_cards.new_code')}</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
