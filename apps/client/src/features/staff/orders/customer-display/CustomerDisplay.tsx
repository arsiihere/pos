import { useEffect, useRef, useState } from 'react';
import { en, fill, type MessageKey } from '../../../../i18n/en';
import { ur } from '../../../../i18n/ur';
import { MONEY_DIR, money } from '../money';
import { readDeviceKey } from '../../../../api/hub-admin';
import { DISPLAY_HELLO, THANKS_MS, idleDisplay, openDisplayChannel, readDisplayMessage, type DisplayMessage, type PayDisplayMessage } from './channel';
import { DESK_STRINGS, type DeskKey } from '../../../desk/strings.gen';
import { Ico as DeskIco } from '../../../desk/parts';
import '../../../desk/devices/display-styles';
import { monogram } from '../sheets/TkSheetParts';

function Bilingual({ label }: { label: MessageKey }) {
  return <>{en[label]} · <bdi lang="ur" dir="rtl">{ur[label]}</bdi></>;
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

export { THANKS_MS };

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

/**
 * ⚠️ 05a v1.0.11 CD-2 (frame CustomerDisplayQR) + 05 v1.0.60 QA7-2 (R7-2): the bill the counter is paying — the method's
 * name, the exact amount at it, and for a wallet its QR big with "Scan and pay"
 */
function PayView({ pay, src }: { pay: PayDisplayMessage; src: string | null }) {
  const qr = pay.qr_url !== null;
  return (
    <div className={qr ? 'cd-qr' : 'cd-qr cd-pay'} data-cd-pay={pay.mode_name}>
      <div className="cd-u4-mode">
        {qr && <DeskIco n="qr" />}
        <ModeName name={pay.mode_name} />
      </div>
      {qr && <div className="cd-u4-scan">{DESK_STRINGS['cd.scan'][0]}</div>}
      {qr && <div className="tk-qr-img cd-u4-qr">{src !== null && <img className="cd-qr-img" src={src} alt={pay.mode_name} />}</div>}
      {!qr && <div className="cd-label"><Bilingual label="cd.to_pay" /></div>}
      <Amount minor={pay.amount_minor} className="cd-u4-big" />
      {qr && (
        <div className="cd-u4-exact">
          <DeskBilingual k="cd.exact" />
        </div>
      )}
      {/* the hand-off's line names Easypaisa (strings-table.md `cd.any`); ⚠️ 05 v1.0.48 QB-11 (R2-32): JazzCash its own */}
      {qr && pay.mode_name === DESK_STRINGS['qr.w.easypaisa'][0] ? (
        <div className="cd-u4-any">
          <DeskBilingual k="cd.any" />
        </div>
      ) : qr && pay.mode_name === DESK_STRINGS['qr.w.jazzcash'][0] ? (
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

/** ⚠️ 05a v1.0.11 CD-3 (frame CustomerDisplayThanks) + 05 v1.0.60 QA7-2: "Thank you · Rs X" after Paid */
function ThanksView({ minor, modeName }: { minor: number; modeName?: string | undefined }) {
  return (
    <div className="cd-thanks" data-cd-thanks="">
      <div className="cd-u4-ok">
        <DeskIco n="check" />
      </div>
      <div className="cd-u4-thanks">
        {/* ⚠️ 05 v1.0.73 QA15-9: the method with the amount ("Thank you · Cash · Rs 329") */}
        <Bilingual label="cd.thank_you" /> · {modeName ? <span data-cd-method="">{modeName} · </span> : null}
        <Amount minor={minor} className="cd-u4-paid" />
      </div>
    </div>
  );
}

export function CustomerDisplay() {
  // The branch name is already in the staff HTML. Opening the display does not start a staff session.
  const [branch] = useState(() => document.querySelector<HTMLMetaElement>('meta[name="pos-branch-name"]')?.content ?? '');
  const [message, setMessage] = useState<DisplayMessage>(() => idleDisplay('en'));
  const qrSrc = useQrImage(message.kind === 'pay' ? message.qr_url : null);
  // ⚠️ 05 v1.0.60 QA7-2 (R7-2): every `paid` is "Thank you · Rs X" for THANKS_MS, then idle — never a paid screen that stays
  const thanksTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(thanksTimer.current), []);

  useEffect(() => {
    const channel = openDisplayChannel();
    if (channel === null) return;
    channel.addEventListener('message', (event: MessageEvent<unknown>) => {
      const next = readDisplayMessage(event.data);
      if (next === null) return;
      clearTimeout(thanksTimer.current);
      setMessage(next);
      if (next.kind === 'paid') thanksTimer.current = setTimeout(() => setMessage(idleDisplay(next.lang)), THANKS_MS);
    });
    // BUG-11: ask the sender for what it shows now (it answers at once)
    channel.postMessage(DISPLAY_HELLO);
    return () => channel.close();
  }, []);

  return (
    <main className="pu v-brand cd" lang="en" dir="ltr" data-theme="light" data-cd-state={message.kind}>
      <section className="cd-r cd-centered" aria-live="polite">
        {message.kind === 'idle' && (
          <>
            <header className="cd-header">
              {/* frame CustomerDisplay "AC": the name's initials (the hub serves the branch name only) */}
              {branch !== '' && <span className="cd-mark" aria-label={branch}>{monogram(branch)}</span>}
            </header>
            <h1 className="cd-big"><Bilingual label="cd.welcome" /></h1>
          </>
        )}
        {message.kind === 'pay' && <PayView pay={message} src={qrSrc} />}
        {message.kind === 'paid' && <ThanksView minor={message.amount_minor} modeName={message.mode_name} />}
      </section>
    </main>
  );
}
