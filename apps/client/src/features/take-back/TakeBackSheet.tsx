import type { TakeBackBody, TakeBackRow } from '@pos/domain';
import { useEffect, useRef, useState } from 'react';
import type { HubError } from '../../api/hub-admin';
import { newUlid } from '../../app/ulid';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { itemText } from '../../i18n/line-qty';
import { answerErrorText, timeText } from '../alerts/labels';
import { PinKeys, type PinError } from '../alerts/PinStep';
import { Ico } from '../alerts/ui';
import { identifierText } from '../kds/station/Identifier';
import { showOrderError, Sheet } from '../staff/orders/view/LineActions';
import { useShell } from '../staff/shell/hooks';
import { definitiveRefusal } from '../staff/tables/errors';
import '../../../../../packages/ui-kit/components/staff-24-take-back.css';

// 24 v0.3 §2 "The sheet" (pictures 24, 27), the same at the Pass and in a waiter's table or token: the dish tapped is
// ticked, what was given out together with it is offered; one line says where it goes back to. The hub's answer
// (`given-out?order_id`) says so, also why not, and whether an OK is needed: then the own PIN, or a request.

interface TakeBackResult {
  taken_back: string[];
  skipped: string[];
  request_id: string | null;
}

/** §2: where the ticked rows go back to, one sentence for each way. */
export function whereTexts(rows: readonly TakeBackRow[], nowMs: number, utcOffsetMs: number): string[] {
  const since = rows.flatMap((r) => (r.to === 'done' && r.since !== null ? [r.since] : []));
  const first = Math.min(...since);
  return [
    ...(since.length === 0 ? [] : [fill(t('tb.to_pass'), { time: timeText(first, utcOffsetMs), n: String(Math.max(0, Math.floor((nowMs - first) / 60_000))) })]),
    ...(rows.some((r) => r.to === 'cooking') ? [t('tb.to_kitchen')] : []),
    ...(rows.some((r) => r.to === 'open') ? [t('tb.to_open')] : []),
  ];
}

const PIN_CODES = new Set(['PIN_INVALID', 'PIN_LOCKED_OUT', 'DEVICE_LOCKED_OUT']);

export interface TakeBackSheetProps {
  order_id: string;
  /** the dish tapped (one piece of its row) */
  from: string;
  /** "T7" in the title, until the hub's answer is there */
  ident?: string;
  onClose(): void;
  /** taken back, or asked */
  onDone(): void;
}

export function TakeBackSheet({ order_id, from, ident, onClose, onDone }: TakeBackSheetProps) {
  const shell = useShell();
  const [body, setBody] = useState<TakeBackBody | null>(null);
  const [failed, setFailed] = useState<HubError | null>(null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [on, setOn] = useState<ReadonlySet<string>>(new Set([from]));
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [pinError, setPinError] = useState<PinError | null>(null);
  const alive = useRef(true);
  /** one tap = one command id until the hub's answer is known, so a lost reply is never a second take-back (00 M19) */
  const attempt = useRef<{ id: string; of: string } | null>(null);

  const load = async () => {
    const answer = await shell.api.query<TakeBackBody>(`/queries/given-out?order_id=${encodeURIComponent(order_id)}`);
    if (!alive.current) return;
    setFailed(answer.ok ? null : answer.error);
    if (answer.ok) setBody(answer.data);
  };
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
    // read once when the sheet opens, and again after a refusal
  }, [order_id]);

  const tapped = body?.rows.find((r) => r.order_item_ids.includes(from));
  const rows = tapped === undefined ? [] : [tapped, ...body!.rows.filter((r) => r !== tapped && r.together === tapped.together)];
  const keyOf = (r: TakeBackRow) => r.order_item_ids[0]!;
  const isOn = (r: TakeBackRow) => (r === tapped ? !off.has(keyOf(r)) : on.has(keyOf(r)));
  const ticked = rows.filter(isOn);
  const toggle = (r: TakeBackRow) => {
    const flip = (cur: ReadonlySet<string>) => {
      const next = new Set(cur);
      if (!next.delete(keyOf(r))) next.add(keyOf(r));
      return next;
    };
    if (r === tapped) setOff(flip);
    else setOn(flip);
  };

  const send = async (withPin?: string) => {
    if (busy || ticked.length === 0) return;
    const order_item_ids = ticked.flatMap((r) => r.order_item_ids);
    const of = JSON.stringify([order_item_ids, withPin === undefined]);
    const mine = attempt.current?.of === of ? attempt.current : { id: newUlid(), of };
    attempt.current = mine;
    setBusy(true);
    const answer = await shell.api.command<TakeBackResult>('TakeBack', { order_id, order_item_ids, ...(withPin === undefined ? {} : { pin: withPin }) }, { commandId: mine.id });
    setBusy(false);
    if (answer.ok) {
      attempt.current = null;
      const { taken_back, request_id } = answer.data;
      shell.toasts.show(request_id !== null ? { text: t('tb.asked'), tone: 'info' } : taken_back.length > 0 ? { text: t('tb.done'), tone: 'ok' } : { text: t('tb.gone'), tone: 'warn' });
      onDone();
      return;
    }
    if (definitiveRefusal(answer.error) === null && answer.error.kind !== 'signed_out') {
      shell.toasts.show({ text: t('line.err.lost'), tone: 'warn' });
      return;
    }
    attempt.current = null;
    const e = answer.error;
    if (e.kind === 'api' && PIN_CODES.has(e.code)) {
      setPin('');
      setPinError({ text: answerErrorText(e.code, e.details), tone: 'danger', icon: e.code === 'PIN_INVALID' ? 'warn' : 'lock' });
      return;
    }
    setPin(null);
    // the hub's own sentence comes with the next read (a day closed meanwhile, a bill paid)
    if (e.kind === 'signed_out') showOrderError(shell, e, () => {});
    await load();
  };

  const title = `${t('tb.take_back')} · ${tapped === undefined ? (ident ?? '') : identifierText(tapped.identifier)}`.replace(/ · $/, '');
  const up = shell.online;
  const notNow = (
    <button type="button" className="btn" onClick={onClose}>
      {t('tb.not_now')}
    </button>
  );

  if (pin !== null)
    return (
      <Sheet title={title} onClose={onClose} actions={notNow}>
        <div className="pin" data-tb-pin="">
          <PinKeys
            length={pin.length}
            disabled={busy || !up}
            actionLabel={t('tb.take_back')}
            onDigit={(d) => {
              setPinError(null);
              setPin((p) => ((p ?? '').length < 6 ? (p ?? '') + d : p));
            }}
            onBack={() => setPin((p) => (p ?? '').slice(0, -1))}
            onSubmit={() => void send(pin)}
            error={up ? pinError : { text: t('tb.offline'), tone: 'warn', icon: 'wifioff' }}
            guardMs={400}
          />
        </div>
      </Sheet>
    );

  const why = body === null ? null : body.refusal !== null ? t(`tb.why.${body.refusal}`) : tapped === undefined ? t('tb.gone') : null;
  if (why !== null || failed !== null)
    return (
      <Sheet title={title} onClose={onClose} actions={<button type="button" className="btn" onClick={onClose}>{t('common.close')}</button>}>
        <p className="msg c-warn" role="alert" data-tb-why={body?.refusal ?? 'gone'}>
          {why ?? (failed!.kind === 'network' ? t('tb.offline') : failed!.kind === 'api' && failed!.code === 'PERMISSION_DENIED' ? t('tb.why.role') : t('errors.UNKNOWN'))}
        </p>
      </Sheet>
    );

  const disabled = busy || !up || ticked.length === 0 || body === null;
  const ok = body?.ok ?? 'none';
  return (
    <Sheet
      title={title}
      onClose={onClose}
      actions={
        <>
          {notNow}
          {ok === 'pin' && (
            <button type="button" className="btn" disabled={disabled} onClick={() => (setPinError(null), setPin(''))}>
              {t('tb.type_pin')}
            </button>
          )}
          <button type="button" className={busy ? 'btn btn--primary busy' : 'btn btn--primary'} data-tb-send="" disabled={disabled} onClick={() => void send()}>
            {!up ? t('tb.offline') : ok === 'none' ? t('tb.take_back') : t('tb.ask')}
          </button>
        </>
      }
    >
      <div className="pick" aria-busy={body === null}>
        {rows.map((r) => (
          <button key={keyOf(r)} type="button" className="ckr" role="checkbox" aria-checked={isOn(r)} data-line={keyOf(r)} onClick={() => toggle(r)}>
            <span className="chk">{isOn(r) && <Ico name="check" />}</span>
            <span>
              <b>{itemText(r.item_name, r)}</b>
              {r !== tapped && <small>{t('tb.together')}</small>}
            </span>
          </button>
        ))}
      </div>
      {whereTexts(ticked, shell.clock.nowMs(), shell.clock.utcOffsetMs).map((text) => (
        <p key={text} className="tkb__say" data-tb-where="">
          {text}
        </p>
      ))}
      {ok !== 'none' && (
        <p className="tkb__say tkb__say--ok" data-tb-ok={ok}>
          {t(ok === 'pin' ? 'tb.needs_pin' : 'tb.needs_ok')}
        </p>
      )}
    </Sheet>
  );
}
