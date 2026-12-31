import { createHash } from 'node:crypto';
import { PERMISSIONS } from '../../../packages/domain/src/index';
import { hubBilling } from '../../../packages/events/src/billing-rules';

// 02q T-20: an invented restaurant: 4 floors, 88 tables, 150 dishes with a photo each, 5 stations, 3 videos. The same at every
// start, so a second computer knows the codes of the tables without being told.

export const TENANT = 'load-tenant';
export const BRANCH = 'load-branch';
export const POINT = 'P1';

/** the same numbers at every start */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const FLOORS = range(4).map((f) => ({ floor_id: `F${f + 1}`, name: `Floor ${f + 1}`, sort_order: f, tables: range(22).map((t) => `T${f + 1}${String(t + 1).padStart(2, '0')}`) }));
export const TABLES = FLOORS.flatMap((f) => f.tables);
/** guests with phones sit on the first tables of every floor, the staff's other guests on the rest */
export const PHONE_TABLES = FLOORS.flatMap((f) => f.tables.slice(0, 13));
export const STAFF_TABLES = FLOORS.flatMap((f) => f.tables.slice(13));

const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODES: Record<string, string> = Object.fromEntries(
  TABLES.map((t) => [t, [...createHash('sha256').update(`qr-load ${t}`).digest().subarray(0, 12)].map((b) => LETTERS[b % LETTERS.length]!).join('')]),
);

export const STATIONS = ['Karahi', 'Grill', 'Rice', 'Tandoor', 'Counter'].map((name, i) => ({ station_id: `S${i + 1}`, name }));
const CATEGORIES = ['Karahi', 'Handi', 'BBQ', 'Rice', 'Burgers', 'Rolls', 'Naan', 'Starters', 'Sweets', 'Drinks'];
const STATION_OF = [0, 0, 1, 2, 1, 1, 3, 1, 4, 4];
const MINUTES = [20, 18, 15, 10, 10, 8, 4, 8, 2, 1];
export const ITEMS = range(150).map((i) => {
  const c = i % CATEGORIES.length;
  return { item_id: `D${i + 1}`, category: c, station_id: STATIONS[STATION_OF[c]!]!.station_id, name: `${CATEGORIES[c]} no. ${Math.floor(i / 10) + 1}`, price_minor: (150 + ((i * 370) % 1900)) * 100, minutes: MINUTES[c]! };
});
export const DEAL_ID = 'L1';
export const VIDEO_ITEMS = ['D1', 'D2', 'D3'];
/** C-3: 40 lines, 200 kitchen units */
export const BIG_CART = ITEMS.slice(0, 40).map((i) => ({ item_id: i.item_id, quantity: 5 }));

export interface Media {
  target_id: string;
  kind: string;
  sha256: string;
  content_type: string;
  bytes: number;
}
/** Files of the right size and kind with noise in them: the hub sends them as they are, it never opens the picture. */
export function* demoFiles(): Generator<{ media: Media; body: Buffer }> {
  const next = rng(20);
  const noise = (bytes: number): Buffer => {
    const b = Buffer.allocUnsafe(bytes);
    for (let i = 0; i < bytes; i += 4) b.writeUInt32LE((next() * 4_294_967_296) >>> 0, Math.min(i, bytes - 4));
    return b;
  };
  const file = (target_id: string, kind: string, content_type: string, body: Buffer) => ({ media: { target_id, kind, content_type, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') }, body });
  for (const id of [...ITEMS.map((i) => i.item_id), DEAL_ID]) {
    const body = noise((40 + Math.floor(next() * 70)) * 1024);
    body.write('RIFF', 0, 'latin1');
    body.write('WEBP', 8, 'latin1');
    yield file(id, 'photo', 'image/webp', body);
  }
  for (const id of VIDEO_ITEMS) yield file(id, 'video', 'video/mp4', noise(1536 * 1024));
}

const MIN = 60_000;
const TAX_CLASSES = [{ tax_class_id: 'TX', name: 'Food', rate_bp: 1600, is_archived: false }];
/** the built-in settings, with the tax of cash and of the others said, as an owner has saved them */
function billing(): Record<string, unknown> {
  const b = hubBilling({ currency_code: 'PKR', tax_classes: TAX_CLASSES, billing: undefined });
  return {
    ...b.settings,
    payment_modes: b.settings.payment_modes.map((m) => ({ ...m, tax_rate_bp: m.payment_class === 'cash' ? 1600 : 500 })),
    jurisdiction: b.jurisdiction,
    tax_profiles: b.tax_profiles.map(({ tax_profile_id, taxes }) => ({ tax_class_id: tax_profile_id, taxes })),
  };
}
/** the places of the stations in the rush without phones (rush.ts): a kitchen that keeps up with that evening */
const RUSH_PLACES = [100, 100, 60, 100, 60];
/** snapshot schema 4, as the cloud builds it */
export function demoSnapshot(media: readonly Media[], rush = false): Record<string, unknown> {
  return {
    snapshot_schema_version: 4,
    config_version: 1,
    branch_id: BRANCH,
    currency_code: 'PKR',
    tax_enabled: true,
    day_stale_after_hours: 16,
    day_min_gap_hours: 0,
    floors: FLOORS.map(({ tables, ...f }) => ({ ...f, zones: [], tables: tables.map((t, i) => ({ table_id: t, name: t, seats: 4, sort_order: i, zone_id: null })) })),
    points: [{ point_id: POINT, name: 'Pass', sort_order: 0, is_archived: false }],
    stations: STATIONS.map((s, i) => ({
      ...s, location_label: null, station_type: 'slot', capacity: rush ? RUSH_PLACES[i]! : i === 4 ? 40 : 12, freshness_window_ms: null, completion_mode: 'two_tap', is_archived: false, programs: [], point_id: POINT, policy: 'waada_guard',
      freeze_ms: 2 * MIN, min_slack_keep_ms: MIN, promise_padding_ms: null, pressure_window_ms: 15 * MIN, pressure_amber_bp: 8000, pressure_red_bp: 10_000, pressure_alert_ms: 5 * MIN, pause_enabled: false, lane_units: null, reserve_units: 0, alternates: [], carry_times: [],
    })),
    tax_classes: TAX_CLASSES,
    billing: billing(),
    categories: CATEGORIES.map((name, i) => ({ category_id: `C${i}`, name, sort_order: i, availability_windows: [] })),
    variant_groups: [],
    stock_items: [],
    modifier_groups: [{ modifier_group_id: 'M1', name: 'Spice', min_choices: 0, max_choices: 1, sort_order: 0, has_plain_options: true, options: ['Mild', 'Normal', 'Hot'].map((name, i) => ({ option_id: `O${i}`, name, price_minor: 0, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: i })) }],
    items: ITEMS.map((d, i) => ({
      item_id: d.item_id, category_id: `C${d.category}`, variant_group_id: null, variant_name: null, name: d.name, description: 'Made fresh, for two to share', sort_order: i, price_minor: d.price_minor, tax_class_id: 'TX', serve_mode: d.category >= 8 ? 'immediate' : 'sync',
      prep_buffer_ms: 0, cook_time_ms: d.minutes * MIN, stock_time_ms: null, out_of_stock_behaviour: 'cook_fresh', sale_unit: 'piece', requires_weighing: false, stock_draws: [], availability_windows: [], station_id: d.station_id, program_id: null, stock_program_id: null,
      modifier_group_ids: d.category < 6 ? ['M1'] : [], weight_pct: 100, max_early_ms: MIN, max_carry_ms: null, max_late_ms: null, adjust_time_ms: 3 * MIN, is_ready_item: false,
    })),
    deals: [{ deal_id: DEAL_ID, category_id: 'C4', name: 'Family deal', description: null, sort_order: 0, price_minor: 199_900, tax_class_id: 'TX', availability_windows: [], parts: ['D5', 'D7', 'D10'].map((item_id, i) => ({ deal_part_id: `LP${i}`, quantity: 1, sort_order: i, choices: [{ item_id, extra_price_minor: 0, sort_order: 0 }] })) }],
    engine_settings: {
      weight_dine_in_pct: 100, weight_takeaway_pct: 200, weight_delivery_pct: 200, weight_parking_pct: 200, weight_follow_up_pct: 300, promise_padding_dine_in_ms: 3 * MIN, promise_padding_takeaway_ms: 3 * MIN, promise_padding_delivery_ms: 3 * MIN, promise_padding_parking_ms: 3 * MIN,
      slip_threshold_ms: 2 * MIN, slip_escalate_ms: 2 * MIN, cascade_step_ms: MIN, min_gain_ms: MIN, returns_boost: true, order_abandon_ms: 240 * MIN, table_lock_ttl_ms: 10 * MIN, queue_auto_send_max_ms: 240 * MIN, zone_undo_ms: 5 * MIN, slow_item_threshold_ms: 15 * MIN, served_estimate_ms: null, comp_reason_chips: ['Guest'],
    },
    goes_with: [],
    table_qr: {
      enabled: true, template: 'bands', show_promise: true, choosing_timeout_min: 60,
      shortcuts: [{ shortcut_id: 'water', kind: 'call', name_en: 'Water', name_ur: 'Pani', icon: 'glass' }, { shortcut_id: 'spoon', kind: 'call', name_en: 'Spoon', name_ur: 'Chamach', icon: 'spoon' }],
      note_chips: [{ chip_id: 'mild', en: 'Less spicy', ur: 'Kam mirch', allergy: false }],
      media,
    },
  };
}

/** the right form, but no PIN gives it */
const NO_PIN = `$argon2id$v=19$m=19456,t=2,p=1$bG9hZHRlc3RzYWx0$${'A'.repeat(43)}`;
export const PEOPLE = { waiters: ['W1', 'W2', 'W3', 'W4'], cashier: 'CASH', pass: 'PASS' };
/** nobody can sign in with a PIN: the test gives its own devices their sessions */
export function demoDirectory(): Record<string, unknown> {
  return {
    directory_version: 1,
    staff: [...PEOPLE.waiters, PEOPLE.cashier, PEOPLE.pass].map((staff_id) => ({ staff_id, display_name: staff_id, pin_hash: NO_PIN, role_ids: ['ALL'], denied_permissions: [], lead_staff_id: null, floor_ids: FLOORS.map((f) => f.floor_id) })),
    roles: [{ role_id: 'ALL', name: 'All', session_idle_ttl_ms: 12 * 60 * MIN, permissions: PERMISSIONS.map((permission) => ({ permission, grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' })) }],
    responsibilities: [],
  };
}
