import { PERMISSION_SCOPES, type Permission } from '@pos/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { en, fill } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';
import { t } from '../../../i18n';
import { GuardProvider } from '../guard';
import { role, ROLES } from '../staff/fixtures';
import { button, click, fail, fakeApi, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { RoleEditor, unknownGrants, writeRolePatch } from './RoleEditor';

let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});

afterEach(() => {
  m.unmount();
  sessionStorage.clear();
});

function handler(write: (call: Call) => Response) {
  return (call: Call): Response => {
    if (call.method !== 'GET') return write(call);
    if (call.url === '/v1/admin/roles') return ok({ roles: ROLES });
    throw new Error(`unexpected ${call.method} ${call.url}`);
  };
}

// The label's own text (a snapped-back row adds a <small> line under it).
function grantRow(label: string): HTMLElement {
  const row = [...m.container.querySelectorAll<HTMLElement>('.pos-grant')].find(
    (li) => li.querySelector('.pos-grant__label')?.firstChild?.textContent === label,
  );
  if (!row) throw new Error(`grant ${label} missing`);
  return row;
}

// Permission groups are disclosures (Pulse 01b-S04); only the first starts open.
function groupToggle(group: string): HTMLButtonElement {
  const found = [...m.container.querySelectorAll<HTMLButtonElement>('button.pos-group__toggle')].find(
    (b) => b.querySelector('.pos-group__name')?.firstChild?.textContent === t(`roles.group.${group}` as Parameters<typeof t>[0]),
  );
  if (!found) throw new Error(`group ${group} missing`);
  return found;
}

async function openGroup(group: string): Promise<void> {
  if (groupToggle(group).getAttribute('aria-expanded') !== 'true') await click(groupToggle(group));
}

async function render(api: CloudAdmin, roleId: string, reloadApp: () => void = () => {}) {
  await m.render(
    <GuardProvider>
      <RoleEditor api={api} roleId={roleId} reloadApp={reloadApp} />
    </GuardProvider>,
  );
}

describe('[01b §8] role editor', () => {
  it('[01b §8] "Approved by" is a multi-select of role chips; "Where" offers only PERMISSION_SCOPES[permission]', async () => {
    const { api, calls } = fakeApi(handler((call) => ok({ role: { ...ROLES[2], ...(call.body as object) }, changed_versions: { staff: [], roles: [], responsibilities: [] } })));
    await render(api, 'R_LEAD');
    // Owner decision 2026-10-30: the People tabs are on the list pages only; the editor keeps its back link.
    expect(m.container.querySelector('.pos-peopletabs')).toBeNull();

    // "Where" lists exactly the permission's scopes; a branch-only permission has no "Where".
    const where = grantRow(t('perm.approve-void')).querySelector<HTMLSelectElement>('select');
    expect([...(where?.options ?? [])].map((o) => o.value)).toEqual([...PERMISSION_SCOPES['approve-void']]);
    await openGroup('kitchen');
    await click(button(grantRow(t('perm.reprint-ticket')), t('roles.grant.allowed')));
    expect(grantRow(t('perm.reprint-ticket')).querySelector('select')).toBeNull();

    // Needs approval opens role chips; several can be picked.
    const row = () => grantRow(t('perm.boost-order'));
    await click(button(row(), t('roles.grant.requires_approval')));
    expect(row().textContent).toContain(t('roles.approval_help'));
    await click(button(row(), 'Malik'));
    await click(button(row(), 'Bera'));
    expect(button(row(), 'Malik').getAttribute('aria-pressed')).toBe('true');
    expect(button(row(), 'Bera').getAttribute('aria-pressed')).toBe('true');

    await click(button(m.container, t('roles.save')));
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.url).toBe('/v1/admin/roles/R_LEAD');
    const body = patch?.body as { expected_version: string; grants: { permission: string; approver_role_ids: string[] }[] };
    expect(body.expected_version).toBe('v-R_LEAD');
    expect(body.grants.find((g) => g.permission === 'boost-order')).toEqual({
      permission: 'boost-order',
      grant_type: 'requires_approval',
      approver_role_ids: ['R_OWNER', 'R_WAITER'],
      scope: 'branch',
    });
    expect(body.grants.find((g) => g.permission === 'reprint-ticket')).toEqual({
      permission: 'reprint-ticket',
      grant_type: 'allowed',
      approver_role_ids: [],
      scope: 'branch',
    });
  });

  it('[01b §8] OWN_ADMIN_ACCESS shows "You can\'t remove your own admin access. Call support."', async () => {
    const { api } = fakeApi(handler(() => fail(409, 'OWN_ADMIN_ACCESS', { branch_ids: ['B1'] })));
    await render(api, 'R_OWNER');
    await openGroup('people');
    await click(button(grantRow(t('perm.access-hub-admin')), t('roles.grant.not_granted')));
    await click(button(m.container, t('roles.save')));
    expect(m.container.textContent).toContain("You can't remove your own admin access. Call support.");
    // The grant snaps back to the stored value.
    expect(button(grantRow(t('perm.access-hub-admin')), t('roles.grant.allowed')).getAttribute('aria-pressed')).toBe('true');
  });

  it('[01b §8] a needs-approval grant with no approver is refused before any request', async () => {
    const { api, calls } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.requires_approval')));
    await click(button(m.container, t('roles.save')));
    expect(grantRow(t('perm.boost-order')).textContent).toContain(t('roles.approver_required'));
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('[04 #32, 01b #111] B-2: move-item-to-stock offers Not granted and Allowed only; void-item still offers Requires approval', async () => {
    const { api } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');
    const options = (permission: Parameters<typeof grantRow>[0]) =>
      [...grantRow(permission).querySelectorAll<HTMLButtonElement>('.pos-seg__opt')].map((b) => b.textContent);

    expect(options(t('perm.void-item'))).toEqual([t('roles.grant.allowed'), t('roles.grant.requires_approval'), t('roles.grant.not_granted')]);
    await openGroup('kitchen');
    expect(options(t('perm.move-item-to-stock'))).toEqual([t('roles.grant.allowed'), t('roles.grant.not_granted')]);
  });

  it('[04 B-2, 01b #111] a stored move-item-to-stock requires_approval loads as Allowed with no approvers; save sends allowed', async () => {
    const stale = role({
      role_id: 'R_STALE',
      name: 'Runner',
      grants: [{ permission: 'move-item-to-stock', grant_type: 'requires_approval', approver_role_ids: [ROLES[0]!.role_id], scope: 'branch' }],
    });
    const { api, calls } = fakeApi((call) => {
      if (call.method === 'GET' && call.url === '/v1/admin/roles') return ok({ roles: [...ROLES, stale] });
      if (call.method === 'PATCH') return ok({ role: stale, changed_versions: { staff: [], roles: [], responsibilities: [] } });
      throw new Error(`unexpected ${call.method} ${call.url}`);
    });
    await render(api, 'R_STALE');
    await openGroup('kitchen');
    const row = grantRow(t('perm.move-item-to-stock'));
    expect(row.querySelector('[aria-label="' + t('roles.approved_by') + '"]')).toBeNull();
    expect(button(row, t('roles.grant.allowed')).getAttribute('aria-pressed')).toBe('true');

    await click(button(m.container, t('roles.save')));
    const body = calls.find((c) => c.method === 'PATCH')?.body as { grants: { permission: string }[] };
    expect(body.grants.find((g) => g.permission === 'move-item-to-stock')).toEqual({
      permission: 'move-item-to-stock',
      grant_type: 'allowed',
      approver_role_ids: [],
      scope: 'branch',
    });
  });

  it('[01b B-3] the editor lists manage-stations and mark-served in their groups with their scopes', async () => {
    const { api } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');

    const served = () => grantRow(t('perm.mark-served'));
    await click(button(served(), t('roles.grant.allowed')));
    expect([...(served().querySelector('select')?.options ?? [])].map((o) => o.value)).toEqual(['branch', 'own_tables', 'my_floors']);

    await openGroup('kitchen');
    const stations = () => grantRow(t('perm.manage-stations'));
    await click(button(stations(), t('roles.grant.allowed')));
    expect([...(stations().querySelector('select')?.options ?? [])].map((o) => o.value)).toEqual(['branch', 'my_stations']);
  });

  it('[01b B-1, B-4] "Their stations" help depends on the permission: manage-stations does not name Stock counting, manage-stock does', async () => {
    const { api } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');
    const pickStations = async (row: () => HTMLElement) => {
      await click(button(row(), t('roles.grant.allowed')));
      const select = row().querySelector<HTMLSelectElement>('select')!;
      await setValue(select, 'my_stations');
    };

    await openGroup('kitchen');
    const stations = () => grantRow(t('perm.manage-stations'));
    await pickStations(stations);
    expect(stations().textContent).toContain('Their stations: the stations this person runs.');
    expect(stations().textContent).not.toContain('Stock counting');

    await openGroup('menu_stock');
    const stock = () => grantRow(t('perm.manage-stock'));
    await pickStations(stock);
    expect(stock().textContent).toContain('stations set in Stock counting');
  });

  it('[01b §8] Pulse: groups are disclosures with a count summary; the first is open; the explain box is an info hint', async () => {
    const { api } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');
    const toggles = [...m.container.querySelectorAll<HTMLButtonElement>('button.pos-group__toggle')];
    expect(toggles.map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false']);
    expect(groupToggle('orders').querySelector('small')?.textContent).toBe(
      `${fill(t('role_editor.count_allowed'), { n: '2' })} · ${fill(t('role_editor.count_not'), { n: '15' })}`, // 01b v1.12 B-5: + hand-over-unpaid in orders; ⚠️ 13 v1.0 / 12 v1.3 B-1: + edit-customer, blacklist-customer, dispatch-delivery, deliver-orders; ⚠️ 12 v1.5 DR-5 (01b v1.21): + pause-delivery-area
    );
    // 03b B-1: kitchen gains run-pass (5 not allowed).
    expect(groupToggle('kitchen').querySelector('small')?.textContent).toBe(fill(t('role_editor.count_not'), { n: '5' }));
    expect(m.container.querySelector('.pos-grant__label')?.textContent).toBeTruthy();
    expect(() => grantRow(t('perm.reprint-ticket'))).toThrow();

    // The summary follows the controls live.
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.allowed')));
    expect(groupToggle('orders').querySelector('small')?.textContent).toBe(
      `${fill(t('role_editor.count_allowed'), { n: '3' })} · ${fill(t('role_editor.count_not'), { n: '14' })}`, // 01b v1.12 B-5: + hand-over-unpaid; ⚠️ 13 v1.0 / 12 v1.3 B-1: + 4 orders keys; ⚠️ 12 v1.5 DR-5: + pause-delivery-area
    );

    const hint = m.container.querySelector<HTMLButtonElement>('button.pos-hint')!;
    expect(hint.textContent).toBe(t('role_editor.grants_help'));
    expect(hint.getAttribute('aria-label')).toContain(t('roles.explain_approval_text').trim());
    expect(hint.getAttribute('title')).toBe(hint.getAttribute('aria-label'));
    expect(m.container.querySelector('.pos-explain')).toBeNull();
  });

  it('[01b §8] Pulse: a closed group with an error or a snapped-back control opens on Save', async () => {
    const { api } = fakeApi(handler(() => fail(409, 'OWN_ADMIN_ACCESS', { branch_ids: ['B1'] })));
    await render(api, 'R_OWNER');
    await openGroup('kitchen');
    await click(button(grantRow(t('perm.reprint-ticket')), t('roles.grant.requires_approval')));
    await click(groupToggle('kitchen'));
    expect(groupToggle('kitchen').getAttribute('aria-expanded')).toBe('false');
    await click(button(m.container, t('roles.save')));
    expect(groupToggle('kitchen').getAttribute('aria-expanded')).toBe('true');
    expect(grantRow(t('perm.reprint-ticket')).className).toContain('is-error');

    await click(button(grantRow(t('perm.reprint-ticket')), t('roles.grant.not_granted')));
    await openGroup('people');
    await click(button(grantRow(t('perm.access-hub-admin')), t('roles.grant.not_granted')));
    await click(groupToggle('people'));
    await click(button(m.container, t('roles.save')));
    expect(groupToggle('people').getAttribute('aria-expanded')).toBe('true');
    const snapped = grantRow(t('perm.access-hub-admin'));
    expect(snapped.className).toContain('is-snapped');
    expect(snapped.querySelector('.pos-grant__label small')?.textContent).toBe(t('roles.snapped'));
  });

  it('[01b §8] Pulse B03: while stale, Reload is the one primary and Save role is disabled', async () => {
    const { api } = fakeApi(handler(() => fail(409, 'CONFIG_STALE', { entity: 'role', id: 'R_LEAD' })));
    await render(api, 'R_LEAD');
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.allowed')));
    await click(button(m.container, t('roles.save')));
    const save = button(m.container, t('roles.save'));
    expect(save.disabled).toBe(true);
    expect(save.className).not.toContain('pos-btn--primary');
    expect(m.container.querySelectorAll('.pos-btn--primary')).toHaveLength(1);
    expect(button(m.container, t('stale.reload')).className).toContain('pos-btn--primary');
  });

  it('[owner decision 2026-10-30, 01b P1; 01b v1.12 §5.1c R3-M-3, #119] CONFIG_STALE keeps the draft until Reload; nothing is retried; Reload reloads the whole app', async () => {
    const { api, calls } = fakeApi(handler(() => fail(409, 'CONFIG_STALE', { entity: 'role', id: 'R_LEAD' })));
    const reloadApp = vi.fn();
    await render(api, 'R_LEAD', reloadApp);
    const field = () => m.container.querySelector<HTMLInputElement>('input[name="name"]')!;
    setValue(field(), 'Floor lead');
    await click(button(m.container, t('roles.save')));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ expected_version: ROLES[2]!.version, name: 'Floor lead' });
    const banner = m.container.querySelector<HTMLElement>('[data-stale]');
    expect(banner?.textContent).toContain(t('stale.title'));
    expect(banner?.textContent).toContain(t('stale.body'));
    // The draft stays editable; Save is off and nothing is sent again.
    expect(field().value).toBe('Floor lead');
    setValue(field(), 'Floor leader');
    expect(field().value).toBe('Floor leader');
    expect(button(m.container, t('roles.save')).disabled).toBe(true);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);

    // 01b v1.12 §5.1c Owner-app rollout (R3-M-3): Reload is a full application reload (new bundle and fresh
    // roles), not a refetch in this bundle.
    const gets = calls.filter((c) => c.method === 'GET').length;
    await click(button(banner!, t('stale.reload')));
    expect(reloadApp).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(gets);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  it('[01b v1.12 §5.1c R3-M-3, #119] a role with a grant this bundle does not know: Save is off, "out of date" banner with Reload, no write even if invoked', async () => {
    const future = role({
      role_id: 'R_FUTURE',
      name: 'Manager',
      grants: [
        { permission: 'future-thing' as Permission, grant_type: 'allowed', approver_role_ids: [], scope: 'branch' },
        { permission: 'approve-void', grant_type: 'allowed', approver_role_ids: [], scope: 'branch' },
      ],
    });
    const { api, calls } = fakeApi((call) => {
      if (call.method === 'GET' && call.url === '/v1/admin/roles') return ok({ roles: [...ROLES, future] });
      return ok({ role: future, changed_versions: { staff: [], roles: [], responsibilities: [] } });
    });
    const reloadApp = vi.fn();
    await render(api, 'R_FUTURE', reloadApp);

    const outOfDate = [...m.container.querySelectorAll<HTMLElement>('.pos-banner')].find((b) => b.textContent?.includes(t('roles.out_of_date')));
    expect(outOfDate).toBeDefined();
    expect(outOfDate?.textContent).toContain(t('roles.out_of_date_body'));
    // An edit does not enable Save.
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.allowed')));
    expect(button(m.container, t('roles.save')).disabled).toBe(true);
    await click(button(outOfDate!, t('stale.reload')));
    expect(reloadApp).toHaveBeenCalledTimes(1);

    // The write path refuses too: a grant replacement (or any PATCH) for this role never reaches the API.
    expect(unknownGrants(future)).toEqual(['future-thing']);
    expect(await writeRolePatch(api, future, { grants: [] })).toBeNull();
    expect(await writeRolePatch(api, future, { name: 'Boss' })).toBeNull();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('[01b v1.12 B-5, §5.1c R3-M-3, #119] after a full reload onto a bundle that knows hand-over-unpaid, editing another Manager grant keeps it as stored', async () => {
    const manager = role({
      role_id: 'R_MANAGER',
      name: 'Manager',
      is_default: true,
      grants: [
        { permission: 'hand-over-unpaid', grant_type: 'allowed', approver_role_ids: [], scope: 'branch' },
        { permission: 'approve-void', grant_type: 'allowed', approver_role_ids: [], scope: 'branch' },
      ],
    });
    const { api, calls } = fakeApi((call) => {
      if (call.method === 'GET' && call.url === '/v1/admin/roles') return ok({ roles: [...ROLES, manager] });
      if (call.method === 'PATCH') return ok({ role: manager, changed_versions: { staff: [], roles: [], responsibilities: [] } });
      throw new Error(`unexpected ${call.method} ${call.url}`);
    });
    await render(api, 'R_MANAGER');
    expect(m.container.textContent).not.toContain(t('roles.out_of_date'));
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.allowed')));
    await click(button(m.container, t('roles.save')));
    const body = calls.find((c) => c.method === 'PATCH')?.body as { expected_version: string; grants: { permission: string }[] };
    expect(body.expected_version).toBe('v-R_MANAGER');
    expect(body.grants.find((g) => g.permission === 'hand-over-unpaid')).toEqual({
      permission: 'hand-over-unpaid',
      grant_type: 'allowed',
      approver_role_ids: [],
      scope: 'branch',
    });
    expect(body.grants.map((g) => g.permission).sort()).toEqual(['approve-void', 'boost-order', 'hand-over-unpaid']);
  });

  it('[01b v1.12 B-5, R3-M-3] the hand-over-unpaid label and the out-of-date banner have English and Urdu texts', () => {
    expect(en['perm.hand-over-unpaid']).toBe('Approve handing over an unpaid order');
    for (const key of ['perm.hand-over-unpaid', 'roles.out_of_date', 'roles.out_of_date_body'] as const) {
      expect(en[key]).toBeTruthy();
      expect(ur[key]).toBeTruthy();
    }
  });

  it('[01b §8] Pulse: a picked approver chip shows a check', async () => {
    const { api } = fakeApi(handler(() => ok({})));
    await render(api, 'R_LEAD');
    await click(button(grantRow(t('perm.boost-order')), t('roles.grant.requires_approval')));
    await click(button(grantRow(t('perm.boost-order')), 'Malik'));
    expect(button(grantRow(t('perm.boost-order')), 'Malik').querySelector('svg')).not.toBeNull();
    expect(button(grantRow(t('perm.boost-order')), 'Bera').querySelector('svg')).toBeNull();
  });

  it('[01b §8] Pulse phone: Save role in the bottom bar, no Cancel; the back arrow asks before dropping changes (S50 c)', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      window.location.hash = '#/roles/R_LEAD';
      const { api } = fakeApi(handler(() => ok({})));
      await render(api, 'R_LEAD');
      expect(m.container.querySelector('.pos-actionbar button')?.className).toContain('pos-btn--lg pos-btn--block');
      expect(() => button(m.container, t('common.cancel'))).toThrow();
      expect(grantRow(t('perm.boost-order')).className).toContain('pos-grant--stack');

      const back = m.container.querySelector<HTMLAnchorElement>(`a[aria-label="${t('roles.back')}"]`)!;
      expect(back.textContent).toBe('');
      await click(button(grantRow(t('perm.boost-order')), t('roles.grant.allowed')));
      await click(back);
      expect(window.location.hash).toBe('#/roles/R_LEAD');
      const dialog = m.container.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.textContent).toContain(t('discard.keep'));
      await click(button(dialog, t('discard.discard')));
      expect(window.location.hash).toBe('#/roles');
    } finally {
      vi.unstubAllGlobals();
      window.location.hash = '';
    }
  });
});


// 08 Part D S15, 01b row B-1, n-1 (owner ruling G-14): "Undo own entries" (reverse-inventory-entry) sits directly under
// the three recording keys in Menu and stock and is ticked together with the first of them; the owner may untick it,
// and it is never unticked for them.
describe('[08d #19 UI] roles editor: Undo own entries with the recording keys', () => {
  const RECORDING = ['receive-stock', 'record-waste', 'count-inventory'] as const;
  const label = (p: Permission) => t(`perm.${p}`);
  const allowed = (p: Permission) => button(grantRow(label(p)), t('roles.grant.allowed')).getAttribute('aria-pressed');
  const tick = (p: Permission) => click(button(grantRow(label(p)), t('roles.grant.allowed')));
  const untick = (p: Permission) => click(button(grantRow(label(p)), t('roles.grant.not_granted')));
  const saved = async (calls: Call[]) => {
    await click(button(m.container, t('roles.save')));
    const body = calls.filter((c) => c.method === 'PATCH').at(-1)?.body as { grants: { permission: string }[] };
    return body.grants.map((g) => g.permission).filter((p) => p.includes('inventory') || p.includes('stock') || p.includes('waste') || p.includes('sheet'));
  };
  const answer = (call: Call) => ok({ role: { ...ROLES[2], ...(call.body as object) }, changed_versions: { staff: [], roles: [], responsibilities: [] } });

  it('[08d #19 UI] Undo own entries is listed directly under the three recording keys, before Close daily sheet', async () => {
    const { api } = fakeApi(handler(answer));
    await render(api, 'R_LEAD');
    await openGroup('menu_stock');
    const labels = [...m.container.querySelectorAll<HTMLElement>('.pos-grant__label')].map((l) => l.firstChild?.textContent);
    const at = labels.indexOf(label('receive-stock'));
    expect(labels.slice(at, at + 5)).toEqual([...RECORDING, 'reverse-inventory-entry', 'close-daily-sheet'].map((p) => label(p as Permission)));
    expect(label('reverse-inventory-entry')).toBe('Undo own entries');
  });

  it('[08d #19 UI] ticking the first recording key ticks Undo own entries too; the save sends both', async () => {
    const { api, calls } = fakeApi(handler(answer));
    await render(api, 'R_LEAD');
    await openGroup('menu_stock');
    expect(allowed('reverse-inventory-entry')).toBe('false');
    await tick('record-waste');
    expect(allowed('reverse-inventory-entry')).toBe('true');
    expect(await saved(calls)).toEqual(['record-waste', 'reverse-inventory-entry']);
  });

  it('[08d #19 UI] the owner can untick Undo; ticking a second recording key does not tick it again', async () => {
    const { api, calls } = fakeApi(handler(answer));
    await render(api, 'R_LEAD');
    await openGroup('menu_stock');
    await tick('receive-stock');
    await untick('reverse-inventory-entry');
    expect(allowed('reverse-inventory-entry')).toBe('false');
    await tick('count-inventory');
    await tick('record-waste');
    expect(allowed('reverse-inventory-entry')).toBe('false');
    expect(await saved(calls)).toEqual(['receive-stock', 'record-waste', 'count-inventory']);
  });

  it('[08d #19 UI] unticking the recording keys never unticks Undo', async () => {
    const { api, calls } = fakeApi(handler(answer));
    await render(api, 'R_LEAD');
    await openGroup('menu_stock');
    await tick('count-inventory');
    expect(allowed('reverse-inventory-entry')).toBe('true');
    await untick('count-inventory');
    expect(allowed('reverse-inventory-entry')).toBe('true');
    expect(await saved(calls)).toEqual(['reverse-inventory-entry']);
  });
});
