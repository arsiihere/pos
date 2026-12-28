import type { BranchRateWire, DeliveryPriceWire } from '@pos/events';
import { useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { newUlid } from '../../../app/ulid';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Dialog } from '../../../components/Dialog';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { useCloudDown } from '../cloud';
import { errorText, isKeyMismatch } from '../form';
import { Figures } from './Figures';
import { iso, perText, untilText, type updatePrice } from './prices';

// 08 v1.4.9 §8.8 E6-17 with E6-7, E6-8: the price of one item from its newest delivery. "This branch" is a 30-day rate;
// "Every branch" is the price every branch hears that has no rate of its own: the branch looked at gets the new rate
// too, another one only when it is ticked. One request each with its own key, the every-branch price first; what was
// saved stays saved, and "Try again" sends only what is left. QA P6-06: a request whose answer was lost may be saved, so it
// is never called "Not saved", and the choice is held until its answer is known.
const VALID_FOR_HOURS = 720;
const EVERY = 'every';

export function UpdatePrice({
  api,
  item,
  price,
  branchId,
  rates,
  onClose,
  onSaved,
}: {
  api: CloudAdmin;
  item: DeliveryPriceWire;
  price: NonNullable<ReturnType<typeof updatePrice>>;
  branchId: string;
  rates: readonly BranchRateWire[];
  /** `changed`: something was sent before it was closed; `unsure`: an answer was lost, that price may be saved */
  onClose: (changed: boolean, unsure: boolean) => void;
  onSaved: (text: string) => void;
}) {
  const name = useBranchName();
  const down = useCloudDown(api);
  const [every, setEvery] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<{ ids: string[]; text: string } | null>(null);
  const [unsure, setUnsure] = useState<ReadonlySet<string>>(new Set()); // sent, no answer yet
  const [busy, setBusy] = useState(false);
  const [keys] = useState(() => new Map<string, string>());
  // not while it saves: a branch that fails would go unnamed (E6-8)
  const close = () => {
    if (!busy) onClose(saved.size > 0 || failed !== null, unsure.size > 0);
  };
  const until = untilText(Date.now() + VALID_FOR_HOURS * 3_600_000);
  const ownHere = rates.some((r) => r.branch_id === branchId);
  const others = rates.filter((r) => r.branch_id !== branchId);
  const label = (id: string) => (id === EVERY ? t('dp.every_branch') : iso(name(id)));

  async function save() {
    const targets = every ? [EVERY, ...(ownHere ? [branchId] : []), ...others.filter((r) => ticked.has(r.branch_id)).map((r) => r.branch_id)] : [branchId];
    const done = new Set(saved);
    const open = new Set(unsure);
    const left: string[] = [];
    let text = '';
    setBusy(true);
    setFailed(null);
    for (const id of targets) {
      if (done.has(id)) continue;
      const key = keys.get(id) ?? newUlid();
      keys.set(id, key);
      const amount = { unit_name: price.unit_name, price_minor: price.price_minor };
      const result = await api.createItemPrice(
        item.stock_item_id,
        id === EVERY ? { kind: 'manual', ...amount } : { kind: 'market_rate', branch_id: id, valid_for_hours: VALID_FOR_HOURS, ...amount },
        key,
      );
      if (result.ok) {
        done.add(id);
        open.delete(id);
        continue;
      }
      if (result.error.kind === 'network') open.add(id);
      else if (result.error.kind === 'api' && result.error.status < 500) open.delete(id); // a refusal is an answer
      if (isKeyMismatch(result.error)) keys.delete(id);
      left.push(id);
      text = errorText(result.error) ?? '';
      if (id === EVERY) {
        left.push(...targets.slice(1)); // the every-branch price goes first; nothing after it without it
        break;
      }
    }
    setBusy(false);
    setSaved(done);
    setUnsure(open);
    if (left.length > 0) {
      setFailed({ ids: left, text });
      return;
    }
    const v = { name: iso(item.name), price: perText(price.shown), branch: iso(name(branchId)), until };
    const kept = others.filter((r) => !ticked.has(r.branch_id)).map((r) => iso(r.branch_name));
    onSaved(!every ? fill(t('dp.saved_branch'), v) : kept.length === 0 ? fill(t('dp.saved_every'), v) : fill(t('dp.saved_every_but'), { ...v, names: kept.join(t('dp.and')) }));
  }

  const locked = busy || saved.size > 0 || unsure.size > 0;
  const names = (ids: readonly string[]) => ids.map(label).join(t('dp.and'));
  const noAnswer = failed === null ? [] : failed.ids.filter((id) => unsure.has(id));
  const notSaved = failed === null ? [] : failed.ids.filter((id) => !unsure.has(id));
  return (
    <Dialog
      title={fill(t('dp.update_title'), { name: iso(item.name) })}
      onClose={close}
      footer={
        <>
          <button type="button" className="pos-btn" disabled={busy} onClick={close}>
            {t(saved.size > 0 || unsure.size > 0 ? 'common.close' : 'dp.cancel')}
          </button>
          <BusyButton primary busy={busy} disabled={down} onClick={() => void save()}>
            {t(failed === null ? 'dp.save' : 'dp.try_again')}
          </BusyButton>
        </>
      }
    >
      <div className="pos-stack" data-update-price={item.stock_item_id}>
        {failed !== null && noAnswer.length > 0 && (
          <div data-no-answer>
            <Banner tone="warn" text={fill(t('dp.no_answer'), { names: names(noAnswer) })} detail={failed.text} />
          </div>
        )}
        {failed !== null && notSaved.length > 0 && (
          <div data-not-saved>
            <Banner
              tone="danger"
              text={fill(t(saved.size > 0 && noAnswer.length === 0 ? 'dp.not_saved_rest' : 'dp.not_saved'), { names: names(notSaved) })}
              {...(noAnswer.length === 0 ? { detail: failed.text } : {})}
            />
          </div>
        )}
        <p className="dp-lead">
          <Figures unit="first" text={fill(t(item.set_price === null ? 'dp.lead_first' : 'dp.lead'), { price: perText(price.shown), now: item.set_price === null ? '' : perText(item.set_price.display_per) })} />
        </p>
        <div className="dp-pick" role="radiogroup" aria-label={t('dp.for_whom')}>
          <label className={every ? undefined : 'is-on'}>
            <input type="radio" name="dp-scope" value="branch" checked={!every} disabled={locked} onChange={() => setEvery(false)} />
            <span>
              <b>{t('dp.this_branch')}</b>
              <small>
                <Figures text={fill(t(item.set_price === null ? 'dp.this_branch_help_first' : 'dp.this_branch_help'), { branch: iso(name(branchId)), until })} />
              </small>
            </span>
          </label>
          <label className={every ? 'is-on' : undefined}>
            <input type="radio" name="dp-scope" value="every" checked={every} disabled={locked} onChange={() => setEvery(true)} />
            <span>
              <b>{t('dp.every_branch')}</b>
              <small>
                {t('dp.every_branch_help')}
                {every && ownHere && <Figures text={` ${fill(t('dp.here_too'), { branch: iso(name(branchId)), until })}`} />}
              </small>
            </span>
          </label>
        </div>
        {every &&
          others.map((r) => (
            <label key={r.branch_id} className="dp-own" data-own-rate={r.branch_id}>
              <input
                type="checkbox"
                checked={ticked.has(r.branch_id)}
                disabled={locked}
                onChange={(e) => setTicked((prev) => new Set(e.target.checked ? [...prev, r.branch_id] : [...prev].filter((id) => id !== r.branch_id)))}
              />
              <span>
                <Figures text={fill(t('dp.own_rate'), { branch: iso(r.branch_name), price: perText(r.display_per), until: untilText(r.valid_until_at) })} /> <b>{t('dp.change_too')}</b>
              </span>
            </label>
          ))}
      </div>
    </Dialog>
  );
}
