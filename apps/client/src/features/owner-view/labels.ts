import { GUEST_ACTOR_ID, type OwnerLeakKind, type OwnerNames } from '@pos/domain';
import type { IconName } from '../../components/Icon';
import { language, t, type MessageKey } from '../../i18n';
import { DESK_STRINGS, type DeskKey } from '../desk/strings.gen';
import { dt } from '../desk/i18n';

// 07 v0.9.3 §3.4, §8; strings-table.md: the leakage kinds and the reason names. Shared words are the desk's keys and
// the desk's Urdu (`dt`), never a copy: Discounts, Free items, Bills reopened; "Wallet not received" is the app key the
// desk uses (desk.s5.wallet_not_received). Void is always "Void value (not on the day report)" (D-1).

type Label = { desk: DeskKey } | { app: MessageKey };

const KIND: Record<OwnerLeakKind, Label> = {
  discount: { desk: 'today.disc' },
  comp: { desk: 'today.free' },
  reopen: { desk: 'today.reopens' },
  return: { app: 'owner_view.k.return' },
  void: { app: 'owner_view.k.void' },
  unpaid_handover: { app: 'owner_view.k.unpaid' },
  cash_short: { app: 'owner_view.k.cash_short' },
  not_received: { app: 'desk.s5.wallet_not_received' },
  waste: { app: 'owner_view.k.waste' },
};

export function kindLabel(kind: OwnerLeakKind): string {
  const l = KIND[kind];
  return 'desk' in l ? dt(l.desk) : t(l.app);
}

export const KIND_ICON: Record<OwnerLeakKind, IconName> = {
  discount: 'tag',
  comp: 'box',
  reopen: 'reload',
  return: 'back',
  void: 'block',
  unpaid_handover: 'logout',
  cash_short: 'alert',
  not_received: 'wifi',
  waste: 'trash',
};

/** A staff name from the doc's names, else the id's tail (never blank). */
export function staffName(names: OwnerNames, id: string | null): string {
  if (id === null) return '—';
  if (id === GUEST_ACTOR_ID) return 'QR'; // 02q X-10: a guest's phone
  return names.staff[id] ?? `…${id.slice(-4)}`;
}

const deskHas = (key: string): key is DeskKey => Object.prototype.hasOwnProperty.call(DESK_STRINGS, key);

/** A reason code's words: a discount code by the config's name, a shift reason by the desk's word ("Don’t know"),
 *  a desk discount reason (disc.r.*), else the code made readable. "Other" stays "Other". */
export function reasonLabel(names: OwnerNames, kind: OwnerLeakKind | 'cash', code: string): string {
  if (kind === 'discount' && names.discount_reasons[code] !== undefined) return names.discount_reasons[code]!;
  // Q07-82: the desk shows count_again as "I may have miscounted" (ShiftClose), not the desk string "Count again"
  if (kind === 'cash' && code === 'count_again') return t('billing.desk.r_miscounted');
  for (const key of [`shift.r.${code}`, `disc.r.${code}`]) if (deskHas(key)) return dt(key);
  const words = code.replace(/[_-]+/g, ' ').trim();
  return language() === 'ur' ? words : words.charAt(0).toUpperCase() + words.slice(1);
}
