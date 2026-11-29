import { useEffect, useRef, useState } from 'react';
import { en, type MessageKey } from '../../../../i18n/en';
import { ur } from '../../../../i18n/ur';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { MONEY_DIR, money } from '../money';
import { DISPLAY_HELLO, idleDisplay, openDisplayChannel, readDisplayMessage, readPayQr, type PayQrMessage } from './channel';
import { DESK_STRINGS, type DeskKey } from '../../../desk/strings.gen';
import { Ico as DeskIco } from '../../../desk/parts';
import '../../../desk/devices/display-styles';
import { monogram } from '../sheets/TkSheetParts';

function Bilingual({ label }: { label: MessageKey }) {
  return <>{en[label]} · <bdi lang="ur" dir="rtl">{ur[label]}</bdi></>;
}

function MenuName({ name }: { name: string }) {
  // Menu names are a single configured label. Preserve a bilingual label when it already includes Urdu.
  const bilingual = /^(.+?) · (\p{Script=Arabic}.*)$/u.exec(name);
  return bilingual === null
    ? <bdi>{name}</bdi>
    : <span><bdi>{bilingual[1]}</bdi> · <bdi lang="ur" dir="rtl">{bilingual[2]}</bdi></span>;
}

function Amount({ minor, className = '' }: { minor: number | null; className?: string }) {
  return <bdi className={className} dir={MONEY_DIR}>{minor === null ? '—' : money(minor)}</bdi>;
}

/** ⚠️ 05a v1.0.11 CD-3: how long "Shukriya ✓" stays before the display goes idle ("a few seconds") */
export const THANKS_MS = 6_000;

/** the hand-off's bilingual line "English · اردو" of a desk string (strings-table.md) */
function DeskBilingual({ k }: { k: DeskKey }) {
  const [en, ur] = DESK_STRINGS[k];
  return <>{en} · <bdi lang="ur" dir="rtl">{ur}</bdi></>;
}

const WALLETS: DeskKey[] = ['qr.w.easypaisa', 'qr.w.jazzcash', 'qr.w.bank', 'qr.w.raast'];

/** the mode's name as the owner named it; a wallet's own name gets its Urdu (frame "Easypaisa · ایزی پیسہ") */
function ModeName({ name }: { name: string }) {
  const k = WALLETS.find((w) => DESK_STRINGS[w][0] === name);
  return k === undefined ? <bdi>{name}</bdi> : <DeskBilingual k={k} />;
}

/** ⚠️ 05a v1.0.11 CD-2 (frame CustomerDisplayQR): that mode's QR big, its name, "Scan and pay", the exact amount */
function PayQrView({ qr }: { qr: PayQrMessage }) {
  return (
    <>
      <div className="cd-u4-mode">
        <DeskIco n="qr" />
        <ModeName name={qr.mode_name} />
      </div>
      <div className="cd-u4-scan">{DESK_STRINGS['cd.scan'][0]}</div>
      <div className="tk-qr-img cd-u4-qr">{qr.qr_url !== null && <img src={qr.qr_url} alt="" />}</div>
      <Amount minor={qr.amount_minor} className="cd-u4-big" />
      <div className="cd-u4-exact">
        <DeskBilingual k="cd.exact" />
      </div>
      {/* the hand-off's line names Easypaisa (strings-table.md `cd.any`): shown on that wallet only */}
      {qr.mode_name === DESK_STRINGS['qr.w.easypaisa'][0] && (
        <div className="cd-u4-any">
          <DeskBilingual k="cd.any" />
        </div>
      )}
    </>
  );
}

/** ⚠️ 05a v1.0.11 CD-3 (frame CustomerDisplayThanks): "Shukriya ✓" with the paid amount */
function ThanksView({ minor }: { minor: number | null }) {
  return (
    <>
      <div className="cd-u4-ok">
        <DeskIco n="check" />
      </div>
      <div className="cd-u4-thanks">{DESK_STRINGS['cd.thanks'][0]}</div>
      <bdi className="cd-u4-ur" lang="ur" dir="rtl">{DESK_STRINGS['cd.thanks'][1]}</bdi>
      <Amount minor={minor} className="cd-u4-paid" />
      <div className="cd-u4-sub">{DESK_STRINGS['cd.thanks_p'][0]}</div>
    </>
  );
}

export function CustomerDisplay({ utcOffsetMs }: { utcOffsetMs?: number } = {}) {
  // Both values are already in the staff HTML. Opening the display does not start a staff session.
  const [offset] = useState(() => utcOffsetMs ??
    (Number(document.querySelector<HTMLMetaElement>('meta[name="pos-hub-utc-offset-ms"]')?.content) || 0));
  const [branch] = useState(() => document.querySelector<HTMLMetaElement>('meta[name="pos-branch-name"]')?.content ?? '');
  const [message, setMessage] = useState(() => idleDisplay('en'));
  // ⚠️ 05a v1.0.10 CD-1: the QR of a desk payment over the screen; the `paid` that clears it is "Shukriya ✓" (CD-3)
  const [qr, setQr] = useState<PayQrMessage | null>(null);
  const [thanks, setThanks] = useState<{ minor: number | null } | null>(null);
  const qrRef = useRef<PayQrMessage | null>(null);
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(thanksTimer.current), []);

  useEffect(() => {
    const channel = openDisplayChannel();
    if (channel === null) return;
    channel.addEventListener('message', (event: MessageEvent<unknown>) => {
      const pay = readPayQr(event.data);
      if (pay !== null) {
        clearTimeout(thanksTimer.current);
        qrRef.current = pay;
        setQr(pay);
        setThanks(null);
        return;
      }
      const next = readDisplayMessage(event.data);
      if (next === null) return;
      const hadQr = qrRef.current !== null;
      qrRef.current = null;
      setQr(null);
      clearTimeout(thanksTimer.current);
      if (next.kind === 'paid' && hadQr) {
        setThanks({ minor: next.total_minor });
        thanksTimer.current = setTimeout(() => {
          setThanks(null);
          setMessage(idleDisplay(next.lang));
        }, THANKS_MS);
        return;
      }
      setThanks(null);
      setMessage(next);
    });
    // BUG-11: ask the order screen for what it shows now (it answers at once)
    channel.postMessage(DISPLAY_HELLO);
    return () => channel.close();
  }, []);

  return (
    <main className="pu v-brand cd" lang="en" dir="ltr" data-theme="light">
      {message.kind === 'cart' && (
        <section className="cd-l">
          <h2><Bilingual label="cd.order" /></h2>
          <ul>
            {message.lines.map((line, index) => (
              <li className="cd-row" key={index}>
                <bdi className="q" dir="ltr">{line.qty}×</bdi>
                <MenuName name={line.name} />
                <Amount minor={line.line_minor} className="cd-price" />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={message.kind === 'cart' ? 'cd-r' : 'cd-r cd-centered'} aria-live="polite">
        {qr !== null && <PayQrView qr={qr} />}
        {qr === null && thanks !== null && <ThanksView minor={thanks.minor} />}
        {qr === null && thanks === null && (
        <>
        <header className="cd-header">
          {/* frame CustomerDisplay "AC": the name's initials (the hub serves the branch name only; the restaurant's name is an owner-data gap) */}
          {branch !== '' && <span className="cd-mark" aria-label={branch}>{monogram(branch)}</span>}
        </header>
        {message.kind === 'idle' && <h1 className="cd-big"><Bilingual label="cd.welcome" /></h1>}
        {message.kind === 'cart' && (
          <>
            <div className="cd-label"><Bilingual label="cd.total" /></div>
            <Amount minor={message.total_minor} className="cd-big" />
            <div className="tk-readyby">
              <span className="tk-readyby__ic"><Ico name="clock" /></span>
              <div className="tk-readyby__t">
                <small><Bilingual label="c.ready_by" /></small>
                <bdi className="cd-time" dir="ltr">{message.ready_by_ms === null ? '—' : timeText(message.ready_by_ms, offset)}</bdi>
              </div>
            </div>
          </>
        )}
        {message.kind === 'paid' && (
          <div className="cd-paid">
            <h1 className="cd-big"><Ico name="check" /> <Bilingual label="cd.paid" /></h1>
            <div className="cd-label"><Bilingual label="cd.total" /> <Amount minor={message.total_minor} /></div>
            {message.change_minor !== undefined && (
              <div className="cd-label"><Bilingual label="cd.change" /> <Amount minor={message.change_minor} /></div>
            )}
          </div>
        )}
        {/* frame CustomerDisplay: the thanks line is Urdu only (the English "Thank you!" was extra) */}
        <footer className="cd-footer"><bdi lang="ur" dir="rtl">{ur['cd.thanks']}</bdi></footer>
        </>
        )}
      </section>
    </main>
  );
}
