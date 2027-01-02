import type { PricedOrderType, TypePricesData } from '@pos/events';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { useMedia, usePhone } from '../../../app/phone';
import { Banner } from '../../../components/Banner';
import { BusyButton } from '../../../components/BusyButton';
import { Dialog } from '../../../components/Dialog';
import { SavedChip, useFlash } from '../../../components/FlashChip';
import { Icon, type IconName } from '../../../components/Icon';
import { Skeleton } from '../../../components/Skeleton';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { useBranchName } from '../branch';
import { useCloudDown } from '../cloud';
import { errorText, isKeyMismatch, useIdempotencyKey } from '../form';
import { useDirtyForm, useLeave } from '../guard';
import { shownRupees } from '../money';
import { BranchSelect, Page } from '../Shell';
import { Changes, farText, Money, OnePrice, perType, typeName } from './parts';
import { badPercents, cellOf, changesOf, copyOnto, draftOf, farOff, fixedKey, nameOf, nothingToRaise, onlyHere, parsePercent, percentKey, percentText, pricerOf, replacedBy, sameSet, sectionsOf, setOf, surchargeOf, TYPES, type Draft, type Row } from './prices';

// 20 §5 (pictures 01 to 03b): Menu → Prices by order type (#/type-prices), one branch at a time. Nothing is live before
// "Check and save" and the save in its summary.

/** P-2: what "Copy to another branch" carries to that branch's page: taken by that page when it opens, gone with it. */
let carried: { to: string; from: string; draft: Draft } | null = null;

const ONE_TYPE = '(max-width: 1023px)';
const ICON: Record<PricedOrderType, IconName> = { dine_in: 'table', takeaway: 'bag', delivery: 'bike', parking: 'car' };

interface Stored {
  data: TypePricesData;
  draft: Draft;
}

export function TypePricesView({ api, branchId, branchIds, onBranch }: { api: CloudAdmin; branchId: string; branchIds: readonly string[]; onBranch: (id: string) => void }) {
  const [copy] = useState(() => (carried !== null && carried.to === branchId ? carried : null));
  useEffect(() => {
    carried = null;
  }, []);
  const [stored, setStored] = useState<Stored | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copiedFrom, setCopiedFrom] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cell, setCell] = useState<{ row: Row; type: PricedOrderType } | null>(null);
  const [step, setStep] = useState<'check' | 'copy' | null>(null);
  /** someone else saved first (409 CONFIG_STALE): what the branch has now */
  const [theirs, setTheirs] = useState<Stored | null>(null);
  const [tab, setTab] = useState<PricedOrderType>('delivery');
  const saved = useFlash();
  const command = useIdempotencyKey();
  const phone = usePhone();
  /** four types side by side need a wide page: a phone and an upright tablet show one at a time */
  const oneType = useMedia(ONE_TYPE);
  const leave = useLeave();
  const branchName = useBranchName();
  const down = useCloudDown(api);

  const [tries, setTries] = useState(0);
  const again = () => {
    setLoadError(null);
    setTries((n) => n + 1);
  };
  const [wasDown, setWasDown] = useState(down);
  if (wasDown !== down) {
    setWasDown(down);
    if (!down && loadError !== null) again();
    if (!down) setError(null); // "cannot be reached" is over
  }
  useEffect(() => {
    let live = true;
    void api.getTypePrices(branchId).then((r) => {
      if (!live) return;
      if (!r.ok) return setLoadError(errorText(r.error) ?? t('errors.UNKNOWN'));
      const here = draftOf(r.data);
      setStored({ data: r.data, draft: here });
      setDraft(copy === null ? here : copyOnto(r.data, here, copy.draft));
      setCopiedFrom(copy === null ? null : copy.from);
    });
    return () => {
      live = false;
    };
  }, [api, branchId, tries, copy]);

  const sections = useMemo(() => (stored === null ? [] : sectionsOf(stored.data)), [stored]);
  const pricer = useMemo(() => (stored === null || draft === null ? null : pricerOf(stored.data, draft)), [stored, draft]);
  const changes = useMemo(() => (stored === null || draft === null ? [] : changesOf(stored.data, stored.draft, draft)), [stored, draft]);
  const replaced = useMemo(() => (stored === null || draft === null || copiedFrom === null ? new Map<string, number>() : replacedBy(stored.data, stored.draft, draft)), [stored, draft, copiedFrom]);
  const bad = draft === null ? [] : badPercents(draft);
  const changed = stored !== null && draft !== null && (!sameSet(stored.draft, draft) || bad.length > 0);
  useDirtyForm(changed ? { name: t('tp.title'), fields: [t('tp.dirty')] } : null);

  const others = branchIds.filter((id) => id !== branchId);
  /** the first wrong percentage of the page: a phone may have it under another type */
  const toWrong = () => {
    if (!bad.some((key) => key.startsWith(`${tab}|`))) flushSync(() => setTab(bad[0]!.split('|')[0] as PricedOrderType));
    const field = document.querySelector<HTMLInputElement>('.tp-pct[aria-invalid]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: 'center' });
  };
  const check = (wide: boolean) => (
    <BusyButton primary busy={busy} disabled={!changed || down} onClick={() => (bad.length > 0 ? toWrong() : setStep('check'))} {...(wide ? { size: 'lg block' as const } : {})}>
      {t('tp.check')}
    </BusyButton>
  );
  const shell = (body: ReactNode) => (
    <Page api={api} title={t('tp.title')} after={phone ? undefined : <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} />} end={phone || stored === null ? undefined : <><SavedChip shown={saved.shown} />{check(false)}</>}>
      {phone && (
        <div className="pos-branchpick">
          <BranchSelect branchIds={branchIds} value={branchId} onChange={onBranch} />
        </div>
      )}
      {body}
    </Page>
  );
  if (loadError !== null) return shell(<><Banner tone="danger" text={loadError} /><button type="button" className="pos-btn" onClick={again}>{t('tables.retry')}</button></>);
  if (stored === null || draft === null || pricer === null) return shell(<Skeleton lines={8} />);

  const setPercent = (type: PricedOrderType, category: string | null, text: string) => {
    const key = percentKey(type, category);
    const { [key]: _gone, ...rest } = draft.percents;
    void _gone;
    setDraft({ ...draft, percents: text === '' ? rest : { ...rest, [key]: text } });
  };
  const setFixed = (type: PricedOrderType, row: Row, price: number | null) => {
    const key = fixedKey(type, row.thing.kind, row.thing.ref_id);
    const { [key]: _gone, ...rest } = draft.fixed;
    void _gone;
    setDraft({ ...draft, fixed: price === null ? rest : { ...rest, [key]: price } });
  };

  const send = async (over: Stored) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await api.putTypePrices({ branch_id: branchId, version: over.data.version, ...setOf(draft) }, command.key);
    if (r.ok) {
      const data = { ...over.data, version: r.data.version };
      setStored({ data, draft });
      setCopiedFrom(null);
      setStep(null);
      saved.flash();
      command.renew();
    } else if (r.error.kind === 'api' && r.error.code === 'CONFIG_STALE') {
      command.renew();
      const now = await api.getTypePrices(branchId);
      setStep(null);
      if (now.ok) setTheirs({ data: now.data, draft: draftOf(now.data) });
      else setError(errorText(now.error));
    } else if (r.error.kind === 'api' && r.error.code === 'CONFIG_REFERENCE_INVALID') {
      // a dish or a category left the branch while the page was open: the menu of now, and the rest of what was typed
      command.renew();
      const now = await api.getTypePrices(branchId);
      setStep(null);
      if (!now.ok) setError(errorText(now.error));
      else if (now.data.version !== over.data.version) setTheirs({ data: now.data, draft: draftOf(now.data) });
      else {
        setStored({ data: now.data, draft: draftOf(now.data) });
        setDraft(onlyHere(now.data, draft));
        setError(t('tp.menu_changed'));
      }
    } else {
      if (isKeyMismatch(r.error)) command.renew();
      setStep(null);
      setError(errorText(r.error) ?? t('errors.UNKNOWN'));
    }
    setBusy(false);
  };

  // ------------------------------------------------------------------------------------------------------- the table
  const shown = oneType ? [tab] : TYPES;
  const percentField = (type: PricedOrderType, category: { category_id: string; name: string } | null) => {
    const key = percentKey(type, category?.category_id ?? null);
    const text = draft.percents[key] ?? '';
    const above = category === null ? 0 : (parsePercent(draft.percents[percentKey(type, null)] ?? '') ?? 0);
    const wrong = bad.includes(key);
    return (
      <input
        className={`pos-input tp-pct${category === null ? '' : ' tp-pct--cat'}${text === '' ? ' is-above' : ''}`}
        name={`percent|${key}`}
        dir="ltr"
        autoComplete="off"
        maxLength={8}
        aria-label={category === null ? fill(t('tp.percent_of'), { type: typeName(type) }) : fill(t('tp.percent_of_category'), { type: typeName(type), category: category.name })}
        aria-invalid={wrong || undefined}
        placeholder={percentText(above)}
        value={text}
        disabled={busy}
        onChange={(e) => setPercent(type, category?.category_id ?? null, e.target.value)}
        onBlur={() => {
          const bp = parsePercent(text);
          if (bp === null) return;
          // a whole type's 0 is none; a category's 0 is an answer (P-3)
          setPercent(type, category?.category_id ?? null, bp === undefined || (category === null && bp === 0) ? '' : percentText(bp));
        }}
      />
    );
  };
  const wasHere = (minor: number) => fill(t('tp.was'), { p: `Rs ${shownRupees(minor)}` });
  const priceCell = (row: Row, type: PricedOrderType) => {
    const c = cellOf(pricer, type, row);
    const far = farOff(row.thing.menu_minor, c.price_minor);
    const zero = nothingToRaise(row, c);
    const was = replaced.get(`${type}|${row.key}`);
    return (
      <td key={type} className="tp-num">
        <button type="button" className={`tp-cell${c.price_minor === row.thing.menu_minor && c.by !== 'fixed' ? '' : ' is-own'}${far !== null || zero ? ' is-far' : ''}`} data-cell={`${type}|${row.key}`} disabled={busy} aria-label={`${nameOf(row.thing)} · ${typeName(type)} · Rs ${shownRupees(c.price_minor)}${c.by === 'fixed' ? ` · ${t('tp.fixed')}` : ''}`} onClick={() => setCell({ row, type })}>
          <span className="tp-cell__p">
            {c.by === 'fixed' && <Icon name="lock" />}
            <span dir="ltr">{shownRupees(c.price_minor)}</span>
          </span>
          {far !== null && <small>{farText(far)}</small>}
          {zero && <small>{t('tp.menu_zero')}</small>}
          {was !== undefined && <small className="tp-was">{wasHere(was)}</small>}
        </button>
      </td>
    );
  };
  const per = (row: Row) => (row.thing.per === 'piece' ? '' : ` · ${t(row.thing.per === 'g' ? 'tp.per_kg' : 'tp.per_litre')}`);

  return shell(
    <>
      {error !== null && <Banner tone="danger" text={error} />}
      {!stored.data.hub_ready && <Banner tone="warn" text={t('tp.hub_not_ready')} />}
      {copiedFrom !== null && (
        <>
          <p className="tp-copied">{fill(t('tp.copied_from'), { branch: copiedFrom })}</p>
          <Banner tone="warn" icon="alert" text={replaced.size === 0 ? t('tp.copy_none') : replaced.size === 1 ? t('tp.copy_one') : fill(t('tp.copy_many'), { n: String(replaced.size) })} />
          {replaced.size > 0 && <p className="pos-note" data-replaced="">{perType((type) => [...replaced.keys()].filter((key) => key.startsWith(`${type}|`)).length)}</p>}
        </>
      )}
      <p className="pos-note">{t('tp.rounding')}</p>
      {oneType ? (
        <>
          <div className="tp-tabs" role="group" aria-label={t('tp.title')}>
            {TYPES.map((type) => (
              <button key={type} type="button" className="pos-btn" aria-pressed={type === tab} onClick={() => setTab(type)}>
                <Icon name={ICON[type]} />
                {typeName(type)}
              </button>
            ))}
          </div>
          <label className="pos-card tp-all">
            <b>{t(`tp.all.${tab}`)}</b>
            {percentField(tab, null)}
          </label>
        </>
      ) : (
        <div className="tp-types">
          {TYPES.map((type) => (
            <label key={type} className="pos-card tp-type">
              <b><Icon name={ICON[type]} />{typeName(type)}</b>
              {percentField(type, null)}
            </label>
          ))}
        </div>
      )}
      {shown.some((type) => bad.includes(percentKey(type, null))) && <p className="tp-error" role="alert">{t('tp.bad_percent')}</p>}
      <div className="pos-card tp-wrap">
        <table className="tp-table">
          <thead>
            <tr>
              <th scope="col">{t('tp.item')}</th>
              <th scope="col" className="tp-num">{t('tp.menu')}</th>
              {shown.map((type) => <th key={type} scope="col" className="tp-num">{typeName(type)}</th>)}
            </tr>
          </thead>
          <tbody>
            {sections.map((s) => (
              <Fragment key={s.category?.category_id ?? 'extras'}>
                <tr className="tp-cat" data-category={s.category?.category_id ?? 'extras'}>
                  <th scope="rowgroup"><bdi>{s.category?.name ?? t('tp.extras')}</bdi></th>
                  <td />
                  {shown.map((type) => <td key={type} className="tp-num">{s.category !== null && percentField(type, s.category)}</td>)}
                </tr>
                {s.category !== null && shown.some((type) => bad.includes(percentKey(type, s.category!.category_id))) && (
                  <tr className="tp-bad">
                    <td colSpan={2 + shown.length}><p className="tp-error" role="alert">{t('tp.bad_percent')}</p></td>
                  </tr>
                )}
                {s.rows.map((row) => (
                  <Fragment key={row.key}>
                    <tr data-row={row.key}>
                      <th scope="row"><bdi>{nameOf(row.thing)}</bdi>{per(row)}</th>
                      <td className="tp-num tp-menu"><Money minor={row.thing.menu_minor} bare /></td>
                      {shown.map((type) => priceCell(row, type))}
                    </tr>
                    {row.surcharges.map((x) => (
                      <tr key={x.key} className="tp-sur" data-row={`${row.key}|${x.key}`}>
                        <th scope="row">+ <bdi>{x.name}</bdi></th>
                        <td className="tp-num tp-menu"><Money minor={x.menu_minor} bare /></td>
                        {shown.map((type) => {
                          const now = surchargeOf(pricer, type, row, x);
                          const was = replaced.get(`${type}|${row.key}|${x.key}`);
                          const far = farOff(x.menu_minor, now);
                          return (
                            <td key={type} className={`tp-num tp-flat${now === x.menu_minor ? '' : ' is-own'}${far === null ? '' : ' is-far'}`}>
                              <Money minor={now} bare />
                              {far !== null && <small>{farText(far)}</small>}
                              {was !== undefined && <small className="tp-was">{wasHere(was)}</small>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {stored.data.things.length === 0 && <p className="pos-note tp-empty">{t('tp.nothing_sold')}</p>}
      </div>
      <p className="pos-note">{t('tp.legend')}</p>
      {stored.data.sleeping.length > 0 && <p className="pos-note" data-sleeping="">{t('tp.sleeping')}</p>}
      <div className="tp-foot">
        {copiedFrom !== null && (
          <button type="button" className="pos-btn pos-btn--lg" disabled={busy} onClick={() => (setDraft(stored.draft), setCopiedFrom(null))}>
            {t('tp.copy_no')}
          </button>
        )}
        {phone && <SavedChip shown={saved.shown} />}
        {(phone || copiedFrom !== null) && check(phone)}
        {!changed && others.length > 0 && !sameSet(draft, { percents: {}, fixed: {} }) && (
          <button type="button" className="pos-btn" disabled={down} onClick={() => setStep('copy')}>
            {t('tp.copy')}
          </button>
        )}
      </div>

      {cell !== null && <OnePrice key={`${cell.type}|${cell.row.key}`} row={cell.row} type={cell.type} data={stored.data} draft={draft} onClose={() => setCell(null)} onUse={(price) => (setFixed(cell.type, cell.row, price), setCell(null))} />}
      {step === 'check' && (
        <Dialog
          x
          title={changes.length === 0 ? t('tp.change_none') : changes.length === 1 ? t('tp.change_one') : fill(t('tp.change_many'), { n: String(changes.length) })}
          onClose={() => (busy ? undefined : setStep(null))}
          footer={<BusyButton primary size="lg block" busy={busy} disabled={down} onClick={() => void send(stored)}>{fill(t('tp.save_for'), { branch: branchName(branchId) })}</BusyButton>}
        >
          <Changes changes={changes} />
          <Banner tone="info" icon="clock" text={t('tp.sent_keep')} />
        </Dialog>
      )}
      {step === 'copy' && (
        <Dialog x title={t('tp.copy')} onClose={() => setStep(null)}>
          <p className="pos-dialog__body">{t('tp.copy_body')}</p>
          <div className="tp-branches">
            {others.map((id) => (
              <button
                key={id}
                type="button"
                className="pos-btn pos-btn--lg"
                data-copy-to={id}
                onClick={() =>
                  leave(() => {
                    carried = { to: id, from: branchName(branchId), draft: stored.draft };
                    onBranch(id);
                  })
                }
              >
                <bdi>{branchName(id)}</bdi>
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {theirs !== null && (
        <Dialog
          title={t('tp.stale')}
          onClose={() => undefined}
          footer={
            <>
              <button type="button" className="pos-btn" onClick={() => (setStored(theirs), setDraft(theirs.draft), setCopiedFrom(null), setTheirs(null))}>
                {t('tp.stale_theirs')}
              </button>
              <button type="button" className="pos-btn pos-btn--primary" onClick={() => (setStored(theirs), setDraft(onlyHere(theirs.data, draft)), setTheirs(null), setStep('check'))}>
                {t('tp.stale_mine')}
              </button>
            </>
          }
        >
          <p className="pos-dialog__body">{t(changesOf(theirs.data, theirs.draft, draft).length === 0 ? 'tp.stale_same' : 'tp.stale_body')}</p>
          <Changes changes={changesOf(theirs.data, theirs.draft, draft)} both />
        </Dialog>
      )}
    </>,
  );
}

