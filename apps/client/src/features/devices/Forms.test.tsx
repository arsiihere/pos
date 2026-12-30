import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { screensOffered } from '@pos/domain';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import { createStaffApi } from '../staff/api';
import { createDevicesApi, type DeviceRow, type PendingRequest } from './api';
import { ApproveForm, defaultsFor } from './ApproveForm';
import { DeviceList } from './DeviceList';
import { EditForm } from './EditForm';
import { ShellContext } from '../staff/shell/hooks';

// 05a §6.3 (approve form, defaults by hint), §6.4 (edit form, CONFIG_STALE, DEVICE_ACCESS_SELF), §3.6 (screens per
// hardware), §8; task 32. The hub side is not built: a fetch stub at the api boundary answers the spec'd shapes.

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => m.unmount());

interface Sent {
  url: string;
  payload: Record<string, unknown>;
}

function setup(commandReply: () => Response = () => reply(200, { data: { result: { device_id: 'D9', profile_version: 2 } } })) {
  const sent: Sent[] = [];
  const staff = createStaffApi({
    device: { token: 'DEV', id: 'D1', type: 'tablet' },
    meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
    fetch: async (url, init) => {
      if (url === '/queries/branch-config')
        return reply(200, { data: { snapshot: { points: [{ point_id: 'P1', name: 'Grill pass' }], stations: [{ station_id: 'K1', name: 'Grill' }] } } });
      if (url.startsWith('/commands/')) {
        sent.push({ url, payload: (JSON.parse(String(init?.body)) as { payload: Record<string, unknown> }).payload });
        return commandReply();
      }
      return reply(404, { error: { code: 'ROUTE_NOT_FOUND' } });
    },
    onSignedOut: () => {},
  });
  return { api: createDevicesApi(staff), sent };
}

const STAFF = [{ staff_id: 'S1', display_name: 'Ali' }, { staff_id: 'S2', display_name: 'Bilal' }];
const type = (el: Element | null, value: string) => {
  if (el === null) throw new Error('no field');
  const input = el as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const field = (name: string) => m.container.querySelector(`[data-field="${name}"] input, [data-field="${name}"] select`);
const screensChecked = () => [...m.container.querySelectorAll<HTMLInputElement>('[data-field="screens"] input')].filter((i) => i.checked).map((i) => i.parentElement?.textContent);
const req = (hint: PendingRequest['hardware_hint']): PendingRequest => ({ request_id: 'R1', device_name: 'Counter 2', hardware_hint: hint, created_at: 1 });

describe('[05a §6.3] form defaults by hint', () => {
  it('[05a §6.3] defaultsFor: phone, kiosk or none, tablet', () => {
    expect(defaultsFor('phone')).toMatchObject({ access: 'listed', screens: ['dine_in'] });
    expect(defaultsFor('cashier_kiosk')).toMatchObject({ access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] });
    expect(defaultsFor(null)).toMatchObject({ access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] });
    expect(defaultsFor('tablet')).toMatchObject({ access: 'everyone', screens: ['dine_in', 'manager'] });
  });

  it('[05a §6.3] a phone request opens as listed with Dine-in ticked, a tablet as everyone with Dine-in and Manager', async () => {
    const { api } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('phone')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.container.querySelector('[data-field="people"]')).not.toBeNull();
    expect(screensChecked()).toEqual(['Dine in']);
    m.render(<ApproveForm key="t" api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.container.querySelector('[data-field="people"]')).toBeNull();
    expect(screensChecked()).toEqual(['Dine in', 'Manager tools']);
  });

  it('[14 P-43] Suppliers is offered only for a device with its own people, and its tick goes with them', async () => {
    const { api } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    const box = () => [...m.container.querySelectorAll<HTMLLabelElement>('[data-field="screens"] label')].find((l) => l.textContent === 'Suppliers');
    const access = async (at: number) => {
      m.container.querySelectorAll<HTMLInputElement>('[name="dv-access"]')[at]!.click();
      await flush();
    };
    expect(box()).toBeUndefined();
    await access(1);
    box()!.click();
    await flush();
    expect(screensChecked()).toContain('Suppliers');
    await access(0);
    await access(1);
    expect(screensChecked()).not.toContain('Suppliers');
  });

  it('[05a §3.6] a phone is not offered Cashier; a kiosk is', async () => {
    const { api } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('phone')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    const offered = [...m.container.querySelectorAll('[data-field="screens"] label')].map((l) => l.textContent);
    expect(offered).toEqual(screensOffered('phone').map((s) => ({ dine_in: 'Dine in', takeaway: 'Takeaway', parking: 'Parking', cashier: 'Cash desk', pass: 'Pass', manager: 'Manager tools', inventory: 'Inventory', delivery: 'Delivery', suppliers: 'Suppliers' })[s])); // 12 S-1: delivery is never offered on a phone
    expect(offered).not.toContain('Cash desk');
    m.render(<ApproveForm key="k" api={api} people={STAFF} request={req('cashier_kiosk')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.text()).toContain('Cash desk');
  });
});

describe('[05a v1.0.12 OT-1, test 54] the "Order taker tablet" preset', () => {
  it('[05a 54] the preset fills hardware tablet, access everyone, screens Dine in only — and sends it so; the plain tablet still fills Dine in + Manager', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(screensChecked()).toEqual(['Dine in', 'Manager tools']);
    const hw = field('hardware') as HTMLSelectElement;
    expect([...hw.options].map((o) => o.textContent)).toContain('Order taker tablet');
    act(() => {
      hw.value = 'order_taker';
      hw.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screensChecked()).toEqual(['Dine in']);
    expect(m.container.querySelector('[data-field="people"]')).toBeNull();
    type(field('code'), '4821');
    m.click(m.button('Approve', m.container.querySelector('.dv__acts') ?? undefined));
    await flush();
    expect(sent[0]?.payload).toMatchObject({ device_type: 'tablet', access: 'everyone', screens: ['dine_in'] });
    // back to the plain tablet: its own default again
    act(() => {
      hw.value = 'tablet';
      hw.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screensChecked()).toEqual(['Dine in', 'Manager tools']);
  });
});

describe('[05a §6.3] the display code is always typed', () => {
  it('[05a §6.3] the code field is empty when the request is known (r fills the request, not the code), and Approve waits for it', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect((field('code') as HTMLInputElement).value).toBe('');
    expect(m.button('Approve', m.container.querySelector(".dv__acts") ?? undefined).hasAttribute('disabled')).toBe(true);
    type(field('code'), '4821');
    m.click(m.button('Approve', m.container.querySelector(".dv__acts") ?? undefined));
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/commands/approve-pairing-request');
    expect(sent[0]?.payload).toEqual({
      request_id: 'R1',
      display_code: '4821',
      device_type: 'tablet',
      device_name: 'Counter 2',
      access: 'everyone',
      screens: ['dine_in', 'manager'],
    });
  });
});

describe('[05a §6.3 step 3] pass ⇔ point', () => {
  it('[05a §6.3] ticking Pass shows the point picker and Approve waits for one; the point is sent only with Pass', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.container.querySelector('[data-field="point"]')).toBeNull();
    const pass = [...m.container.querySelectorAll<HTMLInputElement>('[data-field="screens"] input')].find((i) => i.parentElement?.textContent === 'Pass');
    m.click(pass);
    expect(m.container.querySelector('[data-field="point"]')).not.toBeNull();
    type(field('code'), '1');
    const approve = () => m.button('Approve', m.container.querySelector(".dv__acts") ?? undefined);
    expect(approve().hasAttribute('disabled')).toBe(true);
    const sel = field('point') as HTMLSelectElement;
    act(() => {
      sel.value = 'P1';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    m.click(approve());
    await flush();
    expect(sent[0]?.payload).toMatchObject({ screens: ['dine_in', 'manager', 'pass'], point_id: 'P1' });
  });

  it('[05a §6.3] unticking Pass drops the point', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('tablet')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    const pass = [...m.container.querySelectorAll<HTMLInputElement>('[data-field="screens"] input')].find((i) => i.parentElement?.textContent === 'Pass');
    m.click(pass);
    m.click(pass);
    type(field('code'), '1');
    m.click(m.button('Approve', m.container.querySelector(".dv__acts") ?? undefined));
    await flush();
    expect(sent[0]?.payload).not.toHaveProperty('point_id');
  });
});

describe('[05a §6.3] kds', () => {
  it('[05a §6.3] a kds request sends station_id and nothing about access or screens', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('kds')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.container.querySelector('[data-field="screens"]')).toBeNull();
    type(field('code'), '77');
    const sel = field('station') as HTMLSelectElement;
    act(() => {
      sel.value = 'K1';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    m.click(m.button('Approve', m.container.querySelector(".dv__acts") ?? undefined));
    await flush();
    expect(sent[0]?.payload).toEqual({ request_id: 'R1', display_code: '77', device_type: 'kds', device_name: 'Counter 2', station_id: 'K1' });
  });
});

const device = (over: Partial<DeviceRow> = {}): DeviceRow => ({
  device_id: 'D5',
  device_name: 'Front tablet',
  device_type: 'tablet',
  revoked_at: null,
  access: 'listed',
  people: [{ staff_id: 'S1', display_name: 'Ali' }],
  screens: ['dine_in'],
  point_id: null,
  profile_version: 3,
  needs_review: false,
  ...over,
});

describe('[05a §6.4] edit form', () => {
  it('[05a §6.4] opens on the current profile and sends expected_version', async () => {
    const { api, sent } = setup();
    m.render(<EditForm api={api} people={STAFF} device={device()} onDone={() => {}} onCancel={() => {}} onReload={() => {}} />);
    await flush();
    expect(screensChecked()).toEqual(['Dine in']);
    m.click(m.button('Save'));
    await flush();
    expect(sent[0]?.url).toBe('/commands/set-device-profile');
    expect(sent[0]?.payload).toEqual({
      device_id: 'D5',
      expected_version: 3,
      device_name: 'Front tablet',
      access: 'listed',
      staff_ids: ['S1'],
      screens: ['dine_in'],
    });
  });

  it('[05a §6.4] 409 CONFIG_STALE shows "Changed elsewhere" with Reload, keeps what was typed, and disables Save', async () => {
    const { api } = setup(() => reply(409, { error: { code: 'CONFIG_STALE', details: { device_id: 'D5', profile_version: 4 } } }));
    let reloaded = 0;
    m.render(<EditForm api={api} people={STAFF} device={device()} onDone={() => {}} onCancel={() => {}} onReload={() => void (reloaded += 1)} />);
    await flush();
    type(field('name'), 'Renamed');
    m.click(m.button('Save'));
    await flush();
    expect(m.text()).toContain('Changed elsewhere');
    expect((field('name') as HTMLInputElement).value).toBe('Renamed');
    expect(m.button('Save').hasAttribute('disabled')).toBe(true);
    m.click(m.button('Reload'));
    expect(reloaded).toBe(1);
  });

  it('[05a §6.4 M-6] 422 DEVICE_ACCESS_SELF says "You would lose access on this device"', async () => {
    const { api } = setup(() => reply(422, { error: { code: 'DEVICE_ACCESS_SELF', details: { device_id: 'D5' } } }));
    m.render(<EditForm api={api} people={STAFF} device={device()} onDone={() => {}} onCancel={() => {}} onReload={() => {}} />);
    await flush();
    m.click(m.button('Save'));
    await flush();
    expect(m.text()).toContain('You would lose access on this device');
  });
});

describe('[05a v1.0.2 G-e] the hub derives the clear: no point_id without Pass, no staff_ids on everyone', () => {
  it('[05a G-e] removing Pass sends screens without pass and no point_id', async () => {
    const { api, sent } = setup();
    m.render(<EditForm api={api} people={STAFF} device={device({ access: 'everyone', people: [], screens: ['dine_in', 'pass'], point_id: 'P1' })} onDone={() => {}} onCancel={() => {}} onReload={() => {}} />);
    await flush();
    const pass = [...m.container.querySelectorAll<HTMLInputElement>('[data-field="screens"] input')].find((i) => i.parentElement?.textContent === 'Pass');
    m.click(pass);
    m.click(m.button('Save'));
    await flush();
    expect(sent[0]?.payload).toMatchObject({ screens: ['dine_in'] });
    expect(sent[0]?.payload).not.toHaveProperty('point_id');
  });

  it('[05a G-e] switching to everyone sends access and no staff_ids', async () => {
    const { api, sent } = setup();
    m.render(<EditForm api={api} people={STAFF} device={device()} onDone={() => {}} onCancel={() => {}} onReload={() => {}} />);
    await flush();
    m.click(m.container.querySelector('input[name="dv-access"]'));
    m.click(m.button('Save'));
    await flush();
    expect(sent[0]?.payload).toMatchObject({ access: 'everyone' });
    expect(sent[0]?.payload).not.toHaveProperty('staff_ids');
  });
});

describe('[05a v1.0.2 G-f] the picker reads the devices reply, not the roster', () => {
  it('[05a G-f] the people list is the whole directory from `staff`', async () => {
    const { api } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('phone')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect([...m.container.querySelectorAll('[data-field="people"] label')].map((l) => l.textContent)).toEqual(['Ali', 'Bilal']);
  });
  it('[05a G-f] createDevicesApi has no roster read', () => {
    expect('people' in setup().api).toBe(false);
  });
});

describe('[05a §6.3] name suggestion', () => {
  // ⚠️ Changed by 05a v1.0.14 (HA-9, QA28 #6): the next free number, "Counter 1" on a fresh hub (was a fixed "Counter 2")
  it('[05a §6.3] [05a v1.0.14 HA-9] a request with no name gets the next free "Counter N" for a kiosk and "Ali\'s phone" once Ali is picked', async () => {
    const { api } = setup();
    const unnamed = (hint: PendingRequest['hardware_hint']): PendingRequest => ({ ...req(hint), device_name: '' });
    m.render(<ApproveForm api={api} people={STAFF} request={unnamed('cashier_kiosk')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect((field('name') as HTMLInputElement).value).toBe('Counter 1');
    m.render(<ApproveForm key="c2" api={api} people={STAFF} existingNames={['Hub console', 'Counter 1']} request={unnamed('cashier_kiosk')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect((field('name') as HTMLInputElement).value).toBe('Counter 2');
    m.render(<ApproveForm key="p" api={api} people={STAFF} request={unnamed('phone')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    m.click(m.container.querySelector('[data-field="people"] input'));
    expect((field('name') as HTMLInputElement).value).toBe("Ali's phone");
  });
});

describe('[05a v1.0.14 HA-10] (QA28 #7) switching the type keeps the choices', () => {
  it('[05a v1.0.14 HA-10] a kiosk form with Dine in added, switched to a phone, keeps it, drops Cash desk and says so', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('cashier_kiosk')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    const dineIn = [...m.container.querySelectorAll<HTMLInputElement>('[data-field="screens"] input')].find((i) => i.parentElement?.textContent === 'Dine in')!;
    m.click(dineIn);
    const hw = field('hardware') as HTMLSelectElement;
    act(() => {
      hw.value = 'phone';
      hw.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screensChecked()).toEqual(['Dine in', 'Takeaway', 'Manager tools']);
    expect(m.container.querySelector('[data-kind-note]')?.textContent).toBe('Cash desk is not offered on a phone — taken off.');
    type(field('code'), '4821');
    m.click(m.button('Approve', m.container.querySelector('.dv__acts') ?? undefined));
    await flush();
    expect(sent[0]?.payload).toMatchObject({ device_type: 'phone', access: 'everyone', screens: ['takeaway', 'manager', 'dine_in'] });
  });

  it('[05a §6.3] an untouched form still takes the new type\'s defaults, with no note', async () => {
    const { api } = setup();
    m.render(<ApproveForm api={api} people={STAFF} request={req('cashier_kiosk')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    const hw = field('hardware') as HTMLSelectElement;
    act(() => {
      hw.value = 'tablet';
      hw.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screensChecked()).toEqual(['Dine in', 'Manager tools']);
    expect(m.container.querySelector('[data-kind-note]')).toBeNull();
  });
});

describe('[05a §8] the list opens the forms', () => {
  it('[05a §8] Approve on a Waiting row opens the approve form with an empty code; Edit is not offered on a kds row', async () => {
    const { api } = setup();
    const staff = createStaffApi({
      device: { token: 'DEV', id: 'D1', type: 'tablet' },
      meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
      fetch: async (url) =>
        url === '/queries/devices'
          ? reply(200, { data: { devices: [device(), device({ device_id: 'K', device_name: 'Grill', device_type: 'kds', access: null, screens: [] })], pending_requests: [req('tablet')], admin_warning: null, staff: STAFF } })
          : reply(404, { error: { code: 'ROUTE_NOT_FOUND' } }),
      onSignedOut: () => {},
    });
    void api;
    m.render(<DeviceList api={createDevicesApi(staff)} />);
    await flush();
    expect(m.container.querySelector('[data-device="K"] button')).toBeNull();
    m.click(m.button('Approve', m.container.querySelector('[data-request="R1"]') ?? undefined));
    await flush();
    expect((field('code') as HTMLInputElement).value).toBe('');
  });
});

describe('[05a §8, row 32] #/devices?r=<request_id>: the QR fills the request, never the code', () => {
  const listApi = () =>
    createDevicesApi(
      createStaffApi({
        device: { token: 'DEV', id: 'D1', type: 'tablet' },
        meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
        fetch: async (url) =>
          url === '/queries/devices' ? reply(200, { data: { devices: [], pending_requests: [req('tablet')], admin_warning: null, staff: STAFF } }) : reply(404, { error: { code: 'ROUTE_NOT_FOUND' } }),
        onSignedOut: () => {},
      }),
    );
  it('[05a §8] a known r opens the approve form for that request with the code field empty', async () => {
    m.render(<DeviceList api={listApi()} openRequestId="R1" />);
    await flush();
    expect(m.container.querySelector('[data-field="code"]')).not.toBeNull();
    expect((field('code') as HTMLInputElement).value).toBe('');
    expect((field('name') as HTMLInputElement).value).toBe('Counter 2');
  });
  it('[05a §8] an unknown r shows just the list', async () => {
    m.render(<DeviceList api={listApi()} openRequestId="NOPE" />);
    await flush();
    expect(m.container.querySelector('[data-field="code"]')).toBeNull();
    expect(m.text()).toContain('Waiting');
  });
});

describe('[05a K-2, §8] #/devices?edit=<device_id>: opens the edit form for that non-kds row', () => {
  const dev = (id: string, type: 'tablet' | 'kds', over: Record<string, unknown> = {}) => ({
    device_id: id, device_name: `Dev ${id}`, device_type: type, revoked_at: null,
    access: type === 'kds' ? null : 'everyone', people: [], screens: type === 'kds' ? [] : ['dine_in'], point_id: null, profile_version: 1, needs_review: false, ...over,
  });
  const api = () =>
    createDevicesApi(
      createStaffApi({
        device: { token: 'DEV', id: 'D1', type: 'tablet' },
        meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
        fetch: async (url) =>
          url === '/queries/devices'
            ? reply(200, { data: { devices: [dev('T1', 'tablet'), dev('K1', 'kds'), dev('T2', 'tablet', { revoked_at: 5 })], pending_requests: [], admin_warning: null, staff: STAFF } })
            : reply(404, { error: { code: 'ROUTE_NOT_FOUND' } }),
        onSignedOut: () => {},
      }),
    );
  it('a known non-kds id opens its edit form', async () => {
    m.render(<DeviceList api={api()} openEditId="T1" />);
    await flush();
    expect((field('name') as HTMLInputElement).value).toBe('Dev T1');
  });
  it('an unknown, kitchen or removed id shows just the list', async () => {
    for (const id of ['NOPE', 'K1', 'T2']) {
      m.render(<DeviceList api={api()} openEditId={id} />);
      await flush();
      expect(m.container.querySelector('[data-field="name"]'), id).toBeNull();
      expect(m.text()).toContain('Dev T1');
    }
  });
});

describe('[12r v0.9 RP-2, A-1] a rider phone', () => {
  const APP_ON = { config: { subscribe: () => () => {}, snapshot: () => ({ delivery: { rider_app_enabled: true } }) } } as never;
  const kinds = () => [...(field('hardware') as HTMLSelectElement).options].map((o) => o.value);

  it('[12r v0.12 SW-3] the kind "rider" is offered only with the rider app on; a rider request keeps its own kind', async () => {
    const { api } = setup();
    const form = (key: string, hint: 'phone' | 'rider') => <ApproveForm key={key} api={api} people={RIDERS} request={req(hint)} onDone={() => {}} onCancel={() => {}} />;
    m.render(form('off', 'phone'));
    await flush();
    expect(kinds()).not.toContain('rider');
    m.render(form('own', 'rider'));
    await flush();
    expect(kinds()).toContain('rider');
    m.render(<ShellContext.Provider value={APP_ON}>{form('on', 'phone')}</ShellContext.Provider>);
    await flush();
    expect(kinds()).toContain('rider');
  });

  const RIDERS = [{ ...STAFF[0]!, may_ride: true }, { ...STAFF[1]!, may_ride: false }, { staff_id: 'S3', display_name: 'Chand', may_ride: false }];
  const names = () => [...m.container.querySelectorAll('[data-field="people"] label')].map((l) => l.textContent);

  it('approve: a rider request asks for people only, waits for one, names the phone after him and sends no screens', async () => {
    const { api, sent } = setup();
    m.render(<ApproveForm api={api} people={RIDERS} request={{ ...req('rider'), device_name: ' ' }} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect((field('hardware') as HTMLSelectElement).value).toBe('rider');
    expect(m.container.querySelector('[data-field="screens"]')).toBeNull();
    expect(m.container.querySelector('[name="dv-access"]')).toBeNull();
    expect(names()).toEqual(['Ali']); // 05a v1.0.20
    type(field('code'), '4821');
    const approve = () => m.button('Approve', m.container.querySelector('.dv__acts') ?? undefined);
    expect(approve().hasAttribute('disabled')).toBe(true);
    act(() => m.container.querySelector<HTMLInputElement>('[data-field="people"] input')!.click());
    expect((field('name') as HTMLInputElement).value).toBe("Ali's rider phone");
    m.click(approve());
    await flush();
    expect(sent[0]?.payload).toEqual({ request_id: 'R1', display_code: '4821', device_type: 'rider', device_name: "Ali's rider phone", access: 'listed', staff_ids: ['S1'] });
  });

  it('[05a v1.0.21] a request that is not from the rider app is refused in words', async () => {
    const { api } = setup(() => reply(422, { error: { code: 'RIDER_APP_REQUIRED', details: {} } }));
    m.render(<ApproveForm api={api} people={RIDERS} request={{ ...req('rider'), device_name: ' ' }} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    type(field('code'), '4821');
    act(() => m.container.querySelector<HTMLInputElement>('[data-field="people"] input')!.click());
    m.click(m.button('Approve', m.container.querySelector('.dv__acts') ?? undefined));
    await flush();
    expect(m.text()).toContain('This code is not from the rider app.');
  });

  it('edit: name and people only; a person who is not a rider is said in words', async () => {
    const { api, sent } = setup(() => reply(422, { error: { code: 'RIDER_INVALID', details: { rider_staff_id: 'S2' } } }));
    const device: DeviceRow = { device_id: 'D9', device_name: 'Bike 1', device_type: 'rider', revoked_at: null, access: 'listed', people: [STAFF[1]!], screens: [], point_id: null, profile_version: 3, needs_review: false };
    m.render(<EditForm api={api} device={device} people={RIDERS} onDone={() => {}} onCancel={() => {}} onReload={() => {}} />);
    await flush();
    expect(m.container.querySelector('[data-field="screens"]')).toBeNull();
    expect(names()).toEqual(['Ali', 'Bilal']); // Ali may ride; Bilal, who no longer may, is on it already
    act(() => m.container.querySelectorAll<HTMLInputElement>('[data-field="people"] input')[0]!.click());
    m.click(m.button('Save'));
    await flush();
    expect(sent[0]?.payload).toEqual({ device_id: 'D9', expected_version: 3, device_name: 'Bike 1', access: 'listed', staff_ids: ['S2', 'S1'] });
    expect(m.text()).toContain('is not a rider');
  });

  it('[05a v1.0.20] a person picked for a phone who may not ride is dropped when the kind turns to rider; nobody rides → the form says so', async () => {
    const { api } = setup();
    m.render(
      <ShellContext.Provider value={APP_ON}>
        <ApproveForm api={api} people={RIDERS} request={req('phone')} onDone={() => {}} onCancel={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    act(() => m.container.querySelectorAll<HTMLInputElement>('[data-field="people"] input')[1]!.click()); // Bilal
    const hw = field('hardware') as HTMLSelectElement;
    act(() => {
      hw.value = 'rider';
      hw.dispatchEvent(new Event('change', { bubbles: true }));
    });
    type(field('code'), '4821');
    expect(m.button('Approve', m.container.querySelector('.dv__acts') ?? undefined).hasAttribute('disabled')).toBe(true);
    m.render(<ApproveForm key="none" api={api} people={STAFF} request={req('rider')} onDone={() => {}} onCancel={() => {}} />);
    await flush();
    expect(m.text()).toContain('No one here has the Rider role yet');
  });
});
