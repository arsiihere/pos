// 12r §8.2: a browser stand-in for `RiderNative`, for the e2e tests and Chrome QA: the same screens against a real hub.
// It proves screens and hub rules only. The real queue, Wi-Fi, clock and restart behaviour are apps/rider's (Gradle, and
// §10.3 on a phone); where the two differ, apps/rider is right and this is wrong. Never part of the APK.
//
// The page must be served from the hub's own origin (a browser test fulfils it there with `page.route`): `/health` has
// no CORS answer, so from any other origin this phone never finds its hub.
import { RiderRefused, type CameBackReason, type DeliverArgs, type Language, type PhotoArgs, type RiderDue, type RiderNative, type RiderNotice, type RiderState, type RiderStop, type RiderTrip, type SignInResult, type SignOutResult, type TapCard, type Why } from './native';

export interface StandInDeps {
  fetch: typeof fetch;
  now: () => number;
  newId: () => string;
  /** sessionStorage: a reload is the app being killed. */
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  /** What the camera takes, with these lines on it; absent = drawn on a canvas. */
  picture?: (lines: string[]) => Promise<Uint8Array>;
}

export interface StandIn extends RiderNative {
  /** One round of the phone's service: a waiting code, the taps, then the trips. */
  round(): Promise<void>;
  /** A round every `ms` until the returned function is called. */
  start(ms?: number): () => void;
  /** false = he left the staff Wi-Fi. */
  setOnline(online: boolean): void;
  /** He switched the location off in Android. */
  locationOff(): void;
}

interface Tap {
  command_id: string;
  /** The commands of one tap: the id of its outcome. */
  tap_id: string;
  staff_id: string;
  order_id: string;
  trip_id: string;
  type: 'RecordDoorPayment' | 'MarkDeliveryDelivered' | 'MarkDeliveryCameBack';
  payload: Record<string, unknown>;
  card: TapCard;
  at: number;
  fails: number;
  retry_at: number;
}

/** As Photo in apps/rider; the picture itself is drawn when it is sent. */
interface Photo extends PhotoArgs {
  photo_id: string;
  staff_id: string;
  at: number;
  state: 'ready' | 'tapped' | 'send';
  door_payment_id: string | null;
  /** What stands on it: the order, the wallet, the amount. */
  shows: string[];
}

interface Disk {
  permissions: RiderState['permissions'];
  tracking_on: boolean;
  told: boolean;
  /** DP-15: the staff ids who pressed "I understand". */
  rules: string[];
  language: Language;
  hub: string | null;
  pairing: { device_id: string; device_token: string; tenant_id: string; branch_id: string } | null;
  pending: { request_id: string; secret: string; code: string } | null;
  pair_error: string | null;
  /** As Returned in Store.kt: of the rider whose trips were read last. */
  returned?: { staff_id: string; rows: NonNullable<RiderState['returned']> };
  people: RiderState['people'];
  session: { staff_id: string; name: string; token: string | null } | null;
  trips: RiderTrip[];
  queue: Tap[];
  photos: Photo[];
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
const EMPTY: Disk = { permissions: { notifications: false, battery: false, exact_alarms: false, location: false }, tracking_on: false, told: false, rules: [], language: 'en', hub: null, pairing: null, pending: null, pair_error: null, people: [], session: null, trips: [], queue: [], photos: [], notices: [], last_notice: 0, offset: 0 };
/** What the stand-in's camera takes where nothing can be drawn (Node): a JPEG as far as the hub looks, no image in it. */
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
/** ⚠️ 12r QA R-17: a tall JPEG like a phone's screenshot, 720 × 1280, with the text big on it. */
async function drawn(lines: string[]): Promise<Uint8Array> {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas === null) return PICTURE;
  [canvas.width, canvas.height] = [720, 1280];
  const pen = canvas.getContext('2d');
  if (pen === null) return PICTURE;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 720, 1280);
  pen.fillStyle = '#0a7d3c';
  pen.fillRect(0, 0, 720, 160);
  pen.fillStyle = '#fff';
  pen.font = '600 48px sans-serif';
  pen.fillText('Test payment sent', 40, 100);
  pen.fillStyle = '#111';
  pen.font = '700 88px sans-serif';
  lines.forEach((l, i) => pen.fillText(l, 40, 340 + i * 180, 640));
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  return jpeg === null ? PICTURE : new Uint8Array(await jpeg.arrayBuffer());
}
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
  order_id: s.order_id, token_label: s.token_label, state: s.state, said: s.said ?? null, bag: s.bag ?? null, promised_at: s.promised_at ?? null, paid: s.paid, sent_again: s.sent_again,
  dues: s.dues, pays_with_minor: s.pays_with_minor ?? null, change_minor: s.change_minor ?? null, paid_by: s.paid_by ?? null,
});

type HubStop = RiderStop & { rider_said?: RiderStop['said']; door_payment?: { mode_id: string; shown_minor: number } | null };

/** RT-4: the hub's payment of this trip; the name of a mode that is no longer in `dues` is the one this phone remembers, or empty. */
function paidBy(dues: RiderDue[], door: HubStop['door_payment'], mine: RiderStop['paid_by']): RiderStop['paid_by'] {
  if (door == null) return null;
  const due = dues.find((d) => d.mode_id === door.mode_id);
  return due === undefined ? (mine ?? { label: '', kind: '', amount_minor: door.shown_minor }) : { label: due.label, kind: due.kind, amount_minor: door.shown_minor };
}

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
      session: disk.session === null ? null : { staff_id: disk.session.staff_id, name: disk.session.name, signed_in: disk.session.token !== null, rules_read: disk.rules.includes(disk.session.staff_id) },
      trips: disk.trips,
      // one per tap: its outcome stands for it, or the last command that is left
      queue: disk.queue.filter((t, i) => !disk.queue.slice(i + 1).some((x) => x.tap_id === t.tap_id)).map((t) => ({ command_id: t.tap_id, staff_id: t.staff_id, order_id: t.order_id, trip_id: t.trip_id, undo_ms: Math.max(0, t.at + UNDO_MS - now), stuck: disk.queue.some((x) => x.tap_id === t.tap_id && x.fails >= STUCK_FAILS) })),
      photos: disk.photos.filter((p) => p.state === 'ready').map(({ photo_id, order_id, mode_id, reference, at }) => ({ photo_id, order_id, mode_id, reference: reference ?? null, at, ready: true })),
      notices: disk.notices,
      hub_ms: now + disk.offset,
      returned: disk.session !== null && disk.returned?.staff_id === disk.session.staff_id ? disk.returned.rows : [],
    };
  }

  async function ask(method: 'GET' | 'POST', path: string, headers: Record<string, string> = {}, body?: object | Uint8Array<ArrayBuffer>): Promise<Answer> {
    const none: Answer = { status: null, code: null, details: {}, data: {} };
    if (!online) return none;
    try {
      const res = await deps.fetch(path, { method, headers: body === undefined ? headers : { ...headers, 'Content-Type': body instanceof Uint8Array ? 'image/jpeg' : 'application/json' }, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body) }) });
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
      const kept = { permissions: disk.permissions, told: disk.told, rules: disk.rules, language: disk.language, hub: disk.hub, notices: disk.notices, last_notice: disk.last_notice };
      const card = disk.queue.length === 0 ? {} : notice({ kind: 'not_sent', taps: disk.queue.filter((t, i) => disk.queue.findIndex((x) => x.tap_id === t.tap_id) === i).map((t) => t.card) });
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
      const own = (p: Photo) => p.state === 'tapped' && p.door_payment_id === tap.payload['door_payment_id'];
      const row = (a.data['result'] as { door_payment_id?: string } | undefined)?.door_payment_id; // DP-9: the row that stands
      if (o === 'done') write({ queue: rest(), photos: disk.photos.map((p) => (own(p) ? { ...p, state: 'send', door_payment_id: row ?? p.door_payment_id } : p)) });
      else if (o === 'refused') write({ queue: rest(), photos: disk.photos.filter((p) => !own(p)), ...notice({ kind: 'refused', tap: tap.card, at, code: a.code, state: (a.details['state'] as string | undefined) ?? null }) });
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

  /** PH-2: after their payments and the trips; the hub's no is final. */
  async function sendPhotos(staff: string, token: string): Promise<void> {
    for (const p of disk.photos.filter((x) => x.state === 'send' && x.staff_id === staff)) {
      const a = await ask('POST', `/delivery/door-payments/${p.door_payment_id}/photo`, { ...device(), 'X-Session-Token': token }, await (deps.picture ?? drawn)([...(p.shows ?? []), ...(p.reference === undefined ? [] : [p.reference])]));
      if (a.status !== null && outcome(a) === 'retry') return;
      const o = settle(a);
      if (o !== 'done' && o !== 'refused') return;
      write({ photos: disk.photos.filter((x) => x.photo_id !== p.photo_id) });
    }
  }

  /** RT-1, RT-3, as TripMerge.kt. */
  async function readTrips(staff: string, token: string): Promise<boolean> {
    const a = await ask('GET', '/queries/my-trips', { ...device(), 'X-Session-Token': token });
    if (settle(a) !== 'done') return false;
    const { now_ms, tracking, trips, returned } = a.data as unknown as { now_ms: number; tracking: boolean; returned?: NonNullable<RiderState['returned']>; trips: Array<Omit<RiderTrip, 'staff_id' | 'stops'> & { stops: HubStop[] }> };
    const queued = (trip: string, order: string) => disk.queue.some((t) => t.trip_id === trip && t.order_id === order);
    const fresh = trips.map((t): RiderTrip => {
      const before = disk.trips.find((x) => x.trip_id === t.trip_id)?.stops ?? [];
      const stops = t.stops.map(({ door_payment, rider_said, ...s }): RiderStop => {
        const mine = before.find((x) => x.order_id === s.order_id);
        // RT-4: his own tap that still waits here, then the hub's word, then what this phone remembers
        const merged: RiderStop =
          mine !== undefined && queued(t.trip_id, s.order_id)
            ? { ...s, state: mine.state, said: mine.said ?? null, paid_by: mine.paid_by ?? null }
            : { ...s, said: rider_said ?? mine?.said ?? null, paid_by: paidBy(s.dues, door_payment, mine?.paid_by) };
        return s.state === 'out' ? merged : wiped(merged);
      });
      const gone = before.filter((x) => !t.stops.some((s) => s.order_id === x.order_id) && queued(t.trip_id, x.order_id));
      return { ...t, staff_id: staff, stops: [...stops, ...gone] };
    });
    const kept = disk.trips.filter((t) => !trips.some((x) => x.trip_id === t.trip_id) && disk.queue.some((q) => q.trip_id === t.trip_id));
    write({ tracking_on: tracking, returned: { staff_id: staff, rows: returned ?? [] }, offset: now_ms - deps.now(), trips: wipeOld([...fresh, ...kept], now_ms) });
    return true;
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
    if ((await sendTaps(s.staff_id, s.token)) && (await readTrips(s.staff_id, s.token))) await sendPhotos(s.staff_id, s.token);
  }

  interface Command {
    type: Tap['type'];
    extra: Record<string, unknown>;
    card: Omit<TapCard, 'token_label'>;
  }

  const newest = (orderId: string): { trip: RiderTrip; stop: RiderStop } | null => {
    const trip = disk.trips.filter((t) => t.stops.some((s) => s.order_id === orderId)).sort((a, b) => b.dispatched_at - a.dispatched_at)[0];
    const stop = trip?.stops.find((s) => s.order_id === orderId);
    return trip === undefined || stop === undefined ? null : { trip, stop };
  };

  /** RA-6: the tap and the stop's new state in one write, before the answer. The last command is the outcome; its id is the tap's. */
  function tap(orderId: string, after: Pick<RiderStop, 'state' | 'said' | 'paid_by'>, build: (stop: RiderStop) => Command[], photos: (all: Photo[]) => Photo[] = (all) => all): string {
    const at = newest(orderId);
    if (at === null) throw new RiderRefused('not_found');
    const { trip, stop } = at;
    if (disk.session !== null && disk.session.staff_id !== trip.staff_id) throw new RiderRefused('other_rider');
    if (stop.state !== 'out') throw new RiderRefused('already_done');
    const commands = build(stop).map((c) => ({ ...c, command_id: deps.newId() }));
    const tap_id = commands.at(-1)!.command_id;
    write({
      trips: mark(trip.trip_id, orderId, after),
      photos: photos(disk.photos).filter((p) => p.order_id !== orderId || p.state !== 'ready'), // one he took and did not use
      queue: [
        ...disk.queue,
        ...commands.map((c) => ({
          command_id: c.command_id, tap_id, staff_id: trip.staff_id, order_id: orderId, trip_id: trip.trip_id, type: c.type, payload: { order_id: orderId, trip_id: trip.trip_id, ...c.extra },
          card: { token_label: stop.token_label, ...c.card }, at: deps.now(), fails: 0, retry_at: 0,
        })),
      ],
    });
    return tap_id;
  }

  const mark = (tripId: string, orderId: string, after: Pick<RiderStop, 'state' | 'said' | 'paid_by'>) =>
    disk.trips.map((t) => (t.trip_id !== tripId ? t : { ...t, stops: t.stops.map((s) => (s.order_id === orderId ? { ...s, ...after } : s)) }));

  function numberOf(typed: string | undefined): string | null {
    const n = typed?.trim() ?? '';
    if (n.length > 40) throw new RiderRefused('bad_choice');
    return n === '' ? null : n;
  }

  function deliver(a: DeliverArgs): string {
    const reference = numberOf(a.reference);
    const due = a.mode_id === undefined ? undefined : newest(a.order_id)?.stop.dues.find((d) => d.mode_id === a.mode_id);
    if (due !== undefined && due.kind !== 'cash' && a.already_paid !== true) return door(a, due, reference);
    const said = due !== undefined ? 'cash' : a.already_paid === true ? 'already_paid' : null;
    return tap(a.order_id, { state: 'delivered_here', said, paid_by: null }, (s) => {
      const bad = reference !== null || a.photo_id !== undefined || (a.mode_id !== undefined && (due === undefined || a.already_paid === true)) || (s.paid ? said !== null : said === null || (said === 'already_paid' && !s.sent_again));
      if (bad) throw new RiderRefused('bad_choice');
      return [{ type: 'MarkDeliveryDelivered', extra: said === null ? {} : { rider_said: said }, card: { what: said ?? 'delivered', ...(due === undefined ? {} : { amount_minor: due.due_minor }) } }];
    });
  }

  /** DP-3: #16, then #3 without `rider_said`. */
  function door(a: DeliverArgs, due: RiderDue, reference: string | null): string {
    const door_payment_id = deps.newId();
    return tap(
      a.order_id,
      { state: 'delivered_here', said: null, paid_by: { label: due.label, kind: due.kind, amount_minor: due.due_minor } },
      (s) => {
        if (s.paid || (a.photo_id !== undefined && !disk.photos.some((p) => p.photo_id === a.photo_id && p.order_id === a.order_id && p.state === 'ready'))) throw new RiderRefused('bad_choice');
        return [
          { type: 'RecordDoorPayment', extra: { door_payment_id, mode_id: due.mode_id, shown_minor: due.due_minor, ...(reference === null ? {} : { reference }), with_photo: a.photo_id !== undefined }, card: { what: 'door', amount_minor: due.due_minor, mode: due.label } },
          { type: 'MarkDeliveryDelivered', extra: {}, card: { what: 'delivered' } },
        ];
      },
      (all) => all.map((p) => (p.photo_id === a.photo_id ? { ...p, ...(reference === null ? {} : { reference }), state: 'tapped', door_payment_id } : p)),
    );
  }

  function photo(a: PhotoArgs): string {
    const at = newest(a.order_id);
    if (at === null) throw new RiderRefused('not_found');
    if (at.stop.state !== 'out') throw new RiderRefused('already_done');
    const reference = numberOf(a.reference);
    const due = at.stop.dues.find((d) => d.mode_id === a.mode_id && d.kind !== 'cash');
    if (due === undefined) throw new RiderRefused('bad_choice');
    const photo_id = deps.newId();
    const one: Photo = { photo_id, staff_id: at.trip.staff_id, order_id: a.order_id, mode_id: a.mode_id, ...(reference === null ? {} : { reference }), at: deps.now(), state: 'ready', door_payment_id: null, shows: [at.stop.token_label, due.label, `Rs ${(due.due_minor / 100).toLocaleString('en')}`] };
    write({ photos: [...disk.photos.filter((p) => p.order_id !== a.order_id || p.state !== 'ready'), one] });
    return photo_id;
  }

  function cameBack(a: { order_id: string; reason: CameBackReason; note?: string }): string {
    const note = a.note?.trim() ?? '';
    if ((a.reason === 'other' && note === '') || note.length > 200) throw new RiderRefused('bad_choice');
    return tap(a.order_id, { state: 'came_back_here', said: null, paid_by: null }, () => [
      { type: 'MarkDeliveryCameBack', extra: { came_back_id: deps.newId(), reason: a.reason, ...(note === '' ? {} : { note }) }, card: { what: 'came_back' } },
    ]);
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
      // the last wrong PIN is still PIN_INVALID at the hub, but it has locked him (as 02b QR3-5 on the staff sign-in)
      if (a.code === 'PIN_INVALID' && a.details['attempts_remaining'] === 0) return { result: 'refused', code: 'PIN_LOCKED_OUT' };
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
    const unsent = disk.queue.filter((t) => t.staff_id === s.staff_id && t.command_id === t.tap_id && t.fails < STUCK_FAILS).length;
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
      const rows = disk.queue.filter((x) => x.tap_id === commandId);
      const t = rows[0];
      if (t === undefined || t.at + UNDO_MS <= deps.now()) return false;
      const paid = rows.map((x) => x.payload['door_payment_id']);
      write({ queue: disk.queue.filter((x) => !rows.includes(x)), photos: disk.photos.filter((p) => p.door_payment_id === null || !paid.includes(p.door_payment_id)), trips: mark(t.trip_id, t.order_id, { state: 'out', said: null, paid_by: null }) });
      return true;
    },
    takePhoto: async (a) => photo(a),
    pickPhoto: async (a) => photo(a),
    dropPhoto: async (id) => write({ photos: disk.photos.filter((p) => p.photo_id !== id || p.state !== 'ready') }),
    understoodRules: async () => write({ rules: [...new Set([...disk.rules, ...(disk.session === null ? [] : [disk.session.staff_id])])] }),
    closeNotice: async (id) => write({ notices: disk.notices.filter((n) => n.id !== id) }),
    async call(orderId) {
      if (!disk.trips.some((t) => t.stops.some((s) => s.order_id === orderId && s.phone != null))) throw new RiderRefused('not_found');
    },
    setLanguage: async (language) => write({ language }),
    understoodLocation: async () => write({ told: true }),
    openSetting: async (which) => write({ permissions: { ...disk.permissions, [which]: true } }),
    showCrash: async () => undefined,
    installUpdate: async () => false,
    round: () => worker(round),
    start(ms = 2_000) {
      const timer = setInterval(() => void worker(round), ms);
      return () => clearInterval(timer);
    },
    locationOff: () => write({ permissions: { ...disk.permissions, location: false } }),
    setOnline(on) {
      online = on;
      if (!on) healthy = false;
      write({});
    },
  };
}
