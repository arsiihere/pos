import { describe, expect, it } from 'vitest';
import type { HubBilling } from '../../src/billing/defaults';
import { doorModes } from '../../src/delivery/door-modes';

// ⚠️ 12r v0.10 DP-1 (R9): kind `card` is a door mode only while `door_card_enabled` is on, under the wallets' tests
const code = (adapter_key: string) => [{ adapter_key, code: '1' }];
const mode = (mode_id: string, kind: string, authority_codes: object[] = [], is_active = true) => ({ mode_id, kind, payment_class: kind === 'cash' ? 'cash' : 'digital', is_active, authority_codes });
const billing = (modes: object[], fiscal: { on: boolean; switched_at?: string | null } = { on: false }) =>
  ({ settings: { fiscal: { fiscalize_by_order_type: { delivery: fiscal.on }, switched_at: fiscal.switched_at ?? null }, payment_modes: modes }, jurisdiction: { adapter_key: 'PRA' } }) as unknown as HubBilling;
const ids = (b: HubBilling, o?: { card?: boolean | undefined }, now = 0) => doorModes(b, now, o).map((m) => m.mode_id);

describe('[12r DP-1] doorModes', () => {
  const plain = billing([mode('cash', 'cash'), mode('jc', 'static_qr'), mode('card', 'card'), mode('old', 'card', [], false)]);

  it('off, absent or not said: cash and wallets, as today', () => {
    for (const o of [undefined, {}, { card: undefined }, { card: false }]) expect(ids(plain, o)).toEqual(['cash', 'jc']);
  });

  it('on: the active card modes too, in the branch\'s order', () => {
    expect(ids(plain, { card: true })).toEqual(['cash', 'jc', 'card']);
  });

  it('on and fiscalized: a card without the authority\'s code is refused like a wallet, from the switch on', () => {
    const b = (switched_at: string | null) => billing([mode('cash', 'cash'), mode('jc', 'static_qr'), mode('c1', 'card'), mode('c2', 'card', code('PRA')), mode('c3', 'card', code('FBR'))], { on: true, switched_at });
    expect(ids(b(null), { card: true })).toEqual(['cash', 'c2']);
    expect(ids(b('2026-01-01T00:00:00Z'), { card: true }, Date.parse('2025-12-31T00:00:00Z'))).toEqual(['cash', 'jc', 'c1', 'c2', 'c3']);
  });
});
