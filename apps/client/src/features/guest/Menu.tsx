import { useEffect, useMemo, useRef, useState } from 'react';
import { guestApi, type CartOp, type Menu, type View, type Why } from './api';
import { Film, mayPlay, Moving, videoOf } from './Film';
import { money, Sheet, sign } from './Order';
import { store } from './store';
import type { Key, Lang, T } from './text';

// 02q §3.14 P-1, §3.15 PR-1, PR-5, PR-7, §8.1, B-13: the menu of design A. A dish with a photo is a band across the page, one
// without is a small card, two in a row. Every + says its price; what needs a choice opens the dish.

const WEIGHTS = [500, 1000, 2000];
const COLOURS = 8;
type Item = Menu['items'][number];
type Deal = Menu['deals'][number];
type Group = Menu['option_groups'][number];

/** A dish of a size is usually named with it ("Karahi Full"); where it is not, the size is added */
const fullName = (i: Item): string => (i.size === null || i.name.toLowerCase().includes(i.size.toLowerCase()) ? i.name : `${i.name} ${i.size}`);

/** One card: a dish, the sizes of one dish, or a deal. */
export interface Card {
  id: string;
  name: string;
  description: string | null;
  photo: string | null;
  colour: number;
  order: number;
  sizes: Item[];
  deal: Deal | null;
}

/** §3.14: the colours go by the category and then on, so that two dishes beside each other differ. */
export function cardsOf(menu: Menu): Array<{ category_id: string; name: string; cards: Card[] }> {
  const groups = new Map(menu.groups.map((g) => [g.group_id, g]));
  const groupOf = new Map(menu.groups.flatMap((g) => (g.item_ids.length > 1 ? g.item_ids.map((id) => [id, g.group_id] as const) : [])));
  return menu.categories.map((c, at) => {
    const cards = new Map<string, Omit<Card, 'colour'>>();
    for (const i of menu.items.filter((x) => x.category_id === c.category_id)) {
      const group = groups.get(groupOf.get(i.item_id) ?? '');
      const id = group?.group_id ?? i.item_id;
      const card = cards.get(id);
      if (card !== undefined) {
        card.sizes.push(i);
        card.photo ??= i.photo;
        continue;
      }
      cards.set(id, { id, name: group?.name ?? fullName(i), description: group?.description ?? i.description, photo: i.photo, order: i.order, sizes: [i], deal: null });
    }
    for (const d of menu.deals.filter((x) => x.category_id === c.category_id)) cards.set(d.deal_id, { id: d.deal_id, name: d.name, description: d.description, photo: d.photo, order: d.order, sizes: [], deal: d });
    return { ...c, cards: [...cards.values()].sort((a, b) => a.order - b.order).map((x, n) => ({ ...x, colour: (at + n) % COLOURS })) };
  });
}
export const colourOf = (menu: Menu): Map<string, Card> => new Map(cardsOf(menu).flatMap((c) => c.cards.flatMap((x) => [x.id, ...x.sizes.map((s) => s.item_id)].map((id) => [id, x] as const))));

/** what a tap on + puts in the cart; null = something must be chosen first */
export function asIs(menu: Menu, item: Item): CartOp & { kind: 'add' } | null {
  const own = item.option_groups.flatMap((id) => menu.option_groups.find((g) => g.group_id === id) ?? []);
  if (mustChoose(own)) return null;
  return { kind: 'add', item_id: item.item_id, options: own.flatMap((g) => given(g).map((o) => ({ option_id: o.option_id, quantity: 1 }))), deal_choices: [], chips: [], note: '' };
}
/** PR-7: a paid extra is never chosen for the guest */
const given = (g: Group) => g.options.filter((o) => o.is_default && o.price_minor === 0);
/** PR-7: the paid part of what is chosen and, where the guest still must choose, of the cheapest he can */
const atLeast = (groups: readonly Group[], picked: (g: Group) => ReadonlySet<string>) =>
  groups.reduce((n, g) => {
    const on = picked(g);
    const rest = g.options.filter((o) => !on.has(o.option_id)).map((o) => o.price_minor).sort((a, b) => a - b);
    return n + g.options.reduce((m, o) => m + (on.has(o.option_id) ? o.price_minor : 0), 0) + rest.slice(0, Math.max(0, g.min - on.size)).reduce((m, x) => m + x, 0);
  }, 0);
const givenIds = (g: Group): ReadonlySet<string> => new Set(given(g).map((o) => o.option_id));
const mustChoose = (groups: readonly Group[]) => groups.some((g) => g.min > given(g).length);

/** P-3: "for 2 people", "for 2 – 6 people": of a dish with sizes from its smallest to its largest */
export function forPeople(t: T, items: readonly Item[]): string | null {
  const said = items.flatMap((i) => (i.serves === null ? [] : [i.serves]));
  if (said.length === 0) return null;
  const min = Math.min(...said.map((s) => s.min));
  const max = Math.max(...said.map((s) => s.max));
  return max === 1 ? t('for_one') : t('for_people', { n: min === max ? max : `\u2066${min}\u2009–\u2009${max}\u2069` });
}
/** PR-5: "550 each when 4 share, before tax and service", rounded up to a whole rupee; a weight has no share */
export function eachShare(t: T, menu: Menu, i: Item): string | null {
  if (i.serves === null || i.serves.max < 2 || i.weighed) return null;
  const { exponent, tax_extra, service_charge_bp } = menu.prices;
  const whole = 10 ** exponent;
  const without = tax_extra ? (service_charge_bp > 0 ? 'before_tax_service' : 'before_tax') : service_charge_bp > 0 ? 'before_service' : null;
  return [t('each_share', { price: money(Math.ceil(i.price_minor / i.serves.max / whole) * whole, exponent), n: i.serves.max }), without === null ? null : t(without)].filter((x) => x !== null).join(t('comma'));
}
/** as the bill counts it: the kilo's price times the weight, a paid extra once (QA P5-39): "3,200 per kg + 50" */
const kiloWords = (t: T, menu: Menu, kilo: number, extra: number): string => `${t('per_kg', { price: money(kilo, menu.prices.exponent) })}${extra > 0 ? ` + ${money(extra, menu.prices.exponent)}` : ''}`;
/** PR-1: a weighed dish in the cart; null = no longer on the menu */
export function perKilo(t: T, menu: Menu, item_id: string | null, options: readonly string[]): string | null {
  const i = menu.items.find((x) => x.item_id === item_id);
  if (i === undefined) return null;
  const has = menu.option_groups.filter((g) => i.option_groups.includes(g.group_id)).flatMap((g) => g.options);
  return kiloWords(t, menu, i.price_minor, options.reduce((n, name) => n + (has.find((o) => o.name === name)?.price_minor ?? 0), 0));
}

/** P-2: of a dish with sizes, the longest */
export function aboutMinutes(t: T, minutes: Readonly<Record<string, number>>, ids: readonly string[]): string | null {
  const all = ids.flatMap((id) => minutes[id] ?? []);
  if (all.length === 0) return null;
  const n = Math.max(...all);
  return n === 0 ? t('ready_now') : t('about_min', { n });
}

export const photoUrl = (sha: string): string => `/g/v1/media/${sha}`;

export function PriceNotice({ t, menu }: { t: T; menu: Menu }) {
  const { currency, tax_extra, service_charge_bp } = menu.prices;
  return <p className="gq__notice">{[t('prices_in', { currency: sign(currency) }), tax_extra ? t('prices_tax') : null, service_charge_bp > 0 ? t('prices_service', { n: service_charge_bp / 100 }) : null].filter((x) => x !== null).join(t('comma'))}</p>;
}

interface Offer {
  from: string;
  item: Item;
  quantity: number;
}
const MOST = 99;
/** G-2: neither chosen nor ordered by this table, and to be had now */
const wanting = (view: View, why: ReadonlyMap<string, Why>, id: string) =>
  !why.has(id) && !view.cart.lines.some((l) => l.item_id === id) && !view.rounds.some((r) => r.lines.some((l) => l.item_id === id && l.status !== 'removed'));
/** the first of the owner's companions that still makes sense */
function offerOf(menu: Menu, view: View, why: ReadonlyMap<string, Why>, refused: readonly string[], from: string, units: number): Offer | null {
  for (const w of menu.items.find((i) => i.item_id === from)?.with ?? []) {
    const item = menu.items.find((i) => i.item_id === w.item_id);
    if (item !== undefined && !refused.includes(item.item_id) && wanting(view, why, item.item_id)) return { from, item, quantity: Math.min(MOST, w.quantity * units) };
  }
  return null;
}

interface MenuProps {
  t: T;
  lang: Lang;
  token: string;
  menu: Menu;
  view: View;
  why: ReadonlyMap<string, Why>;
  /** P-2: minutes of each dish; none = the owner does not show them */
  minutes: Readonly<Record<string, number>>;
  special: readonly string[];
  mostOrdered: string | null;
  /** the page of a dish that is open at once: an offer elsewhere that needs a choice */
  start: string | null;
  can: boolean;
  /** only to look at: no + */
  look: boolean;
  problem: Key | null;
  /** false = the hub said no; `problem` says why */
  tap: (op: CartOp) => Promise<boolean>;
}

export function MenuList(p: MenuProps) {
  const { t, lang, token, menu, view, why, can, look, tap, minutes, special, mostOrdered, start } = p;
  const categories = useMemo(() => cardsOf(menu).filter((c) => c.cards.length > 0), [menu]);
  const groups = useMemo(() => new Map(menu.option_groups.map((g) => [g.group_id, g])), [menu]);
  const [open, setOpen] = useState<(Pick<Card, 'id' | 'name'> & { quick?: { item_id: string; quantity: number } }) | null>(() => (start === null ? null : (colourOf(menu).get(start) ?? null)));
  // G-2: one suggestion after an add; what a suggestion added brings no other
  const [offer, setOffer] = useState<Offer | null>(null);
  const [taking, setTaking] = useState<Offer | null>(null);
  const added = (from: string, units: number) => setOffer((o) => offerOf(menu, view, why, store.refused(token), from, units) ?? o);
  // QA J-3: a new menu has new objects; the dish as it is now
  const offered = offer === null ? undefined : menu.items.find((i) => i.item_id === offer.item.item_id);
  const stands = offer !== null && offered !== undefined && can && !look && wanting(view, why, offered.item_id) ? { ...offer, item: offered } : null;
  const pair = stands === null || open !== null ? null : `${stands.from} ${stands.item.item_id}`;
  const told = useRef<string | null>(null); // QA J-2: the same question that comes back is not a new one
  useEffect(() => {
    if (pair === null || pair === told.current) return;
    told.current = pair;
    guestApi.suggestionShown(token, ...(pair.split(' ') as [string, string]));
  }, [token, pair]);
  const [at, setAt] = useState(categories[0]?.category_id ?? '');
  const bar = useRef<HTMLElement>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  // the word of the part of the menu that is under the bar; a tapped word stays until the guest moves the page (QA P5-1: the
  // last part may be too short to reach the bar)
  const tapped = useRef(false);
  useEffect(() => {
    const look = () => {
      if (tapped.current || bar.current === null) return;
      const line = bar.current.getBoundingClientRect().bottom + 16;
      const under = categories.filter((c) => (sections.current.get(c.category_id)?.getBoundingClientRect().top ?? Infinity) <= line);
      const now = under.at(-1) ?? categories[0];
      if (now !== undefined) setAt(now.category_id);
    };
    const moves = () => void (tapped.current = false);
    const HANDS = ['touchmove', 'wheel', 'pointerdown', 'keydown'] as const;
    window.addEventListener('scroll', look, { passive: true });
    for (const h of HANDS) window.addEventListener(h, moves, { passive: true });
    return () => {
      window.removeEventListener('scroll', look);
      for (const h of HANDS) window.removeEventListener(h, moves);
    };
  }, [categories]);
  const goTo = (id: string) => {
    const el = sections.current.get(id);
    if (el === undefined) return;
    tapped.current = true;
    setAt(id);
    el.style.scrollMarginTop = `${bar.current?.offsetHeight ?? 0}px`; // Urdu makes the bar higher
    el.scrollIntoView({ behavior: 'smooth' });
  };
  useEffect(() => {
    const word = bar.current?.querySelector<HTMLElement>('[aria-current]');
    const box = bar.current;
    if (word == null || box === null || typeof box.scrollTo !== 'function') return;
    box.scrollTo({ left: word.offsetLeft - (box.clientWidth - word.clientWidth) / 2, behavior: 'smooth' });
  }, [at]);

  const byId = useMemo(() => new Map(menu.items.map((i) => [i.item_id, i])), [menu]);
  const groupsOf = (i: Item | undefined): Group[] => i?.option_groups.flatMap((g) => groups.get(g) ?? []) ?? [];
  /** what a dish costs at least, with what must be chosen */
  const least = (i: Item) => i.price_minor + atLeast(groupsOf(i), givenIds);
  const leastDeal = (d: Deal) => d.price_minor + d.parts.reduce((n, x) => n + Math.min(...x.choices.map((c) => (c.extra_price_minor + atLeast(groupsOf(byId.get(c.item_id)), givenIds)) * (byId.get(c.item_id)?.unit === 'piece' ? x.quantity : 1))), 0);
  const inCart = new Map<string, number>();
  for (const l of view.cart.lines) {
    const id = l.item_id ?? l.deal_id;
    if (id !== null) inCart.set(id, (inCart.get(id) ?? 0) + (l.quantity ?? 1));
  }
  const all = categories.flatMap((c) => c.cards);
  const dish = all.find((c) => c.id === open?.id);

  // G-3: a dish of the day stands first, and in its own place too
  const specials = special.flatMap((id) => all.filter((c) => c.sizes.some((s) => s.item_id === id))).filter((c, k, cs) => cs.indexOf(c) === k).map((c, k) => ({ ...c, colour: k }));

  // B-2: the owner's one-tap orders, with their price (PR-1); it only puts them in the cart
  const quick = menu.settings.shortcuts.flatMap((s) => {
    const item = s.kind === 'order' ? menu.items.find((i) => i.item_id === s.item_id) : undefined;
    const at = item === undefined ? undefined : all.find((c) => c.sizes.includes(item));
    return item === undefined || at === undefined ? [] : [{ s, item, at }];
  });
  // P-4: only the first dish of the day moves by itself
  const first = specials[0];
  const moving = first === undefined ? null : videoOf(menu, [first.id, ...first.sizes.map((s) => s.item_id)]);
  const card = (c: Card, wide: boolean, film: typeof moving = null) => {
    const sizes = c.sizes.filter((s) => !why.has(s.item_id));
    const off = c.deal !== null ? why.get(c.deal.deal_id) : sizes.length > 0 ? undefined : why.get(c.sizes[0]!.item_id);
    const from = (sizes.length > 0 ? sizes : c.sizes).reduce((min, s) => Math.min(min, least(s)), c.deal === null ? Infinity : leastDeal(c.deal));
    const price = money(from, menu.prices.exponent);
    const open_ended = c.sizes.length > 1 || from > (c.deal ?? c.sizes[0]!).price_minor;
    const only = c.sizes.length === 1 ? c.sizes[0]! : null;
    const simple = only === null || only.weighed ? null : asIs(menu, only);
    const n = [c.id, ...c.sizes.map((s) => s.item_id)].reduce((sum, id, k, ids) => (ids.indexOf(id) === k ? sum + (inCart.get(id) ?? 0) : sum), 0);
    return (
      <li key={c.id} className={`gq__card gq-c${c.colour}${c.photo !== null || film !== null ? ' gq__card--photo' : wide ? ' gq__card--wide' : ''}${off === undefined ? '' : ' gq__card--off'}`}>
        {film !== null ? <Moving video={film} photo={c.photo} /> : c.photo !== null && <img src={photoUrl(c.photo)} alt="" loading="lazy" decoding="async" />}
        <button type="button" className="gq__open" onClick={() => setOpen(c)}>
          <h3><bdi>{c.name}</bdi></h3>
          {c.id === mostOrdered && <b className="gq__tag">{t('most_ordered')}</b>}
          {c.photo !== null && c.description !== null && <span className="gq__about" dir="auto">{c.description}</span>}
          {[forPeople(t, c.sizes), off === undefined ? aboutMinutes(t, minutes, c.deal === null ? sizes.map((s) => s.item_id) : [c.id]) : null].map((x, k) => x !== null && <span key={k} className="gq__serves">{x}</span>)}
        </button>
        <div className="gq__buy">
          {off === undefined && !look && (
            <button
              type="button"
              className="gq__plus"
              aria-label={t('add', { name: c.name })}
              disabled={!can}
              onClick={() => {
                if (simple === null) return setOpen(c);
                void tap(simple).then((ok) => ok && added(simple.item_id!, 1));
              }}
            >
              +
            </button>
          )}
          <span>
            {off !== undefined ? <b>{t(`why_${off}`)}</b> : only?.weighed === true ? kiloWords(t, menu, only.price_minor, least(only) - only.price_minor) : open_ended ? t('from', { price }) : price}
            {n > 0 && <b className="gq__have">{t('have', { n })}</b>}
          </span>
        </div>
      </li>
    );
  };

  return (
    <div className="gq__menu">
      <nav className="gq__cats" ref={bar} aria-label={t('menu')}>
        {categories.map((c) => (
          <button key={c.category_id} type="button" aria-current={c.category_id === at ? 'true' : undefined} onClick={() => goTo(c.category_id)}>
            <bdi>{c.name}</bdi>
          </button>
        ))}
      </nav>
      {!look && quick.length > 0 && (
        <section className="gq__calls gq__calls--top" aria-label={t('quick')}>
          <ul>
            {quick.map(({ s, item, at }) => {
              const op = asIs(menu, item);
              const no = why.get(item.item_id);
              return (
                <li key={s.shortcut_id}>
                  <button
                    type="button"
                    disabled={!can || no !== undefined}
                    onClick={() => {
                      if (item.weighed || op === null) return setOpen({ id: at.id, name: at.name, quick: { item_id: item.item_id, quantity: s.quantity ?? 1 } });
                      void tap({ ...op, quantity: s.quantity ?? 1 }).then((ok) => ok && added(item.item_id, s.quantity ?? 1));
                    }}
                  >
                    <bdi>{lang === 'ur' ? s.name_ur : s.name_en}</bdi> <span className="gq__soft">{no !== undefined ? t(`why_${no}`) : item.weighed ? t('per_kg', { price: money(item.price_minor, menu.prices.exponent) }) : <bdi dir="ltr">+{money(item.price_minor * (s.quantity ?? 1), menu.prices.exponent)}</bdi>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <PriceNotice t={t} menu={menu} />
      {specials.length > 0 && (
        <section className="gq__special">
          <h2>{t('special')}</h2>
          <ul className="gq__cards">{specials.map((c, k) => card(c, true, k === 0 && moving?.small === true && mayPlay() ? moving : null))}</ul>
        </section>
      )}
      {categories.map((c) => {
        // a small card that would stand alone in its row takes the row
        let row = 0;
        return (
          <section key={c.category_id} id={`c-${c.category_id}`} ref={(el) => void (el === null ? sections.current.delete(c.category_id) : sections.current.set(c.category_id, el))}>
            <h2><bdi>{c.name}</bdi></h2>
            <ul className="gq__cards">
              {c.cards.map((x, n) => {
                if (x.photo !== null) {
                  row = 0;
                  return card(x, false);
                }
                const alone = row === 0 && (c.cards[n + 1] === undefined || c.cards[n + 1]!.photo !== null);
                row = alone ? 0 : 1 - row;
                return card(x, alone);
              })}
            </ul>
          </section>
        );
      })}
      {stands !== null && open === null && (
        <aside className="gq__offer" aria-live="polite">
          <p><b>{t('with_it', { name: `${stands.quantity > 1 ? `${stands.quantity} × ` : ''}${stands.item.name}${stands.item.size === null ? '' : ` ${stands.item.size}`}` })}</b></p>
          <button
            type="button"
            className="gq__soft"
            onClick={() => {
              store.refuse(token, stands.item.item_id);
              setOffer(null);
            }}
          >
            {t('no_thanks')}
          </button>
          <button
            type="button"
            className="gq__take"
            onClick={() => {
              const op = asIs(menu, stands.item);
              setOffer(null);
              if (op === null) {
                setTaking(stands);
                return setOpen(all.find((c) => c.sizes.includes(stands.item)) ?? null);
              }
              void tap({ ...op, quantity: stands.quantity, suggested_from: stands.from });
            }}
          >
            {t('add_it')} <bdi dir="ltr">+{money(stands.item.price_minor * stands.quantity, menu.prices.exponent)}</bdi>
          </button>
        </aside>
      )}
      {dish !== undefined && (
        <Dish
          key={dish.id}
          {...p}
          card={dish}
          groups={groups}
          offer={taking}
          quick={open?.quick}
          onAdded={(id, units) => taking === null && added(id, units)}
          onClose={() => {
            setTaking(null);
            setOpen(null);
          }}
        />
      )}
      {dish === undefined && open !== null && (
        // QA P5-19: it left the menu while its page was open: the page does not vanish under the finger
        <Sheet label={open.name} onClose={() => setOpen(null)}>
          <h2><bdi>{open.name}</bdi></h2>
          <p>{t('why_gone')}</p>
          <button type="button" onClick={() => setOpen(null)}>{t('close')}</button>
        </Sheet>
      )}
    </div>
  );
}

/** §3.9 */
const NOTE_MAX = 80;

type Picks = ReadonlyMap<string, ReadonlySet<string>>;
const startOf = (groups: readonly Group[]): Picks => new Map(groups.map((g) => [g.group_id, new Set(given(g).map((o) => o.option_id))]));
const optionsOf = (groups: readonly Group[], picks: Picks) => groups.flatMap((g) => g.options.filter((o) => picks.get(g.group_id)?.has(o.option_id) === true));

/** The options of one dish: one of a group replaces the other, several are ticked up to the most the owner allows. */
function Options({ t, menu, groups, times = 1, picks, onPick }: { t: T; menu: Menu; groups: readonly Group[]; times?: number; picks: Picks; onPick: (p: Picks) => void }) {
  return groups.map((g) => {
    const on = picks.get(g.group_id) ?? new Set<string>();
    return (
      <div key={g.group_id} className="gq__pick" role="group" aria-label={g.name}>
        <p>
          <b><bdi>{g.name}</bdi></b> {on.size < g.min ? <span className="gq__need">{t('choose', { n: g.min - on.size })}</span> : g.max > 1 && <span className="gq__soft">{t('up_to', { n: g.max })}</span>}
        </p>
        <div className="gq__opts">
          {g.options.map((o) => (
            <button
              key={o.option_id}
              type="button"
              aria-pressed={on.has(o.option_id)}
              disabled={!on.has(o.option_id) && g.max > 1 && on.size >= g.max}
              onClick={() => {
                const next = new Set(g.max === 1 ? [] : on);
                if (on.has(o.option_id)) next.delete(o.option_id);
                else next.add(o.option_id);
                onPick(new Map(picks).set(g.group_id, next));
              }}
            >
              <bdi>{o.name}</bdi>
              {o.price_minor > 0 && <>{' '}<bdi dir="ltr">+{money(o.price_minor * times, menu.prices.exponent)}</bdi></>}
            </button>
          ))}
        </div>
      </div>
    );
  });
}

function Dish({ t, lang, menu, minutes, why, can, look, problem, tap, card, groups, offer, quick, onAdded, onClose }: MenuProps & { card: Card; groups: ReadonlyMap<string, Group>; offer: Offer | null; /** B-2: opened by a one-tap order: its dish, and how many go in */ quick?: { item_id: string; quantity: number } | undefined; onAdded: (item_id: string, units: number) => void; onClose: () => void }) {
  const free = card.sizes.filter((s) => !why.has(s.item_id));
  // PR-5: nothing is preselected where there is a choice of size
  const [size, setSize] = useState<string | null>(offer?.item.item_id ?? (quick !== undefined && free.some((s) => s.item_id === quick.item_id) ? quick.item_id : card.sizes.length === 1 ? card.sizes[0]!.item_id : null));
  const item = card.sizes.find((s) => s.item_id === size) ?? null;
  const groupsOf = (i: Item | null | undefined): Group[] => i?.option_groups.flatMap((g) => groups.get(g) ?? []) ?? [];
  const [picks, setPicks] = useState<Picks>(() => startOf(groupsOf(item)));
  const [grams, setGrams] = useState<number | null>(null); // D-33: the guest says how much
  const [chips, setChips] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // a deal: per part the dish, and that dish's own options
  const byId = useMemo(() => new Map(menu.items.map((i) => [i.item_id, i])), [menu]);
  const [parts, setParts] = useState<ReadonlyMap<string, { item_id: string; picks: Picks }>>(
    () => new Map(card.deal?.parts.flatMap((x) => (x.choices.length === 1 ? [[x.deal_part_id, { item_id: x.choices[0]!.item_id, picks: startOf(groupsOf(byId.get(x.choices[0]!.item_id))) }] as const] : [])) ?? []),
  );

  const enough = (gs: readonly Group[], p: Picks) => gs.every((g) => (p.get(g.group_id)?.size ?? 0) >= g.min);
  const deal = card.deal;
  const video = videoOf(menu, [card.id, ...(item === null ? card.sizes.map((s) => s.item_id) : [item.item_id])]);
  const off = deal !== null ? why.get(deal.deal_id) : free.length === 0 ? why.get(card.sizes[0]!.item_id) : undefined;
  const about = aboutMinutes(t, minutes, deal !== null ? [deal.deal_id] : item !== null ? [item.item_id] : free.map((s) => s.item_id));
  const ready = deal !== null ? deal.parts.every((x) => parts.has(x.deal_part_id) && enough(groupsOf(byId.get(parts.get(x.deal_part_id)!.item_id)), parts.get(x.deal_part_id)!.picks)) : item !== null && !why.has(item.item_id) && (!item.weighed || grams !== null) && enough(groupsOf(item), picks);
  const paid = (gs: readonly Group[], p: Picks) => atLeast(gs, (g) => p.get(g.group_id) ?? new Set());
  const price =
    deal !== null
      ? deal.price_minor + deal.parts.reduce((n, x) => {
          const c = parts.get(x.deal_part_id);
          // as the hub prices it: per piece, once for a weight
          const cost = (y: (typeof x.choices)[number], p: Picks) => (y.extra_price_minor + paid(groupsOf(byId.get(y.item_id)), p)) * (byId.get(y.item_id)?.unit === 'piece' ? x.quantity : 1);
          return n + Math.min(...x.choices.filter((y) => c === undefined || y.item_id === c.item_id).map((y) => cost(y, c?.picks ?? startOf(groupsOf(byId.get(y.item_id))))));
        }, 0)
      : item === null
        ? null
        : item.price_minor + paid(groupsOf(item), picks);
  /** PR-7: something that costs is still to be chosen */
  const more_to_pay = !ready && price !== null && price > (deal !== null ? deal.price_minor : item!.price_minor);
  const choice = (gs: readonly Group[], p: Picks) => optionsOf(gs, p).map((o) => ({ option_id: o.option_id, quantity: 1 }));

  const suggested = offer !== null && offer.item.item_id === item?.item_id ? offer : null;
  const times = deal !== null || item?.weighed === true ? 1 : offer === null ? (quick?.quantity ?? 1) : (suggested?.quantity ?? 1);

  const add = async () => {
    setBusy(true);
    setFailed(false);
    const more = { chips: [...chips], note: note.trim() };
    const ok = await tap(
      deal !== null
        ? { kind: 'add', deal_id: deal.deal_id, options: [], deal_choices: deal.parts.map((x) => ({ deal_part_id: x.deal_part_id, item_id: parts.get(x.deal_part_id)!.item_id, options: choice(groupsOf(byId.get(parts.get(x.deal_part_id)!.item_id)), parts.get(x.deal_part_id)!.picks) })), ...more }
        : { kind: 'add', item_id: item!.item_id, options: choice(groupsOf(item), picks), deal_choices: [], ...more, ...(item!.weighed ? { wanted_g: grams! } : times > 1 ? { quantity: times } : {}), ...(suggested !== null ? { suggested_from: suggested.from } : {}) },
    );
    setBusy(false);
    if (!ok) return setFailed(true);
    if (item !== null) onAdded(item.item_id, times);
    onClose();
  };

  return (
    <Sheet label={card.name} onClose={onClose} full>
      <div className={`gq__hero gq-c${card.colour}${card.photo === null && video === null ? ' gq__hero--plain' : ''}`}>
        {card.photo !== null && <img src={photoUrl(card.photo)} alt="" />}
        {video !== null && <Film key={video.sha256} t={t} video={video} photo={card.photo} />}
        <button type="button" className="gq__x" aria-label={t('close')} onClick={onClose}>×</button>
      </div>
      <div className="gq__dish">
        <h2><bdi>{card.name}</bdi></h2>
        {card.description !== null && <p className="gq__soft"><bdi>{card.description}</bdi></p>}
        {off !== undefined && <p className="gq__need">{t(`why_${off}`)}</p>}
        {off === undefined && about !== null && <p>{about}</p>}
        {card.sizes.length > 1 && (
          <div className="gq__pick" role="group" aria-label={t('size')}>
            <p><b>{t('size')}</b> {item === null && <span className="gq__need">{t('choose', { n: 1 })}</span>}</p>
            <div className="gq__opts gq__opts--two">
              {card.sizes.map((s) => (
                <button
                  key={s.item_id}
                  type="button"
                  aria-pressed={size === s.item_id}
                  disabled={why.has(s.item_id)}
                  onClick={() => {
                    setSize(s.item_id);
                    setPicks(startOf(groupsOf(s)));
                  }}
                >
                  <bdi>{s.size ?? s.name}</bdi>
                  {forPeople(t, [s]) !== null && <small>{forPeople(t, [s])}</small>}
                  <span>{why.has(s.item_id) ? t(`why_${why.get(s.item_id)!}`) : s.weighed ? t('per_kg', { price: money(s.price_minor, menu.prices.exponent) }) : money(s.price_minor, menu.prices.exponent)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {card.sizes.length === 1 && forPeople(t, card.sizes) !== null && <p>{forPeople(t, card.sizes)}</p>}
        {item !== null && eachShare(t, menu, item) !== null && <p className="gq__soft">{eachShare(t, menu, item)}</p>}
        {item?.weighed === true && (
          <div className="gq__pick" role="group" aria-label={t('about_how_much')}>
            <p><b>{t('about_how_much')}</b> {grams === null && <span className="gq__need">{t('choose', { n: 1 })}</span>}</p>
            <div className="gq__opts">
              {WEIGHTS.map((g) => <button key={g} type="button" aria-pressed={grams === g} onClick={() => setGrams(g)}><bdi dir="ltr">{g === 500 ? '½' : g / 1000} kg</bdi></button>)}
            </div>
          </div>
        )}
        {item !== null && <Options t={t} menu={menu} groups={groupsOf(item)} picks={picks} onPick={setPicks} />}
        {deal?.parts.map((x) => {
          const chosen = parts.get(x.deal_part_id);
          const dish = byId.get(chosen?.item_id ?? '');
          const nameOf = (id: string) => (byId.has(id) ? fullName(byId.get(id)!) : '');
          const times = (id: string) => (byId.get(id)?.unit === 'piece' ? x.quantity : 1); // PR-7: what it adds, for all pieces of the part
          return (
            <div key={x.deal_part_id} className="gq__part">
              {x.choices.length === 1 ? (
                <p><b><bdi>{x.quantity} × {nameOf(x.choices[0]!.item_id)}</bdi></b></p>
              ) : (
                <div className="gq__pick" role="group" aria-label={x.choices.map((c) => nameOf(c.item_id)).join(', ')}>
                  <p><b><bdi>{x.quantity} ×{chosen !== undefined && ` ${nameOf(chosen.item_id)}`}</bdi></b> {chosen === undefined && <span className="gq__need">{t('choose', { n: 1 })}</span>}</p>
                  <div className="gq__opts">
                    {x.choices.map((c) => (
                      <button key={c.item_id} type="button" aria-pressed={chosen?.item_id === c.item_id} disabled={why.has(c.item_id)} onClick={() => setParts(new Map(parts).set(x.deal_part_id, { item_id: c.item_id, picks: startOf(groupsOf(byId.get(c.item_id))) }))}>
                        <bdi>{nameOf(c.item_id)}</bdi>
                        {c.extra_price_minor > 0 && <>{' '}<bdi dir="ltr">+{money(c.extra_price_minor * times(c.item_id), menu.prices.exponent)}</bdi></>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {chosen !== undefined && <Options t={t} menu={menu} groups={groupsOf(dish)} times={times(chosen.item_id)} picks={chosen.picks} onPick={(next) => setParts(new Map(parts).set(x.deal_part_id, { ...chosen, picks: next }))} />}
            </div>
          );
        })}
        {!look && off === undefined && (
          <>
            {menu.settings.note_chips.length > 0 && (
              <div className="gq__opts" role="group" aria-label={t('note')}>
                {menu.settings.note_chips.map((c) => (
                  <button
                    key={c.chip_id}
                    type="button"
                    aria-pressed={chips.has(c.chip_id)}
                    onClick={() => {
                      const next = new Set(chips);
                      if (!next.delete(c.chip_id)) next.add(c.chip_id);
                      setChips(next);
                    }}
                  >
                    {lang === 'ur' ? c.ur : c.en}
                  </button>
                ))}
              </div>
            )}
            <label className="gq__field gq__field--note">
              <span className="gq__soft">{t('note')}</span>
              <textarea rows={2} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value.replace(/\n/g, ' '))} />
              {note.length > NOTE_MAX - 20 && <small className={note.length >= NOTE_MAX ? 'gq__need' : 'gq__soft'} role="status">{t('note_left', { n: NOTE_MAX - note.length })}</small>}
            </label>
          </>
        )}
        <PriceNotice t={t} menu={menu} />
        {failed && <p className="gq__note" role="alert">{t(problem ?? 'unknown')}</p>}
      </div>
      {!look && off === undefined && (
        <button type="button" className="gq__go gq__go--foot" disabled={!can || !ready || busy} onClick={() => void add()}>
          <span>{t('add_to_order')}{times > 1 && ` (${times})`}</span>
          {price !== null && <span>{item?.weighed === true ? kiloWords(t, menu, item.price_minor, price - item.price_minor) : more_to_pay ? t('from', { price: money(price * times, menu.prices.exponent) }) : money(price * times, menu.prices.exponent)}</span>}
        </button>
      )}
    </Sheet>
  );
}
