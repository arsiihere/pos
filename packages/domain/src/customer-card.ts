// ⚠️ 13 v1.1 §6.2 `CustomerCard`, §3.7 (V-1, V-2, V-3), §3.3 `maskCard`: the card the hub sends, masked on the hub.
// Browser-safe, pure.

export interface CustomerCardPhone {
  phone: string;
  is_primary: boolean;
  typed_by_you: boolean;
}
export interface CustomerCardAddress {
  address_id: string;
  label: 'home' | 'office' | 'other';
  area_id: string | null;
  area_name: string | null;
  address_text: string;
  landmark: string | null;
  last_used_at: number;
}
export interface CustomerBlacklistState {
  blacklisted: boolean;
  open_entries: number;
  last_at: number | null;
  entries: Array<{ reason: string; at: number }>;
}
export interface CustomerCard {
  customer_id: string;
  contact_visible: boolean;
  name: string | null;
  phones: CustomerCardPhone[];
  addresses: CustomerCardAddress[];
  blacklist: CustomerBlacklistState;
  tags: string[];
  archived: boolean;
}

/**
 * V-1: `full` = `view-customer-contact` at `branch`; `typed` = below `branch` for a customer linked to an order the
 * caller placed (name and the phones with `typed_by_you` in full); `none` = everything masked.
 */
export type CustomerVisibility = 'full' | 'typed' | 'none';

/** V-2: name → first letter + `•••` (`R•••`); null stays null. */
export function maskName(name: string | null): string | null {
  if (name === null) return null;
  return `${[...name][0] ?? ''}•••`;
}

/** V-2: phone → first 4 + `•••••` (always 5 bullets) + last 2 (`0300•••••67`). */
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 4)}•••••${phone.slice(-2)}`;
}

/** V-2 on a full card; blacklist state is never masked (V-3). `contact_visible` is set from `visibility`. */
export function maskCard(card: CustomerCard, visibility: CustomerVisibility): CustomerCard {
  if (visibility === 'full') return { ...card, contact_visible: true };
  const typed = visibility === 'typed';
  return {
    ...card,
    contact_visible: false,
    name: typed ? card.name : maskName(card.name),
    phones: card.phones.map((p) => (typed && p.typed_by_you ? p : { ...p, phone: maskPhone(p.phone) })),
    addresses: card.addresses.map((a) => ({ ...a, address_text: '•••', landmark: null })),
  };
}
