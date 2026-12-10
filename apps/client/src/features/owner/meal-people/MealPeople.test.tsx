import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import todo08c from '../../../../../../docs/design/handoff/08c/urdu-todo.md?raw';
import { en, fill } from '../../../i18n/en';
import { setLanguage, t } from '../../../i18n';
import { ur } from '../../../i18n/ur';
import { matchOwnerRoute } from '../../../app/router';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, json, mount, ok, setValue, type Call, type Mounted } from '../test-api';
import { MealPeopleView } from './MealPeopleView';

// 08 v1.4 Part C §8 item 3, §6.8, C11a: Settings → Meal people (owner only). The cloud routes are w2's; the API is
// mocked here as the other owner views do.
let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});

afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const ABBU = { meal_person_id: 'MP1', name: 'Abbu', phone: '+923001234567', archived: false };
const CHACHA = { meal_person_id: 'MP2', name: 'Chacha', phone: '03211234567', archived: true };
const AMMI = { meal_person_id: 'MP3', name: 'Ammi', phone: '03331234567', archived: false };

async function render(handler: (call: Call, list: unknown[]) => Response | undefined = () => undefined, list: unknown[] = [CHACHA, ABBU, AMMI]) {
  const { api, calls } = fakeApi((call: Call) => {
    const answer = handler(call, list);
    if (answer !== undefined) return answer;
    if (call.method === 'GET' && call.url === '/v1/admin/meal-people') return ok({ meal_people: list });
    if (call.method === 'POST' && call.url === '/v1/admin/meal-people') {
      return json(201, { data: { meal_person: { meal_person_id: 'MP9', archived: false, ...(call.body as object) } } });
    }
    if (call.method === 'PATCH') {
      const found = list.find((p) => call.url.endsWith(`/${(p as { meal_person_id: string }).meal_person_id}`)) as object;
      return ok({ meal_person: { ...found, ...(call.body as object) } });
    }
    throw new Error(`unexpected ${call.method} ${call.url}`);
  });
  await m.render(
    <GuardProvider>
      <MealPeopleView api={api} />
    </GuardProvider>,
  );
  return calls;
}

const rows = () => [...m.container.querySelectorAll<HTMLElement>('[data-meal-person-id]')];
const row = (id: string) => m.container.querySelector<HTMLElement>(`[data-meal-person-id="${id}"]`)!;
const dialog = () => m.container.querySelector<HTMLElement>('[role="dialog"]')!;
const input = (name: string) => dialog().querySelector<HTMLInputElement>(`input[name="${name}"]`);

describe('[08c §8 item 3] owner app — Meal people', () => {
  it('[08c #34] the list shows active people first, then archived; each shows its phone; the privacy note is on the page', async () => {
    const calls = await render();
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/v1/admin/meal-people' });
    expect(rows().map((r) => r.getAttribute('data-meal-person-id'))).toEqual(['MP1', 'MP3', 'MP2']);
    expect(row('MP1').textContent).toContain('+923001234567');
    expect(row('MP2').classList.contains('is-muted')).toBe(true);
    expect(row('MP2').textContent).toContain(t('owner.common.archived'));
    expect(en['meal_people.privacy']).toBe("Phone numbers stay in your account; they are not sent to the restaurant's devices");
    expect(m.container.textContent).toContain(t('meal_people.privacy'));
  });

  it('[08c #34] add: name + phone are POSTed with an Idempotency-Key; the list is read again', async () => {
    const calls = await render();
    await click(button(m.container, t('meal_people.add')));
    expect(dialog().textContent).toContain(t('meal_people.privacy'));
    setValue(input('name'), '  Bhai ');
    setValue(input('phone'), '0300 123-4567');
    await click(button(dialog(), t('meal_people.add')));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/v1/admin/meal-people');
    expect(post.body).toEqual({ name: 'Bhai', phone: '0300 123-4567' });
    expect(post.key).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(m.container.querySelector('[role="dialog"]')).toBeNull();
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  it('[08c #34] edit: only the changed fields are PATCHed, with an Idempotency-Key (§6.8: PATCH is withIdempotency too)', async () => {
    const calls = await render();
    await click(button(row('MP1'), t('owner.common.edit')));
    expect(input('name')!.value).toBe('Abbu');
    expect(input('phone')!.value).toBe('+923001234567');
    setValue(input('phone'), '+923009999999');
    await click(button(dialog(), t('meal_people.save')));
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url).toBe('/v1/admin/meal-people/MP1');
    expect(patch.body).toEqual({ phone: '+923009999999' });
    expect(patch.key).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('[08c #34] archive asks first, then PATCHes archived: true; an archived person is restored with archived: false', async () => {
    const calls = await render();
    await click(button(row('MP1'), t('owner.common.archive')));
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
    expect(dialog().textContent).toContain(t('meal_people.archive_body'));
    await click(button(dialog(), fill(t('archive.archive_name'), { name: 'Abbu' })));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.url, c.body])).toEqual([['/v1/admin/meal-people/MP1', { archived: true }]]);

    await click(button(row('MP2'), t('owner.common.restore')));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.url, c.body])[1]).toEqual(['/v1/admin/meal-people/MP2', { archived: false }]);
    // §6.8: every PATCH carries its own Idempotency-Key
    const keys = calls.filter((c) => c.method === 'PATCH').map((c) => c.key);
    for (const key of keys) expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(new Set(keys).size).toBe(2);
  });

  it('[08c §6.8] a 400 on path phone shows the phone message under the phone box and keeps the dialog', async () => {
    const calls = await render((call) =>
      call.method === 'POST' ? fail(400, 'VALIDATION_FAILED', { issues: [{ path: 'phone', message: 'a phone number of 7–19 digits, an optional leading +' }] }) : undefined,
    );
    await click(button(m.container, t('meal_people.add')));
    setValue(input('name'), 'Bhai');
    setValue(input('phone'), '12');
    await click(button(dialog(), t('meal_people.add')));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    const phoneField = input('phone')!.closest('.pos-field')!;
    expect(phoneField.classList.contains('pos-field--error')).toBe(true);
    expect(phoneField.textContent).toContain(t('meal_people.phone_invalid'));
    expect(input('name')!.closest('.pos-field')!.classList.contains('pos-field--error')).toBe(false);
  });

  it('[08c §6.8] a 400 on path name shows the name message', async () => {
    await render((call) => (call.method === 'POST' ? fail(400, 'VALIDATION_FAILED', { issues: [{ path: 'name', message: 'Too big' }] }) : undefined));
    await click(button(m.container, t('meal_people.add')));
    setValue(input('name'), 'x'.repeat(61));
    setValue(input('phone'), '03001234567');
    await click(button(dialog(), t('meal_people.add')));
    expect(input('name')!.closest('.pos-field')!.textContent).toContain(t('meal_people.name_invalid'));
  });

  it('[08c §6.8] an empty name or phone is refused before sending', async () => {
    const calls = await render();
    await click(button(m.container, t('meal_people.add')));
    await click(button(dialog(), t('meal_people.add')));
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(input('name')!.closest('.pos-field')!.textContent).toContain(t('meal_people.name_invalid'));
    expect(input('phone')!.closest('.pos-field')!.textContent).toContain(t('meal_people.phone_invalid'));
  });

  it('[08c §6.8] edit answered 404 MEAL_PERSON_NOT_FOUND: the "page is refreshed" text shows and the list is read again', async () => {
    const calls = await render((call) =>
      call.method === 'PATCH' ? fail(404, 'MEAL_PERSON_NOT_FOUND', { meal_person_id: 'MP1' }) : undefined,
    );
    await click(button(row('MP1'), t('owner.common.edit')));
    setValue(input('name'), 'Abbu ji');
    await click(button(dialog(), t('meal_people.save')));
    expect(m.container.textContent).toContain(t('errors.NOT_FOUND_stale'));
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  it('[08c §6.8] 403 tenant_wide_write shows the permission text', async () => {
    await render((call) => (call.method === 'POST' ? fail(403, 'PERMISSION_DENIED', { reason: 'tenant_wide_write' }) : undefined));
    await click(button(m.container, t('meal_people.add')));
    setValue(input('name'), 'Bhai');
    setValue(input('phone'), '03001234567');
    await click(button(dialog(), t('meal_people.add')));
    expect(dialog().textContent).toContain(t('errors.PERMISSION_DENIED'));
  });

  it('[08c §8 item 3] #/meal-people is an owner route (no branch needed)', () => {
    expect(matchOwnerRoute('/meal-people')).toEqual({ name: 'meal_people' });
  });

  it('[08c §8] an empty list says so', async () => {
    await render(undefined, []);
    expect(m.container.textContent).toContain(t('meal_people.empty'));
    expect(m.container.textContent).toContain(t('meal_people.privacy'));
  });

  it('[08c #34] every Meal people key is in ur.ts (draft) and on the 08c Urdu to-do list; Urdu page shows the Urdu note', async () => {
    const ours = Object.keys(en).filter((k) => k.startsWith('meal_people.') || k === 'owner.nav.meal_people') as (keyof typeof en)[];
    expect(ours.length).toBeGreaterThan(10);
    for (const key of ours) {
      expect(ur[key], key).toBeTruthy();
      expect(todo08c.includes(`| \`${key}\` |`), key).toBe(true);
    }
    setLanguage('ur');
    await render();
    expect(m.container.textContent).toContain(ur['meal_people.privacy']);
  });
});
