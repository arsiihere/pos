import type { DirectoryInput } from '@pos/events';
import { aDirectory, PIN, pinHash } from './fixtures';
import { pairDevice, seedDirectory, type TestHub } from './test-hub';

// 12r v0.9 §3.3: riders (12 R-1: deliver-orders, never dispatch-delivery) with the Rider role's 4 h session.

export const KASHIF = 'S_KASHIF';
export const OWAIS = 'S_OWAIS';
export const HAMZA = 'S_HAMZA';
export const RIDER_TTL = 14_400_000;

export async function riderDirectory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin_hash = await pinHash(PIN.b);
  const grant = { permission: 'deliver-orders' as const, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const };
  const person = (staff_id: string, display_name: string) => ({ staff_id, display_name, pin_hash, role_ids: ['R_RIDER'], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return {
    ...base,
    roles: [...base.roles, { role_id: 'R_RIDER', name: 'Rider', session_idle_ttl_ms: RIDER_TTL, permissions: [grant] }],
    staff: [...base.staff, person(KASHIF, 'Kashif'), person(OWAIS, 'Owais'), person(HAMZA, 'Hamza')],
    no_pin_staff: [{ staff_id: 'S_HELPER', display_name: 'Helper', lead_staff_id: null }],
  };
}

export async function seedRiders(h: TestHub): Promise<void> {
  await seedDirectory(h, await riderDirectory());
}

/** A paired rider phone of these people (written as `pairDevice` writes any device). */
export function riderPhone(h: TestHub, staff_ids: string[] = [KASHIF]): { deviceId: string; token: string } {
  return pairDevice(h, { type: 'rider', name: 'Rider phone', profile: { access: 'listed', staff_ids, screens: [] } });
}

export function pinIn(h: TestHub, token: string, staff_id: string, pin: string = PIN.b, takeover = false) {
  return h.app.inject({ method: 'POST', url: '/auth/pin', headers: { authorization: `Bearer ${token}` }, payload: { staff_id, pin, takeover } });
}
