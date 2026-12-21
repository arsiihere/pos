// ⚠️ 13 v1.1 §3.7 V-2, §3.3 `maskCard` (§10 test 21, the mask part).
import { describe, expect, it } from 'vitest';
import { maskCard, maskName, maskPhone, type CustomerCard } from './customer-card.js';

const card: CustomerCard = {
  customer_id: '01JF0Q8ZK4M2N6P7R9S0T1V2W',
  contact_visible: false,
  name: 'Rashid',
  phones: [
    { phone: '03001234567', is_primary: true, typed_by_you: true },
    { phone: '03211234588', is_primary: false, typed_by_you: false },
  ],
  addresses: [{ address_id: 'a1', label: 'home', area_id: 'z1', area_name: 'Lake City M-1', address_text: 'House 12', landmark: 'near the mosque', last_used_at: 1 }],
  blacklist: { blacklisted: true, open_entries: 1, last_at: 5, entries: [{ reason: 'refused', at: 5 }] },
  tags: [],
  archived: false,
};

describe('[13 #21] maskCard (V-2)', () => {
  it('mask shapes: R•••, null stays null, 0300•••••67 (always 5 bullets)', () => {
    expect(maskName('Rashid')).toBe('R•••');
    expect(maskName(null)).toBeNull();
    expect(maskPhone('03001234567')).toBe('0300•••••67');
    expect(maskPhone('+923001234567')).toBe('+923•••••67');
  });
  it('full → unchanged, contact_visible true; none → name, phones, address text and landmark masked, area and blacklist shown; typed → the name and typed phones in full', () => {
    expect(maskCard(card, 'full')).toEqual({ ...card, contact_visible: true });
    const none = maskCard(card, 'none');
    expect(none.name).toBe('R•••');
    expect(none.phones.map((p) => p.phone)).toEqual(['0300•••••67', '0321•••••88']);
    expect(none.addresses).toEqual([{ ...card.addresses[0], address_text: '•••', landmark: null }]);
    expect(none.blacklist).toEqual(card.blacklist);
    const typed = maskCard(card, 'typed');
    expect(typed.contact_visible).toBe(false);
    expect(typed.name).toBe('Rashid');
    expect(typed.phones.map((p) => p.phone)).toEqual(['03001234567', '0321•••••88']);
    expect(typed.addresses[0]!.address_text).toBe('•••');
  });
});
