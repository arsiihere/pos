import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { createManagerFixture, FIXTURE_TODAY, type ManagerFixture } from '../testing/manager-fake';
import { TodaySoFar } from './TodaySoFar';

// ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3)): Manager tools > Today so far shows the X's Riders card (05 DZ-4), as the
// Reports screen and the day report — it had none while the closed day's DR had the Riders block.

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 21, 0, 5);
let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
});
afterEach(() => m.unmount());

describe('[owner D-16] Today so far: Delivery charges', () => {
  it('its own line when the day has any; none without', async () => {
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, delivery_charge_minor: 55_000 } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const line = m.container.querySelector('[data-today-delivery-charges]')!;
    expect(line.textContent).toContain('Delivery charges');
    expect(line.textContent).toContain('550');
    m.unmount();
    m = mount();
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(m.container.querySelector('[data-today-delivery-charges]')).toBeNull();
  });
});

// 12r §11.1, DP-12 (QA R-34): what the paper says about door payments stands on the screen too
describe('[12r R-34] Today so far: door payments', () => {
  const show = async (over: object) => {
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, ...over } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    return m.container;
  };
  it('the cash given back, what proved to be there later, and who carries what was not received', async () => {
    const c = await show({
      door: { returned: { count: 2, value_minor: 368_000 }, proved_later: [{ mode_name: 'JazzCash', value_minor: 167_500 }] },
      not_received: { count: 2, value_minor: 335_000, by_charge: [{ charge: 'rider', count: 1, value_minor: 167_500 }, { charge: 'restaurant', count: 1, value_minor: 167_500 }] },
    });
    const door = [...c.querySelectorAll('[data-today-door] .dk-kv')].map((x) => x.textContent);
    expect(door).toHaveLength(2);
    expect(door[0]).toMatch(/Door payment.*2.*[-−].*3,680/);
    expect(door[1]).toMatch(/JazzCash.*1,675/);
    expect([...c.querySelectorAll('[data-not-received-by]')].map((x) => [x.getAttribute('data-not-received-by'), /1,675/.test(x.textContent!)])).toEqual([['rider', true], ['restaurant', true]]);
  });
  it('a day without them shows nothing new', async () => {
    const c = await show({});
    expect(c.querySelector('[data-today-door], [data-not-received-by]')).toBeNull();
  });
});

describe('[R3-19 (3)] Today so far: Riders', () => {
  it('each rider by name with his trips and his non-zero money lines; no card without riders', async () => {
    const riders = [{ name: 'Asad', lines: [{ key: 'billing.report.rider.cod' as const, minor: 125_000 }, { key: 'billing.report.rider.written_off' as const, minor: 12_000 }, { key: 'billing.report.rider.charged' as const, minor: 679_500, count: 3 }], trips: 2, delivered: 3, came_back: 0 }];
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, riders } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const card = m.container.querySelector('[data-today-riders]')!;
    expect(card.textContent).toContain('Riders');
    expect(card.textContent).toContain('Asad');
    expect(card.textContent).toContain('COD collected');
    expect(card.textContent).toContain('1,250');
    expect(card.textContent).toContain('120');
    expect(card.textContent).toContain('Not received, charged to him (3)'); // 12r QA R-74
    expect(card.textContent).toContain('6,795');
    m.unmount();
    m = mount();
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(m.container.querySelector('[data-today-riders]')).toBeNull();
  });
});
