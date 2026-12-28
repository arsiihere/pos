import { describe, expect, it } from 'vitest';
import { LISTED_ONLY_PERMISSIONS, MONEY_PERMISSIONS, isPermission } from './permissions';
import { LISTED_ONLY_SCREENS, SCREEN_KEYS, screensOffered } from './screens';

describe('device screens and permission lists', () => {
  it('[05a §3.3] LISTED_ONLY_PERMISSIONS is exact', () => {
    expect([...LISTED_ONLY_PERMISSIONS]).toEqual([
      'access-hub-admin',
      'manage-devices',
      'manage-staff',
      'manage-roles',
      'manage-fiscal-settings',
      'approve-void',
      'view-audit-log',
      'hand-over-unpaid', // 05a v1.0.7 L-1 (OR-7): approved on the manager's own listed device
      'blacklist-customer', // 05a v1.0.15 L-1 (13 v1.0, owner 13-Q1): on the manager's own listed device
    ]);
  });

  it('[05a §3.3] MONEY_PERMISSIONS is exact', () => {
    expect([...MONEY_PERMISSIONS]).toEqual(['void-item', 'apply-discount', 'apply-comp', 'apply-refund', 'reopen-bill']);
  });

  it('[05a §3.3] both lists hold known permissions and are disjoint', () => {
    for (const p of [...LISTED_ONLY_PERMISSIONS, ...MONEY_PERMISSIONS]) expect(isPermission(p), p).toBe(true);
    expect(LISTED_ONLY_PERMISSIONS.filter((p) => (MONEY_PERMISSIONS as readonly string[]).includes(p))).toEqual([]);
  });

  it('[05a §3.6] SCREEN_KEYS are the nine keys in order (08d D-1: + inventory after manager; 12 S-1: + delivery; 14 R-1: + suppliers last)', () => {
    expect([...SCREEN_KEYS]).toEqual(['dine_in', 'takeaway', 'parking', 'cashier', 'pass', 'manager', 'inventory', 'delivery', 'suppliers']);
  });

  it('[12 S-1] delivery is offered on cashier_kiosk and tablet only (05a v1.0.15)', () => {
    expect(screensOffered('cashier_kiosk')).toContain('delivery');
    expect(screensOffered('tablet')).toContain('delivery');
    expect(screensOffered('phone')).not.toContain('delivery');
    expect(screensOffered('kds')).not.toContain('delivery');
  });

  it('[14 P-43] suppliers is offered on cashier_kiosk and tablet only, and needs a listed device', () => {
    for (const t of ['cashier_kiosk', 'tablet'] as const) expect(screensOffered(t), t).toContain('suppliers');
    for (const t of ['phone', 'kds'] as const) expect(screensOffered(t), t).not.toContain('suppliers');
    expect([...LISTED_ONLY_SCREENS]).toEqual(['suppliers']);
  });

  it('[08d P0.5] inventory is offered on every staff device type, never on kds (05a v1.0.6 D-1)', () => {
    for (const t of ['phone', 'tablet', 'cashier_kiosk'] as const) expect(screensOffered(t), t).toContain('inventory');
    expect(screensOffered('kds')).not.toContain('inventory');
  });

  it('[05a §3.6] cashier is offered on cashier_kiosk and tablet only', () => {
    expect(screensOffered('cashier_kiosk')).toContain('cashier');
    expect(screensOffered('tablet')).toContain('cashier');
    expect(screensOffered('phone')).not.toContain('cashier');
  });

  it('[05a §3.6] kds has no screens; others offer the rest', () => {
    expect(screensOffered('kds')).toEqual([]);
    expect(screensOffered('phone')).toEqual(['dine_in', 'takeaway', 'parking', 'pass', 'manager', 'inventory']);
    expect(screensOffered('tablet')).toEqual([...SCREEN_KEYS]);
  });
});
