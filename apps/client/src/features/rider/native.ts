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
  /** What he said at Delivered; for "cash to bring" (RT-4). */
  said?: 'cash' | 'already_paid' | null;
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
}

export interface RiderTrip {
  trip_id: string;
  staff_id: string;
  dispatched_at: number;
  float_minor: number;
  stops: RiderStop[];
}

/** `what`: `cash`, `already_paid`, `delivered` (a paid order) or `came_back`. */
export interface TapCard {
  token_label: string;
  what: string;
  amount_minor?: number | null;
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
  session: { staff_id: string; name: string; signed_in: boolean } | null;
  trips: RiderTrip[];
  queue: RiderQueued[];
  notices: RiderNotice[];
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
  reference?: string;
  photo_id?: string;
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
  /** With the door payments (12r-plan 3.9); `not_built` until then. */
  takePhoto(): Promise<string>;
  pickPhoto(): Promise<string>;
  closeNotice(id: number): Promise<void>;
  /** Opens the dialler. */
  call(orderId: string): Promise<void>;
  /** The notifications speak it too (RA-8). */
  setLanguage(language: Language): Promise<void>;
  /** Android's own question or page for it; `state` says afterwards whether it is granted. */
  openSetting(which: PhoneSetting | 'location'): Promise<void>;
  /** GT-7 "I understand", once per phone; before it nothing is recorded. */
  understoodLocation(): Promise<void>;
  /** false = no update, or a trip is open. */
  installUpdate(): Promise<boolean>;
}

/** `why`: `already_done`, `not_found`, `other_rider`, `bad_choice`, `not_built`, `not_saved`, `no_dialler`, `no_setting`, or `unknown`. */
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
    takePhoto: async () => (await ask<{ photo_id: string }>('takePhoto')).photo_id,
    pickPhoto: async () => (await ask<{ photo_id: string }>('pickPhoto')).photo_id,
    closeNotice: (id) => ask('closeNotice', { id }),
    call: (orderId) => ask('call', { order_id: orderId }),
    setLanguage: (language) => ask('setLanguage', { language }),
    openSetting: (which) => ask('openSetting', { which }),
    understoodLocation: () => ask('understoodLocation'),
    installUpdate: async () => (await ask<{ started: boolean }>('installUpdate')).started,
  };
}
