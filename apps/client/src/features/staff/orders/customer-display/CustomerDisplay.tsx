import { useEffect, useRef, useState } from 'react';
import { en, fill, type MessageKey } from '../../../../i18n/en';
import { ur } from '../../../../i18n/ur';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { MONEY_DIR, money } from '../money';
import { readDeviceKey } from '../../../../api/hub-admin';
import { DISPLAY_HELLO, idleDisplay, openDisplayChannel, readDisplayMessage, type AnyDisplayMessage, type PayQrDisplayMessage } from './channel';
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

/**
 * ⚠️ 05a v1.0.10 CD-1 / CD-2: the QR image of a `pay_qr` message, fetched with this device's token (the route serves any
 * device of the branch) and shown from a blob URL; null until it loads (or when it cannot).
 */
function useQrImage(url: string | null): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (url === null || typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return;
    let gone = false;
    let made: string | null = null;
    void (async () => {
      try {
        const token = await readDeviceKey('token');
        const res = await fetch(url, { headers: token === null ? {} : { Authorization: `Bearer ${token}` } });
        if (!res.ok || gone) return;
        made = URL.createObjectURL(await res.blob());
        if (gone) URL.revokeObjectURL(made);
        else setSrc(made);
      } catch {
        // no image: the method name and the amount still show
      }
    })();
    return () => {
      gone = true;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [url]);
  return src;
}

/** ⚠️ 05a v1.0.11 CD-3 (owner 2026-11-29 DESK-UI): how long "Shukriya ✓" stays before the display goes idle */
export const THANKS_MS = 6_000;

/** the hand-off's bilingual line "English · اردو" of a desk string (strings-table.md) */
function DeskBilingual({ k }: { k: DeskKey }) {
  const [en, urText] = DESK_STRINGS[k];
  return <>{en} · <bdi lang="ur" dir="rtl">{urText}</bdi></>;
}

const WALLETS: DeskKey[] = ['qr.w.easypaisa', 'qr.w.jazzcash', 'qr.w.bank', 'qr.w.raast'];

/** the mode's name as the owner named it; a wallet's own name gets its Urdu (frame "Easypaisa · ایزی پیسہ") */
function ModeName({ name }: { name: string }) {
  const k = WALLETS.find((w) => DESK_STRINGS[w][0] === name);
  return k === undefined ? <bdi>{name}</bdi> : <DeskBilingual k={k} />;
}

/** ⚠️ 05a v1.0.11 CD-2 (frame CustomerDisplayQR): that mode's QR big, its name, "Scan and pay", the exact amount */
function PayQrView({ qr, src }: { qr: PayQrDisplayMessage; src: string | null }) {
  return (
    <div className="cd-qr">
      <div className="cd-u4-mode">
        <DeskIco n="qr" />
        <ModeName name={qr.mode_name} />
      </div>
      <div className="cd-u4-scan">{DESK_STRINGS['cd.scan'][0]}</div>
      <div className="tk-qr-img cd-u4-qr">{src !== null && <img className="cd-qr-img" src={src} alt={qr.mode_name} />}</div>
      <Amount minor={qr.amount_minor} className="cd-u4-big" />
      <div className="cd-u4-exact">
        <DeskBilingual k="cd.exact" />
      </div>
      {/* the hand-off's line names Easypaisa (strings-table.md `cd.any`); ⚠️ 05 v1.0.48 QB-11 (R2-32): JazzCash its own */}
      {qr.mode_name === DESK_STRINGS['qr.w.easypaisa'][0] ? (
        <div className="cd-u4-any">
          <DeskBilingual k="cd.any" />
        </div>
      ) : qr.mode_name === DESK_STRINGS['qr.w.jazzcash'][0] ? (
        <div className="cd-u4-any">
          {fill(en['cd.open_scan'], { name: DESK_STRINGS['qr.w.jazzcash'][0] })} ·{' '}
          <bdi lang="ur" dir="rtl">
            {fill(ur['cd.open_scan'] ?? en['cd.open_scan'], { name: DESK_STRINGS['qr.w.jazzcash'][1] })}
          </bdi>
        </div>
      ) : null}
    </div>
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
  const [message, setMessage] = useState<AnyDisplayMessage>(() => idleDisplay('en'));
  const qrSrc = useQrImage(message.kind === 'pay_qr' ? message.qr_url : null);
  // ⚠️ 05a v1.0.11 CD-3: the `paid` that ends a QR payment is "Shukriya ✓" for THANKS_MS, then idle
  const [thanks, setThanks] = useState<{ minor: number | null } | null>(null);
  const lastKind = useRef<AnyDisplayMessage['kind']>('idle');
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(thanksTimer.current), []);

  useEffect(() => {
    const channel = openDisplayChannel();
    if (channel === null) return;
    channel.addEventListener('message', (event: MessageEvent<unknown>) => {
      const next = readDisplayMessage(event.data);
      if (next === null) return;
      clearTimeout(thanksTimer.current);
      const afterQr = lastKind.current === 'pay_qr';
      lastKind.current = next.kind;
      if (next.kind === 'paid' && afterQr) {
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
        {thanks === null && message.kind !== 'pay_qr' && (
        <header className="cd-header">
          {/* frame CustomerDisplay "AC": the name's initials (the hub serves the branch name only; the restaurant's name is an owner-data gap) */}
          {branch !== '' && <span className="cd-mark" aria-label={branch}>{monogram(branch)}</span>}
        </header>
        )}
        {thanks === null && message.kind === 'idle' && <h1 className="cd-big"><Bilingual label="cd.welcome" /></h1>}
        {thanks !== null && <ThanksView minor={thanks.minor} />}
        {thanks === null && message.kind === 'pay_qr' && <PayQrView qr={message} src={qrSrc} />}
        {message.kind === 'cart' && (
          <>
            {/* ⚠️ 05 v1.0.58 QA6-27 (R6-27): the bill's service charge, tax, discount and rounding lines (the hub's summary) */}
            {(message.rows ?? []).length > 0 && (
              <ul className="cd-sum" data-cd-sum="">
                {(message.rows ?? []).map((r, i) => (
                  <li key={i} className="cd-label" data-cd-row={r.kind}>
                    <Bilingual label={`cd.row.${r.kind}`} />
                    {r.rate_bp !== undefined && <bdi dir="ltr"> {`${r.rate_bp / 100}%`}</bdi>}{' '}
                    <Amount minor={r.minor} />
                  </li>
                ))}
              </ul>
            )}
            <div className="cd-label"><Bilingual label="cd.total" /></div>
            <Amount minor={message.total_minor} className="cd-big" />
            {/* ⚠️ 05 v1.0.50 QD-13 (R3-33): "Ready by" only with a time (a dine-in bill from the desk has none) */}
            {message.ready_by_ms !== null && (
            <div className="tk-readyby">
              <span className="tk-readyby__ic"><Ico name="clock" /></span>
              <div className="tk-readyby__t">
                <small><Bilingual label="c.ready_by" /></small>
                <bdi className="cd-time" dir="ltr">{timeText(message.ready_by_ms, offset)}</bdi>
              </div>
            </div>
            )}
          </>
        )}
        {thanks === null && message.kind === 'paid' && (
          <div className="cd-paid">
            <h1 className="cd-big"><Ico name="check" /> <Bilingual label="cd.paid" /></h1>
            <div className="cd-label"><Bilingual label="cd.total" /> <Amount minor={message.total_minor} /></div>
            {message.change_minor !== undefined && (
              <div className="cd-label"><Bilingual label="cd.change" /> <Amount minor={message.change_minor} /></div>
            )}
          </div>
        )}
        {/* frame CustomerDisplay: the thanks line is Urdu only (the English "Thank you!" was extra) */}
        {/* ⚠️ 05a v1.0.11 CD-2, CD-3: the QR and Shukriya screens draw no header / footer (frames) */}
        {/* ⚠️ 05 v1.0.50 QD-13 (R3-33): the line names the token slip — only on an order with a ready time (a takeaway) */}
        {thanks === null && message.kind === 'cart' && message.ready_by_ms !== null && <footer className="cd-footer"><bdi lang="ur" dir="rtl">{ur['cd.thanks']}</bdi></footer>}
      </section>
    </main>
  );
}
