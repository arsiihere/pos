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

describe('[R3-19 (3)] Today so far: Riders', () => {
  it('each rider by name with his trips and his non-zero money lines; no card without riders', async () => {
    const riders = [{ name: 'Asad', lines: [{ key: 'billing.report.rider.cod' as const, minor: 125_000 }, { key: 'billing.report.rider.written_off' as const, minor: 12_000 }], trips: 2, delivered: 3, came_back: 0 }];
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, riders } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const card = m.container.querySelector('[data-today-riders]')!;
    expect(card.textContent).toContain('Riders');
    expect(card.textContent).toContain('Asad');
    expect(card.textContent).toContain('COD collected');
    expect(card.textContent).toContain('1,250');
    expect(card.textContent).toContain('120');
    m.unmount();
    m = mount();
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(m.container.querySelector('[data-today-riders]')).toBeNull();
  });
});
