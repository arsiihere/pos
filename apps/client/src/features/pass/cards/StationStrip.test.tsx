import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import type { KdsApi } from '../../kds/contracts';
import type { PointStation } from '../contracts';
import { createPassStore } from '../store';
import { StationStrip } from './StationStrip';

// 03b v1.0.8 §3.4, §3.7 (Q-44, Q-45; P2, frame 03b-C13 in Pass / PassTakeover / PassPortrait): the point's stations
// with their lanes and screen state. "No screen" only for a screenless station (HK2); "Screen offline" for a dark one;
// Lane Off / On by the KDS rule (AD-46), live from LanesSet.

const st = (station_id: string, name: string, over: Partial<PointStation> = {}): PointStation => ({
  station_id,
  name,
  lanes: { lanes_on: 1, lane_count: 1 },
  dark: false,
  ...over,
});

let m: Mounted;
afterEach(() => m?.unmount());

describe('[03b §3.4] Pass station strip', () => {
  // ⚠️ 03b v1.0.45 KR3-6 (design `Final`): one line — the red "{Station} screen is offline — cook its dishes from here" per
  // dark station, "{A}, {B}: no screen", "{C}, {D}: own screens"; lane tiles only for a station with lanes (was a tile each)
  it('[03b Q-45, ⚠️ v1.0.45 KR3-6] the offline pill, "… : no screen" only for stations[].screenless, "… : own screens"; lanes per station live from LanesSet (Q-44)', async () => {
    const store = createPassStore({ now: () => 1 });
    store.apply({
      type: 'catch_up',
      as_of_seq: 1,
      state: {
        point_view: {
          point_id: 'PT',
          orders: [],
          takeovers: [],
          stations: [
            st('K', 'Karahi'),
            st('T', 'Tandoor', { lanes: { lanes_on: 2, lane_count: 2 } }),
            st('F', 'Fryer', { screenless: false }),
            st('C', 'Cold', { screenless: true }),
            st('D', 'Grill', { dark: true }),
          ],
        },
      },
    });
    const sent: unknown[] = [];
    const api = {
      setLaneState: (p: unknown) => {
        sent.push(p);
        return Promise.resolve({ ok: true as const, data: { lanes_on: 1, lane_count: 2, capacity: 4 } });
      },
    } as unknown as KdsApi;
    m = mount();
    const show = () => m.render(<StationStrip stations={store.snapshot().view!.stations} api={api} up />);
    show();
    expect([...m.container.querySelectorAll('[data-offline]')].map((el) => el.textContent)).toEqual(['Grill screen is offline — cook its dishes from here']);
    expect(m.container.querySelector('[data-no-screen]')!.textContent).toBe('Cold: no screen');
    expect(m.container.querySelector('[data-own-screens]')!.textContent).toBe('Karahi, Tandoor, Fryer: own screens');
    expect(m.text().match(/no screen/gi)).toHaveLength(1);
    const tiles = [...m.container.querySelectorAll('.pst')];
    expect(tiles.map((el) => el.querySelector('.w')?.textContent ?? '')).toEqual(['2 of 2 lanes']);
    // Tandoor: all lanes on → Lane Off, Lane On disabled
    expect(m.button('Lane On').hasAttribute('disabled')).toBe(true);
    m.click(m.button('Lane Off'));
    await flush();
    expect(sent).toEqual([{ station_id: 'T', lanes_on: 1 }]);

    // a LanesSet from another device updates the strip
    store.apply({ type: 'event', seq: 5, event: { event_id: 'E5', event_type: 'LanesSet', schema_version: 1, payload: { station_id: 'T', lanes_on: 1, lane_count: 2 } } });
    show();
    expect(m.container.querySelectorAll('.pst')[0]!.querySelector('.w')?.textContent).toBe('1 of 2 lanes');
    expect(m.buttons().some((b) => b.textContent?.includes('Lane Off'))).toBe(false);
    expect(m.button('Lane On').hasAttribute('disabled')).toBe(false);
  });

  it('[03b §3.4] without run-pass (no api) or offline: no lane buttons / buttons off', () => {
    const stations = [st('T', 'Tandoor', { lanes: { lanes_on: 2, lane_count: 2 } })];
    m = mount();
    m.render(<StationStrip stations={stations} api={null} up />);
    expect(m.buttons()).toHaveLength(0);
    expect(m.text()).toContain('2 of 2 lanes');
    m.render(<StationStrip stations={stations} api={{} as KdsApi} up={false} />);
    expect(m.buttons().every((b) => b.hasAttribute('disabled'))).toBe(true);
  });

  it('[⚠️ 03b v1.0.45 KR3-12] Tidy at the strip\'s end only while something would move ("Tidy · 2"); one tap tidies', () => {
    m = mount();
    let tidied = 0;
    const draw = (n: number) => m.render(<StationStrip stations={[st('K', 'Karahi')]} api={null} up tidy={{ n, onTidy: () => (tidied += 1) }} />);
    draw(0);
    expect(m.container.querySelector('[data-tidy]')).toBeNull();
    draw(2);
    const tidy = m.container.querySelector<HTMLButtonElement>('.pstrip--r3 > button.pst-tidy[data-tidy]')!;
    expect(tidy.textContent).toBe('Tidy · 2');
    expect(tidy.hasAttribute('disabled')).toBe(false);
    expect(tidy.parentElement!.lastElementChild).toBe(tidy);
    m.click(tidy);
    expect(tidied).toBe(1);
  });

  // ⚠️ 03b v1.0.46 KR3-19: the takeover panel is gone; what only it offered moved to the strip — Give me more on the
  // offline station's red pill, an offline station's lanes in its lane tile
  it('[⚠️ 03b v1.0.46 KR3-19] Give me more on the red pill (run-pass only); an offline station keeps its lane tile', async () => {
    const sent: unknown[] = [];
    const api = {
      giveMeMore: (p: unknown) => {
        sent.push(p);
        return Promise.resolve({ ok: true as const, data: { pulled: null } });
      },
      setLaneState: () => Promise.resolve({ ok: true as const, data: { lanes_on: 1, lane_count: 2, capacity: 4 } }),
    } as unknown as KdsApi;
    const timers = { setTimeout: (fn: () => void, ms: number): unknown => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    const stations = [st('K', 'Karahi'), st('T', 'Tandoor', { dark: true, lanes: { lanes_on: 2, lane_count: 2 } })];
    m = mount();
    m.render(<StationStrip stations={stations} api={api} up more={{ api, timers }} />);
    const pill = m.container.querySelector<HTMLElement>('[data-offline="T"]')!;
    m.click(m.button('Give me more', pill));
    await flush();
    expect(sent).toEqual([{ station_id: 'T' }]);
    expect([...m.container.querySelectorAll('.pst .w')].map((el) => el.textContent)).toEqual(['2 of 2 lanes']);
    expect(m.buttons().some((b) => b.textContent?.includes('Lane Off'))).toBe(true);
    // no run-pass: the pill and the tile, no buttons
    m.render(<StationStrip stations={stations} api={null} up more={null} />);
    expect(m.container.querySelector('[data-offline="T"]')).not.toBeNull();
    expect(m.buttons()).toHaveLength(0);
  });
  // ⚠️ 03b v1.0.48 KQ28-1: a "Ready at once" (counter) station needs no screen — never listed as "no screen"
  it('[03b v1.0.48 KQ28-1] a ready-at-once station is not in "… : no screen"', () => {
    m = mount();
    m.render(<StationStrip stations={[st('K', 'Karahi', { screenless: true }), st('C', 'Counter', { screenless: true, ready_at_once: true })]} api={null} up />);
    expect(m.container.querySelector('[data-no-screen]')?.textContent).toBe('Karahi: no screen');
  });

});
