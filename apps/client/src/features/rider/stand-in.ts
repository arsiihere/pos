// 12r §8.2: a browser stand-in for `RiderNative`, for the e2e tests and Chrome QA: the same screens against a real hub.
// It proves screens and hub rules only. The real queue, Wi-Fi, clock and restart behaviour are apps/rider's (Gradle, and
// §10.3 on a phone); where the two differ, apps/rider is right and this is wrong. Never part of the APK.
//
// The page must be served from the hub's own origin (a browser test fulfils it there with `page.route`): `/health` has
// no CORS answer, so from any other origin this phone never finds its hub.
import { RiderRefused, type CameBackReason, type DeliverArgs, type Language, type RiderNative, type RiderNotice, type RiderState, type RiderStop, type RiderTrip, type SignInResult, type SignOutResult, type TapCard, type Why } from './native';

export interface StandInDeps {
  fetch: typeof fetch;
  now: () => number;
  newId: () => string;
  /** sessionStorage: a reload is the app being killed. */
  storage: Pick<Storage, 'getItem' | 'setItem'>;
}

export interface StandIn extends RiderNative {
  /** One round of the phone's service: a waiting code, the taps, then the trips. */
  round(): Promise<void>;
  /** A round every `ms` until the returned function is called. */
  start(ms?: number): () => void;
  /** false = he left the staff Wi-Fi. */
  setOnline(online: boolean): void;
}

interface Tap {
  command_id: string;
  staff_id: string;
  order_id: string;
  trip_id: string;
  type: 'MarkDeliveryDelivered' | 'MarkDeliveryCameBack';
  payload: Record<string, unknown>;
  card: TapCard;
  at: number;
  fails: number;
  retry_at: number;
}

interface Disk {
  permissions: RiderState['permissions'];
  tracking_on: boolean;
  told: boolean;
  language: Language;
  hub: string | null;
  pairing: { device_id: string; device_token: string; tenant_id: string; branch_id: string } | null;
  pending: { request_id: string; secret: string; code: string } | null;
  pair_error: string | null;
  people: RiderState['people'];
  session: { staff_id: string; name: string; token: string | null } | null;
  trips: RiderTrip[];
  queue: Tap[];
  notices: RiderNotice[];
  last_notice: number;
  /** hub time − this clock */
  offset: number;
}

interface Answer {
  /** null = no answer */
  status: number | null;
  code: string | null;
  details: Record<string, unknown>;
  data: Record<string, unknown>;
}

const KEY = 'rider-stand-in';
const UNDO_MS = 10_000;
const CONTACT_MS = 12 * 3_600_000;
const STUCK_FAILS = 5;
const STUCK_RETRY_MS = 5 * 60_000;
const EMPTY: Disk = { permissions: { notifications: false, battery: false, exact_alarms: false, location: false }, tracking_on: false, told: false, language: 'en', hub: null, pairing: null, pending: null, pair_error: null, people: [], session: null, trips: [], queue: [], notices: [], last_notice: 0, offset: 0 };
const WAIT = new Set(['GUEST_NETWORK_FORBIDDEN', 'HUB_NOT_PROVISIONED', 'HOST_NOT_ALLOWED']);

/** RC-3, as AnswerRule.kt. */
function outcome(a: Answer): 'done' | 'retry' | 'need_pin' | 'revoked' | 'refused' {
  if (a.status === null) return 'retry';
  if (a.status >= 200 && a.status < 300) return 'done';
  if (a.code === 'SESSION_EXPIRED' || a.code === 'SESSION_INVALID') return 'need_pin';
  if (a.code === 'DEVICE_REVOKED' || a.code === 'DEVICE_TOKEN_INVALID') return 'revoked';
  if (WAIT.has(a.code ?? '') || a.status === 426 || a.status === 429) return 'retry';
  return a.status >= 400 && a.status < 500 ? 'refused' : 'retry';
}

/** RT-3: what stays of a stop when the customer's details go. */
const wiped = (s: RiderStop): RiderStop => ({
  order_id: s.order_id, token_label: s.token_label, state: s.state, said: s.said ?? null, promised_at: s.promised_at ?? null, paid: s.paid, sent_again: s.sent_again,
  dues: s.dues, pays_with_minor: s.pays_with_minor ?? null, change_minor: s.change_minor ?? null,
});

export function riderStandIn(deps: StandInDeps): StandIn {
  const saved = deps.storage.getItem(KEY);
  let disk: Disk = saved === null ? EMPTY : (JSON.parse(saved) as Disk);
  let online = true;
  let healthy = false;
  const listeners = new Set<(s: RiderState) => void>();
  let last: Promise<unknown> = Promise.resolve();

  /** The one worker thread: rounds, pairing and sign-in never overlap. */
  function worker<T>(job: () => Promise<T>): Promise<T> {
    const run = last.then(job);
    last = run.catch(() => undefined);
    return run;
  }

  function write(change: Partial<Disk>): void {
    disk = { ...disk, ...change };
    deps.storage.setItem(KEY, JSON.stringify(disk));
    for (const l of listeners) l(stateNow());
  }

  function stateNow(): RiderState {
    const now = deps.now();
    return {
      version: { name: 'browser', code: 0, update: 'none' },
      permissions: disk.permissions,
      tracking: { on: disk.tracking_on, told: disk.told, recording: false }, // a browser records no road
      language: disk.language,
      network: online && healthy ? 'wifi' : 'none',
      hub: disk.hub,
      paired: disk.pairing !== null,
      pairing: { code: disk.pending?.code ?? null, error: disk.pair_error },
      people: disk.people,
      session: disk.session === null ? null : { staff_id: disk.session.staff_id, name: disk.session.name, signed_in: disk.session.token !== null },
      trips: disk.trips,
      queue: disk.queue.map((t) => ({ command_id: t.command_id, staff_id: t.staff_id, order_id: t.order_id, trip_id: t.trip_id, undo_ms: Math.max(0, t.at + UNDO_MS - now), stuck: t.fails >= STUCK_FAILS })),
      notices: disk.notices,
    };
  }

  async function ask(method: 'GET' | 'POST', path: string, headers: Record<string, string> = {}, body?: object): Promise<Answer> {
    const none: Answer = { status: null, code: null, details: {}, data: {} };
    if (!online) return none;
    try {
      const res = await deps.fetch(path, { method, headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const json = (await res.json().catch(() => null)) as { data?: Record<string, unknown>; error?: { code?: string; details?: Record<string, unknown> } } | null;
      // not `{ data }` or `{ error: { code } }` = somebody else's page = no answer
      if (res.status < 500 && (res.ok ? json?.data === undefined : json?.error?.code === undefined)) return none;
      return { status: res.status, code: json?.error?.code ?? null, details: json?.error?.details ?? {}, data: json?.data ?? {} };
    } catch {
      return none;
    }
  }

  const device = (): Record<string, string> => ({ Authorization: `Bearer ${disk.pairing!.device_token}` });

  /** RA-7: no token before `/health` named our branch; asked again after a failed call. */
  async function reach(): Promise<boolean> {
    if (disk.pairing === null || !online) return false;
    if (!healthy) healthy = (await ask('GET', '/health')).data['branch_id'] === disk.pairing.branch_id;
    return healthy;
  }

  /** What every answer means for the phone itself. */
  function settle(a: Answer): ReturnType<typeof outcome> {
    const o = outcome(a);
    if (o === 'retry') healthy = false;
    if (o === 'need_pin' && disk.session !== null) write({ session: { ...disk.session, token: null } });
    if (o === 'revoked') {
      const kept = { permissions: disk.permissions, told: disk.told, language: disk.language, hub: disk.hub, notices: disk.notices, last_notice: disk.last_notice };
      const card = disk.queue.length === 0 ? {} : notice({ kind: 'not_sent', taps: disk.queue.map((t) => t.card) });
      healthy = false;
      write({ ...EMPTY, ...kept, ...card });
    }
    return o;
  }

  type NewNotice = RiderNotice extends infer N ? (N extends RiderNotice ? Omit<N, 'id'> : never) : never;
  function notice(n: NewNotice): Pick<Disk, 'notices' | 'last_notice'> {
    const id = disk.last_notice + 1;
    return { last_notice: id, notices: [...disk.notices, { id, ...n } as RiderNotice] };
  }

  /** RS-4: his own, oldest first; one that fails again and again holds only its own order. */
  function nextTap(staff: string): Tap | null {
    const now = deps.now();
    const held = new Set<string>();
    for (const t of disk.queue.filter((x) => x.staff_id === staff)) {
      if (t.at + UNDO_MS > now) return null;
      if (held.has(t.order_id)) continue;
      if (t.fails >= STUCK_FAILS && t.retry_at > now) held.add(t.order_id);
      else return t;
    }
    return null;
  }

  async function sendTaps(staff: string, token: string): Promise<boolean> {
    for (let t = nextTap(staff); t !== null; t = nextTap(staff)) {
      const tap = t;
      const at = tap.at + disk.offset;
      const p = disk.pairing!;
      const a = await ask(
        'POST',
        `/commands/${tap.type.replace(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase()}`,
        { ...device(), 'X-Session-Token': token, 'X-Queued-At': String(at) },
        { command_id: tap.command_id, command_type: tap.type, tenant_id: p.tenant_id, branch_id: p.branch_id, device_id: p.device_id, actor_id: tap.staff_id, occurred_at: at, payload: tap.payload },
      );
      const o = settle(a);
      const rest = () => disk.queue.filter((x) => x.command_id !== tap.command_id);
      if (o === 'done') write({ queue: rest() });
      else if (o === 'refused') write({ queue: rest(), ...notice({ kind: 'refused', tap: tap.card, at, code: a.code, state: (a.details['state'] as string | undefined) ?? null }) });
      else {
        if (o === 'retry' && a.status !== null && a.status >= 500) {
          const fails = tap.fails + 1;
          write({ queue: disk.queue.map((x) => (x.command_id === tap.command_id ? { ...x, fails, retry_at: fails >= STUCK_FAILS ? deps.now() + STUCK_RETRY_MS : 0 } : x)) });
        }
        return false;
      }
    }
    return true;
  }

  /** RT-1, RT-3, as TripMerge.kt. */
  async function readTrips(staff: string, token: string): Promise<void> {
    const a = await ask('GET', '/queries/my-trips', { ...device(), 'X-Session-Token': token });
    if (settle(a) !== 'done') return;
    const { now_ms, tracking, trips } = a.data as unknown as { now_ms: number; tracking: boolean; trips: Array<Omit<RiderTrip, 'staff_id'>> };
    const queued = (trip: string, order: string) => disk.queue.some((t) => t.trip_id === trip && t.order_id === order);
    const fresh = trips.map((t): RiderTrip => {
      const before = disk.trips.find((x) => x.trip_id === t.trip_id)?.stops ?? [];
      const stops = t.stops.map((s): RiderStop => {
        const mine = before.find((x) => x.order_id === s.order_id);
        const merged: RiderStop = { ...s, said: mine?.said ?? null, state: mine !== undefined && queued(t.trip_id, s.order_id) ? mine.state : s.state };
        return s.state === 'out' ? merged : wiped(merged);
      });
      const gone = before.filter((x) => !t.stops.some((s) => s.order_id === x.order_id) && queued(t.trip_id, x.order_id));
      return { ...t, staff_id: staff, stops: [...stops, ...gone] };
    });
    const kept = disk.trips.filter((t) => !trips.some((x) => x.trip_id === t.trip_id) && disk.queue.some((q) => q.trip_id === t.trip_id));
    write({ tracking_on: tracking, offset: now_ms - deps.now(), trips: wipeOld([...fresh, ...kept], now_ms) });
  }

  const wipeOld = (trips: RiderTrip[], hubNow: number) => trips.map((t) => (hubNow - t.dispatched_at < CONTACT_MS ? t : { ...t, stops: t.stops.map(wiped) }));

  /** RP-1: is the code approved? */
  async function pollPairing(): Promise<void> {
    if (disk.pending === null) return;
    const a = await ask('GET', `/pair/requests/${disk.pending.request_id}`, { 'X-Poll-Secret': disk.pending.secret });
    const o = outcome(a);
    if (o === 'retry') return;
    const d = a.data as { status?: string; device_type?: string; device_id?: string; device_token?: string | null; tenant_id?: string; branch_id?: string };
    if (o !== 'done') return write({ pending: null, pair_error: 'expired' });
    if (d.status !== 'approved') return;
    if (d.device_type !== 'rider') return write({ pending: null, pair_error: 'not_rider' });
    if (!d.device_token || !d.device_id || !d.tenant_id || !d.branch_id) return write({ pending: null, pair_error: 'expired' });
    write({ pending: null, pair_error: null, pairing: { device_id: d.device_id, device_token: d.device_token, tenant_id: d.tenant_id, branch_id: d.branch_id } });
  }

  async function round(): Promise<void> {
    await pollPairing();
    if (disk.pairing === null) return;
    write({ trips: wipeOld(disk.trips, deps.now() + disk.offset) });
    if (!(await reach())) return write({});
    const s = disk.session;
    if (s?.token == null) {
      const a = await ask('GET', '/queries/staff-roster', device());
      if (settle(a) === 'done') write({ people: (a.data['staff'] as Array<{ staff_id: string; display_name: string }>).map((p) => ({ staff_id: p.staff_id, name: p.display_name })) });
      return;
    }
    if (await sendTaps(s.staff_id, s.token)) await readTrips(s.staff_id, s.token);
  }

  /** RA-6: the tap and the stop's new state in one write, before the answer. */
  function tap(orderId: string, state: RiderStop['state'], said: RiderStop['said'], build: (stop: RiderStop) => { type: Tap['type']; extra: Record<string, unknown>; what: string; amount: number | null }): string {
    const trip = disk.trips.filter((t) => t.stops.some((s) => s.order_id === orderId)).sort((a, b) => b.dispatched_at - a.dispatched_at)[0];
    const stop = trip?.stops.find((s) => s.order_id === orderId);
    if (trip === undefined || stop === undefined) throw new RiderRefused('not_found');
    if (disk.session !== null && disk.session.staff_id !== trip.staff_id) throw new RiderRefused('other_rider');
    if (stop.state !== 'out') throw new RiderRefused('already_done');
    const b = build(stop);
    const command_id = deps.newId();
    write({
      trips: mark(trip.trip_id, orderId, state, said),
      queue: [
        ...disk.queue,
        {
          command_id, staff_id: trip.staff_id, order_id: orderId, trip_id: trip.trip_id, type: b.type, payload: { order_id: orderId, trip_id: trip.trip_id, ...b.extra },
          card: { token_label: stop.token_label, what: b.what, ...(b.amount === null ? {} : { amount_minor: b.amount }) }, at: deps.now(), fails: 0, retry_at: 0,
        },
      ],
    });
    return command_id;
  }

  const mark = (tripId: string, orderId: string, state: RiderStop['state'], said: RiderStop['said']) =>
    disk.trips.map((t) => (t.trip_id !== tripId ? t : { ...t, stops: t.stops.map((s) => (s.order_id === orderId ? { ...s, state, said: said ?? null } : s)) }));

  function deliver(a: DeliverArgs): string {
    if (a.reference !== undefined || a.photo_id !== undefined) throw new RiderRefused('not_built');
    const stop = disk.trips.flatMap((t) => t.stops).filter((s) => s.order_id === a.order_id).at(-1);
    const due = a.mode_id === undefined ? undefined : stop?.dues.find((d) => d.mode_id === a.mode_id);
    if (due !== undefined && due.kind !== 'cash') throw new RiderRefused('not_built');
    const said = due !== undefined ? 'cash' : a.already_paid === true ? 'already_paid' : null;
    return tap(a.order_id, 'delivered_here', said, (s) => {
      const bad = (a.mode_id !== undefined && (due === undefined || a.already_paid === true)) || (s.paid ? said !== null : said === null || (said === 'already_paid' && !s.sent_again));
      if (bad) throw new RiderRefused('bad_choice');
      return { type: 'MarkDeliveryDelivered', extra: said === null ? {} : { rider_said: said }, what: said ?? 'delivered', amount: due?.due_minor ?? null };
    });
  }

  function cameBack(a: { order_id: string; reason: CameBackReason; note?: string }): string {
    const note = a.note?.trim() ?? '';
    if ((a.reason === 'other' && note === '') || note.length > 200) throw new RiderRefused('bad_choice');
    return tap(a.order_id, 'came_back_here', null, () => ({ type: 'MarkDeliveryCameBack', extra: { came_back_id: deps.newId(), reason: a.reason, ...(note === '' ? {} : { note }) }, what: 'came_back', amount: null }));
  }

  async function setHub(address: string): Promise<Why> {
    const hub = /^(?:http:\/\/)?([a-z0-9.-]+:\d{1,5})\/?$/i.exec(address.trim())?.[1];
    if (hub === undefined) return 'bad_address';
    if (!online) return 'no_wifi';
    const { status, code, data } = await ask('GET', '/health');
    if (status === null) return 'no_hub';
    if (code !== null) return code === 'HOST_NOT_ALLOWED' ? 'host_not_allowed' : 'not_pos';
    if (Object.keys(data).join() === 'status') return 'guest';
    if (data['hub_version'] == null) return 'not_pos';
    if (data['status'] !== 'ready' || data['provisioned'] !== true) return 'starting';
    if (disk.pairing !== null && data['branch_id'] !== disk.pairing.branch_id) return 'other_branch';
    write({ hub: `http://${hub.toLowerCase()}` });
    return null;
  }

  async function pair(deviceName = 'Browser phone'): Promise<Why> {
    if (disk.pairing !== null) return 'already_paired';
    if (disk.hub === null) return 'no_hub';
    if (!online) return 'no_wifi';
    const a = await ask('POST', '/pair/requests', {}, { device_name: deviceName, hardware_hint: 'rider' });
    if (outcome(a) !== 'done') return a.code ?? 'no_hub';
    const d = a.data as { request_id: string; poll_secret: string; display_code: string };
    write({ pair_error: null, pending: { request_id: d.request_id, secret: d.poll_secret, code: d.display_code } });
    return null;
  }

  async function signIn(q: { staff_id: string; pin: string; takeover?: boolean }): Promise<SignInResult> {
    if (!(await reach())) return { result: 'no_wifi' };
    const a = await ask('POST', '/auth/pin', device(), { staff_id: q.staff_id, pin: q.pin, takeover: q.takeover ?? false });
    if (a.status === null) {
      healthy = false;
      return { result: 'no_wifi' };
    }
    if (outcome(a) !== 'done') {
      if (outcome(a) === 'revoked') settle(a);
      return a.code === 'DEVICE_SESSION_ACTIVE' ? { result: 'take_over', name: String(a.details['display_name'] ?? '') } : { result: 'refused', code: a.code };
    }
    write({
      session: { staff_id: q.staff_id, name: String(a.data['display_name'] ?? ''), token: String(a.data['session_token']) },
      trips: disk.trips.map((t) => (t.staff_id === q.staff_id ? t : { ...t, stops: t.stops.map(wiped) })), // RS-5
    });
    return { result: 'done' };
  }

  async function signOut(): Promise<SignOutResult> {
    const s = disk.session;
    if (s === null) return { result: 'done' };
    const unsent = disk.queue.filter((t) => t.staff_id === s.staff_id && t.fails < STUCK_FAILS).length;
    if (unsent > 0) return { result: 'unsent', taps: unsent };
    if (s.token !== null && (await reach())) await ask('POST', '/auth/logout', { ...device(), 'X-Session-Token': s.token }, {});
    write({ session: null });
    return { result: 'done' };
  }

  return {
    state: async () => stateNow(),
    onState(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setHub: (address) => worker(() => setHub(address)),
    pair: (deviceName) => worker(() => pair(deviceName)),
    signIn: (a) => worker(() => signIn(a)),
    signOut: () => worker(signOut),
    deliver: async (a) => deliver(a),
    cameBack: async (a) => cameBack(a),
    async undo(commandId) {
      const t = disk.queue.find((x) => x.command_id === commandId);
      if (t === undefined || t.at + UNDO_MS <= deps.now()) return false;
      write({ queue: disk.queue.filter((x) => x !== t), trips: mark(t.trip_id, t.order_id, 'out', null) });
      return true;
    },
    takePhoto: async () => Promise.reject(new RiderRefused('not_built')),
    pickPhoto: async () => Promise.reject(new RiderRefused('not_built')),
    closeNotice: async (id) => write({ notices: disk.notices.filter((n) => n.id !== id) }),
    async call(orderId) {
      if (!disk.trips.some((t) => t.stops.some((s) => s.order_id === orderId && s.phone != null))) throw new RiderRefused('not_found');
    },
    setLanguage: async (language) => write({ language }),
    understoodLocation: async () => write({ told: true }),
    openSetting: async (which) => write({ permissions: { ...disk.permissions, [which]: true } }),
    installUpdate: async () => false,
    round: () => worker(round),
    start(ms = 2_000) {
      const timer = setInterval(() => void worker(round), ms);
      return () => clearInterval(timer);
    },
    setOnline(on) {
      online = on;
      if (!on) healthy = false;
      write({});
    },
  };
}
