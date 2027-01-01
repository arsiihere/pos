import { describe, expect, it, vi } from 'vitest';
import { riderNative, RiderRefused } from './native';

const app = (plugin: Record<string, unknown>) => riderNative({ Capacitor: { Plugins: { RiderNative: plugin } } })!;

describe('[12r §8.2] riderNative, the plugin typed', () => {
  it('null outside the app', () => {
    for (const w of [undefined, {}, { Capacitor: {} }, { Capacitor: { Plugins: {} } }]) expect(riderNative(w)).toBeNull();
  });

  it('every call sends one object with the names RiderNativePlugin.kt reads, and unwraps its answer', async () => {
    const calls: unknown[] = [];
    const answers: Record<string, unknown> = {
      setHub: { reason: 'no_hub' }, pair: { reason: null }, signIn: { result: 'take_over', name: 'Kashif' }, signOut: { result: 'unsent', taps: 2 },
      deliver: { command_id: 'C1' }, cameBack: { command_id: 'C2' }, undo: { undone: true }, installUpdate: { started: false }, state: { paired: false },
      takePhoto: { photo_id: 'P1' }, pickPhoto: {},
    };
    const plugin = Object.fromEntries(
      ['state', 'setHub', 'pair', 'signIn', 'signOut', 'deliver', 'cameBack', 'undo', 'takePhoto', 'pickPhoto', 'dropPhoto', 'understoodRules', 'closeNotice', 'call', 'setLanguage', 'openSetting', 'understoodLocation', 'showCrash', 'installUpdate'].map((m) => [
        m,
        async (a: unknown) => {
          calls.push([m, a]);
          return answers[m];
        },
      ]),
    );
    const n = app(plugin);
    expect(await n.state()).toEqual({ paired: false });
    expect(await n.setHub('1.2.3.4:3000')).toBe('no_hub');
    expect(await n.pair()).toBeNull();
    await n.pair('Owais');
    expect(await n.signIn({ staff_id: 'A', pin: '1234' })).toEqual({ result: 'take_over', name: 'Kashif' });
    expect(await n.signOut()).toEqual({ result: 'unsent', taps: 2 });
    expect(await n.deliver({ order_id: 'O', mode_id: 'CASH' })).toBe('C1');
    expect(await n.cameBack({ order_id: 'O', reason: 'refused' })).toBe('C2');
    expect(await n.undo('C2')).toBe(true);
    expect([await n.takePhoto({ order_id: 'O', mode_id: 'JC', reference: '04' }), await n.pickPhoto({ order_id: 'O', mode_id: 'JC' })]).toEqual(['P1', null]);
    await n.dropPhoto('P1');
    await n.understoodRules();
    await n.closeNotice(3);
    await n.call('O');
    await n.setLanguage('ur');
    await n.openSetting('battery');
    await n.understoodLocation();
    await n.showCrash();
    expect(await n.installUpdate()).toBe(false);
    expect(calls).toEqual([
      ['state', undefined], ['setHub', { address: '1.2.3.4:3000' }], ['pair', {}], ['pair', { device_name: 'Owais' }], ['signIn', { staff_id: 'A', pin: '1234' }], ['signOut', undefined],
      ['deliver', { order_id: 'O', mode_id: 'CASH' }], ['cameBack', { order_id: 'O', reason: 'refused' }], ['undo', { command_id: 'C2' }], ['takePhoto', { order_id: 'O', mode_id: 'JC', reference: '04' }], ['pickPhoto', { order_id: 'O', mode_id: 'JC' }], ['dropPhoto', { photo_id: 'P1' }], ['understoodRules', undefined],
      ['closeNotice', { id: 3 }], ['call', { order_id: 'O' }], ['setLanguage', { language: 'ur' }], ['openSetting', { which: 'battery' }], ['understoodLocation', undefined], ['showCrash', undefined], ['installUpdate', undefined],
    ]);
  });

  it('a refused tap rejects with its reason, never as saved', async () => {
    const n = app({ deliver: async () => Promise.reject(Object.assign(new Error('x'), { code: 'already_done' })), cameBack: async () => Promise.reject(new Error('boom')) });
    await expect(n.deliver({ order_id: 'O' })).rejects.toEqual(new RiderRefused('already_done'));
    await expect(n.cameBack({ order_id: 'O', reason: 'refused' })).rejects.toMatchObject({ why: 'unknown' });
  });

  it('onState listens to `state` and can be removed', async () => {
    const remove = vi.fn();
    const addListener = vi.fn(async () => ({ remove }));
    const listener = vi.fn();
    const off = app({ addListener }).onState(listener);
    expect(addListener).toHaveBeenCalledWith('state', listener);
    off();
    await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });
});
