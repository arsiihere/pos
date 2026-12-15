import { nativeBridge, type NativeBridge } from '../native/bridge';
import { webAudioSink, type AudioSink } from '../alerts/sounds';
import { kdsAudio } from '../kds/sound/sound';
import { BASE_GAIN } from '../alerts/sounds';

/**
 * ⚠️ 03b v1.0.46 KR3-20 (design `Motion.webp`: "Buzz 150 ms · Optional double tick"): when something on the Pass BECOMES
 * late — a dish (cooking long or due now, marks.ts dishLate), an order (b) or a ready order left waiting (c), as
 * motion.ts counts them (never on a first view) — one 150 ms buzz and, if the branch turned it on, one short sound.
 * Several in the same second → one buzz, one sound. Two branch settings: `pass_vibrate` (default on), `pass_sound`
 * (default off). The buzz: the tablet app's vibrator (`PosNative.vibrate`, 05b TB-4), else `navigator.vibrate` where it
 * exists, else nothing. "Reduce motion" does not turn the buzz off; only the setting does.
 */
export const BUZZ_MS = 150;
/** one buzz (and one sound) per this many ms at most */
export const BUZZ_EVERY_MS = 1_000;

export interface BuzzSettings {
  vibrate: boolean;
  sound: boolean;
}

/** ⚠️ KR3-20: the hub defaults of `pass_vibrate` / `pass_sound` when the branch config has none */
export const BUZZ_DEFAULTS: BuzzSettings = Object.freeze({ vibrate: true, sound: false });

/** the branch's settings from its config's `engine_settings` (an absent or odd key → the default) */
export function buzzSettingsOf(engine: unknown): BuzzSettings {
  const e = (typeof engine === 'object' && engine !== null ? engine : {}) as Record<string, unknown>;
  return {
    vibrate: typeof e['pass_vibrate'] === 'boolean' ? e['pass_vibrate'] : BUZZ_DEFAULTS.vibrate,
    sound: typeof e['pass_sound'] === 'boolean' ? e['pass_sound'] : BUZZ_DEFAULTS.sound,
  };
}

export interface BuzzDeps {
  now(): number;
  /** the tablet app's bridge (null in a browser) */
  native(): Pick<NativeBridge, 'vibrate'> | null;
  /** `navigator.vibrate` where the browser has it */
  webVibrate(): ((ms: number) => boolean) | null;
  /** the short sound (01d's `info` tone) */
  sound(): void;
}

export interface Buzz {
  /** `n` things became late now: buzz / sound per the settings, at most once per BUZZ_EVERY_MS */
  late(n: number, settings: BuzzSettings): void;
}

export function createBuzz(deps: BuzzDeps): Buzz {
  let last = Number.NEGATIVE_INFINITY;
  return {
    late(n, settings) {
      if (n <= 0 || (!settings.vibrate && !settings.sound)) return;
      const now = deps.now();
      if (now - last < BUZZ_EVERY_MS) return;
      last = now;
      if (settings.vibrate) {
        const native = deps.native();
        const web = () => {
          try {
            deps.webVibrate()?.(BUZZ_MS);
          } catch {
            // a browser that refuses: nothing
          }
        };
        if (native === null) web();
        else void native.vibrate({ ms: BUZZ_MS }).then((ok) => (ok ? undefined : web()), web);
      }
      if (settings.sound) {
        try {
          deps.sound();
        } catch {
          // no audio allowed yet: nothing
        }
      }
    },
  };
}

let sink: AudioSink | null = null;

/** the page's buzz: the native bridge, the browser's vibrate, 01d's `info` tone on the page's one AudioContext */
export const pageBuzz: Buzz = createBuzz({
  now: () => Date.now(),
  native: () => nativeBridge(),
  webVibrate: () => (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' ? (ms) => navigator.vibrate(ms) : null),
  sound: () => {
    sink ??= webAudioSink(kdsAudio);
    sink.play('info', BASE_GAIN);
  },
});
