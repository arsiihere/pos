// 12r §8.2 `RiderNative`: what the rider's screens may ask of the phone (apps/rider, RiderNativePlugin.kt), typed. The
// screens only show `state()` and send taps; the trip, the queue and every hub call are native (RA-2). In a browser
// `riderStandIn` (stand-in.ts) has the same interface. No Capacitor import, as features/native/bridge.ts.

export type Language = 'en' | 'ur';
export type CameBackReason = 'customer_not_found' | 'refused' | 'wrong_address' | 'customer_cancelled' | 'other';

/** The hub's word, or `…_here` while only the phone knows. */
export type StopState = 'out' | 'delivered' | 'came_back' | 'settled' | 'cancelled' | 'delivered_here' | 'came_back_here';

export interface RiderDue {
  mode_id: string;
  label: string;
  kind: string;
  due_minor: number;
}

/** The customer's details are there only on an open stop, at most 12 h after dispatch (RT-3). */
export interface RiderStop {
  order_id: string;
  token_label: string;
  state: StopState;
  /** What he said at Delivered, on this phone or as the hub has it; for "cash to bring" (RT-4). */
  said?: 'cash' | 'already_paid' | null;
  /** RC-8: the counter must still look for the bag of a Came back (`waiting`), or has. */
  bag?: 'waiting' | 'here' | 'missing' | null;
  customer_name?: string | null;
  phone?: string | null;
  area_name?: string | null;
  address_text?: string | null;
  landmark?: string | null;
  note?: string | null;
  promised_at?: number | null;
  items?: Array<{ qty: number; name: string }>;
  paid: boolean;
  sent_again: boolean;
  dues: RiderDue[];
  pays_with_minor?: number | null;
  change_minor?: number | null;
  /** RT-4: the wallet or card payment of this trip: not cash. `label` is empty when the phone has no name for the mode. */
  paid_by?: { label: string; kind: string; amount_minor: number } | null;
}

export interface RiderTrip {
  trip_id: string;
  staff_id: string;
  dispatched_at: number;
  float_minor: number;
  stops: RiderStop[];
}

/** `what`: `cash`, `already_paid`, `door` (a wallet or card payment, by `mode`), `delivered` (a paid order) or `came_back`. */
export interface TapCard {
  token_label: string;
  what: string;
  amount_minor?: number | null;
  /** "JazzCash"; never the payment's number. */
  mode?: string | null;
}

/** RC-3 `refused`: the hub said no to a tap. RS-6, §3.9 `not_sent`: taps that can never be sent; `rider` absent = this phone's own. */
export type RiderNotice =
  | { id: number; kind: 'refused'; tap: TapCard; /** when he tapped, hub time */ at: number; code?: string | null; state?: string | null }
  | { id: number; kind: 'not_sent'; rider?: string | null; taps: TapCard[] };

export interface RiderQueued {
  command_id: string;
  staff_id: string;
  order_id: string;
  trip_id: string;
  /** What was left of the 10 s of Undo when this state was made. */
  undo_ms: number;
  /** RS-4: "D11 cannot be sent, tell the counter". */
  stuck: boolean;
}

/** §3.8: a picture he has not saved with a payment yet. `ready: false` = the camera is open, or was when Android ended the app. */
export interface RiderPhoto {
  photo_id: string;
  order_id: string;
  mode_id: string;
  /** What he had typed when the camera opened. */
  reference?: string | null;
  at: number;
  ready: boolean;
}

export type PhoneSetting = 'notifications' | 'battery' | 'exact_alarms';
export type UpdateState = 'none' | 'downloading' | 'ready' | 'installing';

export interface RiderState {
  version: { name: string; code: number; update: UpdateState };
  /** The first run: true = granted, or this Android does not ask for it. */
  permissions: Record<PhoneSetting | 'location', boolean>;
  /** §3.10. `on` = the branch's setting (off → never ask for the location); `told` = he pressed "I understand" (GT-7). */
  tracking: { on: boolean; told: boolean; recording: boolean };
  language: Language;
  /** `wifi` = the paired hub answers; `relay` = his taps reach it over the internet (§3.11). */
  network: 'wifi' | 'relay' | 'none';
  hub: string | null;
  paired: boolean;
  /** `code` = shown until somebody approves it. `error`: `not_rider` ("Approve this phone as a Rider phone") or `expired`. */
  pairing: { code: string | null; error: string | null };
  people: Array<{ staff_id: string; name: string }>;
  /** `signed_in: false` = the session ended; his trip stays open without a PIN (RS-2). */
  session: { staff_id: string; name: string; signed_in: boolean; /** DP-15 */ rules_read: boolean } | null;
  trips: RiderTrip[];
  queue: RiderQueued[];
  photos: RiderPhoto[];
  notices: RiderNotice[];
  /** RC-2: the hub's time when this was sent, for the day of `returned`: the phone's own clock may be wrong. */
  hub_ms?: number;
  /** §3.7a, §6.6: cash the counter gave back to the rider who is signed in, 7 days; absent = an app from before it. */
  returned?: Array<{ token_label: string; cash_minor: number; at: number; by_name?: string | null }>;
}

/** null = done, else why: `bad_address`, `no_wifi`, `no_hub`, `guest`, `not_pos`, `host_not_allowed`, `starting`, `other_branch`, `already_paired`, or a hub error code. */
export type Why = string | null;

export type SignInResult = { result: 'done' } | { result: 'no_wifi' } | { result: 'take_over'; name: string } | { result: 'refused'; code: string | null };
export type SignOutResult = { result: 'done' } | { result: 'unsent'; taps: number };

export interface DeliverArgs {
  order_id: string;
  /** One of the stop's `dues`. */
  mode_id?: string;
  /** Only on an order that was sent again (DP-3). */
  already_paid?: boolean;
  /** The payment's number and picture, with a mode that is not cash (DP-4). */
  reference?: string;
  photo_id?: string;
}

/** `reference` = typed so far: written down with the picture, so both survive the app being killed. */
export interface PhotoArgs {
  order_id: string;
  mode_id: string;
  reference?: string;
}

/** `deliver`, `cameBack`, `call`, `openSetting`, `takePhoto` and `pickPhoto` reject with {@link RiderRefused}; nothing was written then. */
export interface RiderNative {
  state(): Promise<RiderState>;
  /** Event `state`; returns its removal. */
  onState(listener: (s: RiderState) => void): () => void;
  setHub(address: string): Promise<Why>;
  pair(deviceName?: string): Promise<Why>;
  signIn(a: { staff_id: string; pin: string; takeover?: boolean }): Promise<SignInResult>;
  signOut(): Promise<SignOutResult>;
  /** Answers the command_id once the tap is on the disk: only now "Saved" (RA-6). */
  deliver(a: DeliverArgs): Promise<string>;
  cameBack(a: { order_id: string; reason: CameBackReason; note?: string }): Promise<string>;
  /** false = the 10 s are over. */
  undo(commandId: string): Promise<boolean>;
  /** The phone's camera; its photo_id, or null = closed without one. `state.photos` has it too, also after a restart. */
  takePhoto(a: PhotoArgs): Promise<string | null>;
  /** The phone's photo picker. */
  pickPhoto(a: PhotoArgs): Promise<string | null>;
  dropPhoto(photoId: string): Promise<void>;
  /** DP-15 "I understand", once per person and phone. */
  understoodRules(): Promise<void>;
  closeNotice(id: number): Promise<void>;
  /** Opens the dialler. */
  call(orderId: string): Promise<void>;
  /** The notifications speak it too (RA-8). */
  setLanguage(language: Language): Promise<void>;
  /** Android's own question or page for it; `state` says afterwards whether it is granted. */
  openSetting(which: PhoneSetting | 'location'): Promise<void>;
  /** GT-7 "I understand", once per phone; before it nothing is recorded. */
  understoodLocation(): Promise<void>;
  /** For the developer: the last crash of the app, on a page of its own. */
  showCrash(): Promise<void>;
  /** false = no update, or a trip is open. */
  installUpdate(): Promise<boolean>;
}

/** `why`: `already_done`, `not_found`, `other_rider`, `bad_choice`, `not_saved`, `no_camera`, `no_gallery`, `bad_photo`, `no_dialler`, `no_setting`, or `unknown`. */
export class RiderRefused extends Error {
  constructor(readonly why: string) {
    super(why);
    this.name = 'RiderRefused';
  }
}

type RawPlugin = Record<string, unknown>;

/** `window.Capacitor.Plugins.RiderNative`, or null outside the app. */
export function riderNative(win: unknown): RiderNative | null {
  const plugin = (win as { Capacitor?: { Plugins?: { RiderNative?: RawPlugin } } } | undefined)?.Capacitor?.Plugins?.RiderNative;
  return plugin === undefined ? null : wrap(plugin);
}

function wrap(plugin: RawPlugin): RiderNative {
  async function ask<T>(method: string, arg?: object): Promise<T> {
    try {
      return (await (plugin[method] as (a?: object) => Promise<unknown>)(arg)) as T;
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      throw new RiderRefused(typeof code === 'string' ? code : 'unknown');
    }
  }
  return {
    state: () => ask('state'),
    onState(listener) {
      const handle = Promise.resolve((plugin['addListener'] as (event: string, fn: (s: RiderState) => void) => unknown)('state', listener));
      return () => void handle.then((h) => (h as { remove(): unknown }).remove());
    },
    setHub: async (address) => (await ask<{ reason: Why }>('setHub', { address })).reason ?? null,
    pair: async (deviceName) => (await ask<{ reason: Why }>('pair', deviceName === undefined ? {} : { device_name: deviceName })).reason ?? null,
    signIn: (a) => ask('signIn', a),
    signOut: () => ask('signOut'),
    deliver: async (a) => (await ask<{ command_id: string }>('deliver', a)).command_id,
    cameBack: async (a) => (await ask<{ command_id: string }>('cameBack', a)).command_id,
    undo: async (commandId) => (await ask<{ undone: boolean }>('undo', { command_id: commandId })).undone,
    takePhoto: async (a) => (await ask<{ photo_id: string | null }>('takePhoto', a)).photo_id ?? null,
    pickPhoto: async (a) => (await ask<{ photo_id: string | null }>('pickPhoto', a)).photo_id ?? null,
    dropPhoto: (photoId) => ask('dropPhoto', { photo_id: photoId }),
    understoodRules: () => ask('understoodRules'),
    closeNotice: (id) => ask('closeNotice', { id }),
    call: (orderId) => ask('call', { order_id: orderId }),
    setLanguage: (language) => ask('setLanguage', { language }),
    openSetting: (which) => ask('openSetting', { which }),
    understoodLocation: () => ask('understoodLocation'),
    showCrash: () => ask('showCrash'),
    installUpdate: async () => (await ask<{ started: boolean }>('installUpdate')).started,
  };
}
