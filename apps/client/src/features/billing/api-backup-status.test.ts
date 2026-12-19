import { describe, expect, it, vi } from 'vitest';
import { billingApi, type BillingTransport } from './api';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';

// 05 v1.0.97 B-2 (10 v0.20 §4.2): the day-close result reads GET /backup/status on the staff query transport (the
// desk session with `close-business-day`; the hub's own path, no /queries prefix).
describe('[05 v1.0.97 B-2; 10 §4.2] backupStatus', () => {
  it('GET /backup/status', async () => {
    const query = vi.fn(async () => ({ ok: true as const, data: { state: 'done', reason: null, local_at: 1, usb_at: 1 } }));
    const api = billingApi({ query, page: vi.fn(), command: vi.fn() } as unknown as BillingTransport);
    expect(await api.backupStatus()).toEqual({ ok: true, data: { state: 'done', reason: null, local_at: 1, usb_at: 1 } });
    expect(query).toHaveBeenCalledWith('/backup/status');
  });

  it('the five B-2 texts are the spec copy; every backup key is in ur with its placeholders', () => {
    expect(en['billing.dayclose.backup.running']).toBe('Backup running — do not switch off the PC');
    expect(en['billing.dayclose.backup.done']).toBe('Backup done: you may switch off');
    expect(en['billing.dayclose.backup.local_only']).toBe('Backup saved on this PC. USB failed: {reason}. You may switch off and tell the manager');
    expect(en['billing.dayclose.backup.failed']).toBe('Backup failed: do not switch off, call support{support}');
    expect(en['billing.dayclose.backup.due']).toBe('Backup not made since closing'); // 10 v0.22 BR-23
    const keys = Object.keys(en).filter((k) => k.startsWith('billing.dayclose.backup.')) as Array<keyof typeof en>;
    expect(keys.length).toBe(11);
    for (const k of keys) {
      const u = ur[k];
      expect(u, k).toBeDefined();
      for (const slot of en[k].match(/\{[a-z_]+\}/g) ?? []) expect(u, k).toContain(slot);
    }
  });
});
