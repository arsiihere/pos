import { describe, expect, it } from 'vitest';
import { BUZZ_DEFAULTS, BUZZ_EVERY_MS, BUZZ_MS, buzzSettingsOf, createBuzz } from './buzz';
import { motionOf } from './motion';

// ⚠️ 03b v1.0.46 KR3-20: one 150 ms buzz (and an optional short sound) when something BECOMES late; both branch settings
// (vibrate on, sound off by default); the tablet app's vibrator first, else navigator.vibrate; never on a first view.

function rig(o: { native?: 'ok' | 'no' | 'none'; web?: boolean } = {}) {
  let now = 10_000;
  const calls: string[] = [];
  const buzz = createBuzz({
    now: () => now,
    native: () =>
      o.native === undefined || o.native === 'none'
        ? null
        : {
            vibrate: (a: { ms: number }) => {
              calls.push(`native:${a.ms}`);
              return Promise.resolve(o.native === 'ok');
            },
          },
    webVibrate: () => (o.web === false ? null : (ms: number) => (calls.push(`web:${ms}`), true)),
    sound: () => calls.push('sound'),
  });
  return { buzz, calls, tick: (ms: number) => (now += ms) };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('[03b v1.0.46 KR3-20] the Pass buzz', () => {
  it('the settings: vibrate on, sound off by default; the branch keys override; odd values → the default', () => {
    expect(BUZZ_DEFAULTS).toEqual({ vibrate: true, sound: false });
    expect(buzzSettingsOf(undefined)).toEqual({ vibrate: true, sound: false });
    expect(buzzSettingsOf({ pass_vibrate: false, pass_sound: true })).toEqual({ vibrate: false, sound: true });
    expect(buzzSettingsOf({ pass_vibrate: 'yes', pass_sound: 1 })).toEqual({ vibrate: true, sound: false });
  });

  it('the tablet app: ONE native buzz of 150 ms; several in the same second → one', async () => {
    const r = rig({ native: 'ok' });
    r.buzz.late(2, BUZZ_DEFAULTS);
    r.buzz.late(1, BUZZ_DEFAULTS);
    await flush();
    expect(BUZZ_MS).toBe(150);
    expect(r.calls).toEqual(['native:150']);
    r.tick(BUZZ_EVERY_MS);
    r.buzz.late(1, BUZZ_DEFAULTS);
    await flush();
    expect(r.calls).toEqual(['native:150', 'native:150']);
  });

  it('a browser: navigator.vibrate(150); an app without the method (false) falls back to it; none → nothing', async () => {
    const web = rig({ native: 'none' });
    web.buzz.late(1, BUZZ_DEFAULTS);
    expect(web.calls).toEqual(['web:150']);
    const old = rig({ native: 'no' });
    old.buzz.late(1, BUZZ_DEFAULTS);
    await flush();
    expect(old.calls).toEqual(['native:150', 'web:150']);
    const none = rig({ native: 'none', web: false });
    none.buzz.late(1, BUZZ_DEFAULTS);
    expect(none.calls).toEqual([]);
  });

  it('the settings decide: vibrate off → no buzz; sound on → the short sound; nothing late → nothing', async () => {
    const r = rig({ native: 'none' });
    r.buzz.late(0, { vibrate: true, sound: true });
    expect(r.calls).toEqual([]);
    r.buzz.late(1, { vibrate: false, sound: false });
    expect(r.calls).toEqual([]);
    r.buzz.late(1, { vibrate: false, sound: true });
    expect(r.calls).toEqual(['sound']);
    r.tick(BUZZ_EVERY_MS);
    r.buzz.late(1, { vibrate: true, sound: true });
    expect(r.calls).toEqual(['sound', 'web:150', 'sound']);
  });

  it('what counts: a dish, an order, a ready order left waiting BECOMING late — never at the first view or a catch-up', () => {
    const m = motionOf();
    m.step([{ key: 'A', ready: false, late: 'order', lateRows: ['a1'] }], 0);
    expect(m.takeBecameLate()).toBe(0); // the first view: already late, no buzz
    m.step([{ key: 'A', ready: false, late: 'order', lateRows: ['a1', 'a2'] }], 1_000);
    expect(m.takeBecameLate()).toBe(1); // a dish
    expect(m.rows().has('a2')).toBe(true); // and it flashes
    m.step([{ key: 'A', ready: true, late: 'waiting', lateRows: [] }, { key: 'B', ready: false, late: null }], 2_000);
    expect(m.takeBecameLate()).toBe(1); // left waiting (c); B is new, not late
    m.step([{ key: 'A', ready: true, late: 'waiting' }, { key: 'B', ready: false, late: 'order' }], 3_000);
    expect(m.takeBecameLate()).toBe(1); // an order (b)
    expect(m.takeBecameLate()).toBe(0); // drained
    m.reset();
    m.step([{ key: 'C', ready: false, late: 'order', lateRows: ['c1'] }], 4_000);
    expect(m.takeBecameLate()).toBe(0);
  });
});
