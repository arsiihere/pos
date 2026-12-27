// 08 v1.4 Part D §10, S2, §5.3; 08d plan P0.6: the 08d hub test kit (A-item daily sheet). Built on 08c's kit
// (fixtures/bills.ts: kitMenu, KIT_STOCK, the real Close day; fixtures/peak-day.ts: useInventory) and 05's / 02b's
// fixtures (billingDirectory, signIn, post). Minimal: the snapshot's `inventory` key of Part D's examples, the four
// roles, the day helpers and one event appender; nothing an 08d command builds.
//
// The `inventory` key (SX ids):
//  - BEEF, GHEE: ingredients in g, A-items, priced per kg;
//  - PAYE: ingredient in g, A-item, `must_weigh_on_receipt` + `track_piece_count`, item unit "pcs" = 200 g (Dp-14's
//    "every item unit → weigh_required" case);
//  - ANDAY: ingredient in piece, A-item, item unit "darjan" = 12 pieces (S3);
//  - TP-1: packet in g, A-item, item unit "pkt" = 1 000 g, a menu price (price row) per pkt (S6 / S8 "menu cost");
//  - PAYE-COOKED: prepared, ticked (`is_a_item`, "Count daily"), stock unit piece, published per_batch recipe
//    (10 pieces from 2 000 g PAYE + 200 g GHEE): a tracked cooked item (S2);
//  - BIRYANI: prepared, NOT ticked, stock unit piece (plates), published per_batch recipe (20 plates from 3 000 g RICE +
//    300 g GHEE);
//  - RICE: an ingredient in g, not an A-item — BIRYANI's recipe needs it (the 7 named items + RICE = 8 items).
import type { Permission } from "@pos/domain";
import {
  CountRecorded,
  DailySheetClosed,
  DailySheetClosedPayload,
  GoodsReceived,
  InventoryEntryReversed,
  StockTransferReceived,
  WasteRecorded,
  type BranchConfig,
  type DirectoryInput,
  type PosEvent,
} from "@pos/events";
import type { InjectOptions } from "fastify";
import { expect } from "vitest";
import { loadDeviceProfiles } from "../../../src/auth/device-profile";
import { noneAdapter } from "../../../src/billing/fiscal/none";
import { registerFiscalAdapter } from "../../../src/billing/fiscal/port";
import {
  billingDirectory,
  drawerDevice,
  post,
  signIn,
  signInOn,
  STAFF,
  type Reply,
  type Who,
} from "../../billing/fixtures";
import { pinHash } from "../../helpers/fixtures";
import {
  createTestHub,
  seedDirectory,
  type TestHub,
} from "../../helpers/test-hub";
import { openDay } from "../../voids/fixtures";
import {
  closeBusinessDay,
  KIT_STOCK,
  kitMenu,
  openNextDay,
  type Kit,
} from "./bills";
import { useInventory } from "./peak-day";

// ------------------------------------------------------------------------------------------------ ids

/** The sheet kit's stock item ids (Part D's examples). */
export const SX = {
  beef: "BEEF",
  ghee: "GHEE",
  paye: "PAYE",
  anday: "ANDAY",
  packet: "TP-1",
  payeCooked: "PAYE-COOKED",
  biryani: "BIRYANI",
  rice: "RICE",
  /** the recipe versions */
  payeCookedRecipe: "RV-PAYE-COOKED",
  biryaniRecipe: "RV-BIRYANI",
} as const;

/** S2: the A-item set (ticked ingredient / packet) and the tracked cooked items (ticked prepared using ≥ 1 A-item). */
export const SHEET_A_ITEMS = [
  SX.beef,
  SX.ghee,
  SX.paye,
  SX.anday,
  SX.packet,
] as const;
export const SHEET_COOKED_ITEMS = [SX.payeCooked] as const;
/** [08d G-7] each kit item's stock unit (matches `sheetInventory`'s items), frozen onto event lines. */
export const SHEET_STOCK_UNITS: Readonly<Record<string, "g" | "piece">> = {
  [SX.beef]: "g",
  [SX.ghee]: "g",
  [SX.paye]: "g",
  [SX.anday]: "piece",
  [SX.packet]: "g",
  [SX.payeCooked]: "piece",
  [SX.biryani]: "piece",
  [SX.rice]: "g",
};

/** The Store keeper role and person (Part D §4.5 B-1: the four keys, not `close-daily-sheet`). */
export const STORE = {
  role: "R_STORE",
  staff: "S_STORE",
  pin: "4321",
} as const;
export const STORE_KEEPER_KEYS = [
  "receive-stock",
  "record-waste",
  "count-inventory",
  "reverse-inventory-entry",
] as const satisfies readonly Permission[];
/** The five 08d keys (B-1). */
export const SHEET_KEYS = [
  ...STORE_KEEPER_KEYS,
  "close-daily-sheet",
] as const satisfies readonly Permission[];

// ------------------------------------------------------------------------------------------------ the inventory key

const AT = 1_700_000_000_000;
type Kind = "ingredient" | "packet" | "prepared";
const item = (
  id: string,
  kind: Kind,
  stock_unit: "g" | "piece",
  is_a_item: boolean,
  extra: Record<string, unknown> = {},
) => ({
  stock_item_id: id,
  kind,
  name: id,
  code: id === SX.packet ? "TP-1" : null,
  stock_unit,
  cost_category: "food",
  is_a_item,
  ...extra,
});
const unit = (id: string, unit_name: string, factor: number) => ({
  stock_item_id: id,
  unit_name,
  factor_num: String(factor),
  factor_den: "1",
});
/** `price_minor` for `stock_qty` stock units, bought as `unit_name`. */
const price = (
  n: number,
  id: string,
  unit_name: string,
  stock_unit: "g" | "piece",
  price_minor: number,
  stock_qty: number,
) => ({
  price_id: `SP${n}`,
  stock_item_id: id,
  branch_id: null,
  kind: "manual",
  unit_name,
  stock_unit,
  price_minor: String(price_minor),
  stock_qty_num: String(stock_qty),
  stock_qty_den: "1",
  created_at: AT + n,
  valid_until_at: null,
});
const line = (id: string, grams: number) => ({
  stock_item_id: id,
  stock_qty_num: String(grams),
  stock_qty_den: "1",
  stock_unit: "g",
  qty_basis: "AP",
});
const batch = (
  recipe_version_id: string,
  owner_id: string,
  yield_qty: number,
  lines: ReturnType<typeof line>[],
) => ({
  recipe_version_id,
  status: "published",
  owner_type: "stock_item",
  owner_id,
  basis: "per_batch",
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: String(yield_qty),
  batch_stock_unit: "piece",
  misc_allowance_bp: 0,
  published_at: AT,
  lines,
});

/** Menu prices of the kit (minor per buying unit; the conversions are in `sheetInventory`). */
export const SHEET_PRICES = {
  beefPerKg: 160_000,
  gheePerKg: 90_000,
  payePerKg: 120_000,
  andayPerDarjan: 42_000,
  packetPerPkt: 150_000,
  ricePerKg: 30_000,
} as const;

/** The applied snapshot's `inventory` key (08b shape, read element-wise by `buildCostInputs`). */
export function sheetInventory(): unknown {
  return {
    items: [
      item(SX.beef, "ingredient", "g", true),
      item(SX.ghee, "ingredient", "g", true),
      item(SX.paye, "ingredient", "g", true, {
        must_weigh_on_receipt: true,
        track_piece_count: true,
      }),
      item(SX.anday, "ingredient", "piece", true),
      item(SX.packet, "packet", "g", true),
      item(SX.payeCooked, "prepared", "piece", true),
      item(SX.biryani, "prepared", "piece", false),
      item(SX.rice, "ingredient", "g", false),
    ],
    units: [
      unit(SX.paye, "pcs", 200),
      unit(SX.anday, "darjan", 12),
      unit(SX.packet, "pkt", 1_000),
    ],
    prices: [
      price(1, SX.beef, "kg", "g", SHEET_PRICES.beefPerKg, 1_000),
      price(2, SX.ghee, "kg", "g", SHEET_PRICES.gheePerKg, 1_000),
      price(3, SX.paye, "kg", "g", SHEET_PRICES.payePerKg, 1_000),
      price(4, SX.anday, "darjan", "piece", SHEET_PRICES.andayPerDarjan, 12),
      price(5, SX.packet, "pkt", "g", SHEET_PRICES.packetPerPkt, 1_000),
      price(6, SX.rice, "kg", "g", SHEET_PRICES.ricePerKg, 1_000),
    ],
    yields: [],
    recipes: [
      batch(SX.payeCookedRecipe, SX.payeCooked, 10, [
        line(SX.paye, 2_000),
        line(SX.ghee, 200),
      ]),
      batch(SX.biryaniRecipe, SX.biryani, 20, [
        line(SX.rice, 3_000),
        line(SX.ghee, 300),
      ]),
    ],
  };
}

/** kitMenu() with the sheet kit's `inventory` key. */
export function sheetMenu(): BranchConfig {
  return { ...kitMenu(), inventory: sheetInventory() } as BranchConfig;
}

// ------------------------------------------------------------------------------------------------ roles

const WEEK_MS = 7 * 24 * 3_600_000;

/**
 * billingDirectory() (Owner, Manager, Cashier, Order taker over the cloud's DEFAULT_ROLES: Owner and Manager hold the
 * five 08d keys through PERMISSIONS, the Cashier none) plus a Store keeper role with the four keys and one person
 * (STORE). Every idle TTL at a week: the day helpers move the clock by hours.
 */
export async function sheetDirectory(): Promise<DirectoryInput> {
  const base = await billingDirectory();
  const allowed = (permission: Permission) => ({
    permission,
    grant_type: "allowed" as const,
    approver_role_id: null,
    approver_role_ids: [],
    scope: "branch" as const,
  });
  return {
    ...base,
    roles: [
      ...base.roles,
      {
        role_id: STORE.role,
        name: "Store keeper",
        session_idle_ttl_ms: WEEK_MS,
        permissions: STORE_KEEPER_KEYS.map(allowed),
      },
    ].map((r) => ({ ...r, session_idle_ttl_ms: WEEK_MS })),
    staff: [
      ...base.staff,
      {
        staff_id: STORE.staff,
        display_name: "Store keeper",
        pin_hash: await pinHash(STORE.pin),
        role_ids: [STORE.role],
        // ⚠️ 08 v1.4.5 S1b-1: the screen gives all five, so a person who may not close is one denied it ("Never allow")
        denied_permissions: ["close-daily-sheet"],
        lead_staff_id: null,
        floor_ids: [],
      },
    ],
  };
}

// ------------------------------------------------------------------------------------------------ the kit

export interface SheetKit extends Kit {
  owner: Who;
  storeKeeper: Who;
  /** the open day's `business_day_id` (its BusinessDayOpened event id, C17) */
  business_day_id: string;
  business_date: string;
}

const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};

/** The latest BusinessDayOpened's event id = the `business_day_id` of the open (or last opened) day. */
export function currentBusinessDayId(hub: TestHub): string {
  const id = hub.deps.db
    .prepare(
      `SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`,
    )
    .pluck()
    .get() as string | undefined;
  if (id === undefined) throw new Error("no business day opened");
  return id;
}

/** Takes the Inventory screen off a device's fixture profile (test-hub `legacyProfile`: every screen its hardware offers). */
export function withoutInventoryScreen(hub: TestHub, deviceId: string): void {
  const db = hub.deps.db;
  const row = db.prepare("SELECT screens FROM device_profiles WHERE device_id = ?").get(deviceId) as { screens: string };
  const screens = (JSON.parse(row.screens) as string[]).filter((s) => s !== "inventory");
  db.prepare("UPDATE device_profiles SET screens = ? WHERE device_id = ?").run(JSON.stringify(screens), deviceId);
  loadDeviceProfiles(db);
}

/**
 * A hub (05's fiscal `none`) with sheetDirectory() seeded, sheetMenu()'s day open (KIT_STOCK), a cashier drawer shift on
 * a kiosk and a manager shift (as 08c's startKit), and Owner / Store keeper sessions.
 */
export async function startSheetKit(
  /** the e2e file's own address (a browser reaches the hub only on it); the hub tests give none */
  address?: { advertised_host: string; http_port: number },
): Promise<SheetKit> {
  registerFiscalAdapter(noneAdapter);
  const hub = await createTestHub(address === undefined ? undefined : { config: address });
  if (address !== undefined) {
    // the kit's own commands then carry that address too (the hub's Host check)
    const inject = hub.app.inject.bind(hub.app);
    hub.app.inject = ((o: InjectOptions) => inject({ ...o, headers: { host: `${address.advertised_host}:${address.http_port}`, ...o.headers } })) as typeof hub.app.inject;
  }
  await seedDirectory(hub, await sheetDirectory());
  const { business_date } = openDay(hub, {
    menu: sheetMenu(),
    stock: KIT_STOCK,
  });
  const cashier = signInOn(
    hub,
    STAFF.cashier,
    drawerDevice(hub, "Counter kiosk"),
  );
  ok(
    await post(hub, cashier, "open-shift", "OpenShift", {
      float_minor: 0,
      as_drawer: true,
    }),
    "OpenShift cashier",
  );
  // ⚠️ 08 v1.4.5 S1b-1: the counter has no Inventory screen, so the cashier there holds none of the five
  withoutInventoryScreen(hub, cashier.deviceId);
  const manager = signIn(hub, STAFF.manager);
  ok(
    await post(hub, manager, "open-shift", "OpenShift", {
      float_minor: 0,
      as_drawer: false,
    }),
    "OpenShift manager",
  );
  return {
    hub,
    cashier,
    manager,
    owner: signIn(hub, "S_OWNER"),
    storeKeeper: signIn(hub, STORE.staff),
    business_day_id: currentBusinessDayId(hub),
    business_date,
  };
}

/**
 * The real Close day (08c's closeBusinessDay: shifts counted, CloseBusinessDay as the manager; must answer 200). The next
 * day is not opened ("day D closed, D+1 not opened"). Returns the closed day's ids.
 */
export async function closeSheetDay(
  kit: SheetKit,
): Promise<{ business_day_id: string; business_date: string }> {
  const closed = {
    business_day_id: kit.business_day_id,
    business_date: kit.business_date,
  };
  ok(await closeBusinessDay(kit), "CloseBusinessDay");
  return closed;
}

/** After closeSheetDay: 08c's openNextDay (clock to the next local noon, day opened, shifts), the `inventory` key applied again. The Owner / Store keeper sessions are kept (week TTL; a test hub's
 * device tokens repeat after a few pairings, so the kit pairs no more devices than 08c's openNextDay does). */
export async function openNextSheetDay(
  kit: SheetKit,
): Promise<{ business_day_id: string; business_date: string }> {
  const { business_date } = await openNextDay(kit, kit.business_date);
  useInventory(sheetInventory());
  kit.business_day_id = currentBusinessDayId(kit.hub);
  kit.business_date = business_date;
  return { business_day_id: kit.business_day_id, business_date };
}

/** closeSheetDay then openNextSheetDay. */
export async function nextSheetDay(
  kit: SheetKit,
): Promise<{
  closed: { business_day_id: string; business_date: string };
  opened: { business_day_id: string; business_date: string };
}> {
  const closed = await closeSheetDay(kit);
  return { closed, opened: await openNextSheetDay(kit) };
}

// ------------------------------------------------------------------------------------------------ events

/** The six 08d event definitions (stream `inventory`, §5.3). */
const INVENTORY_EVENTS = {
  GoodsReceived,
  StockTransferReceived,
  WasteRecorded,
  CountRecorded,
  InventoryEntryReversed,
  DailySheetClosed,
} as const;
export type InventoryEventType = keyof typeof INVENTORY_EVENTS;

/**
 * Appends one 08d event through the hub's real writer (`tx.append`): the payload parsed by its §5.3 schema first, stream
 * `inventory`; every projection registered for the event type (h1's group, once built) folds it inside that append, as
 * for a command's event. AD-1 (plan): 08d-1 tests seed a day's sheet with a DailySheetClosed built by dailySheetClosed().
 */
export function appendFixtureEvent(
  hub: TestHub,
  e: { event_type: InventoryEventType; stream_id: string; payload: unknown },
  o: { actor_id?: string | null; device_id?: string } = {},
): PosEvent {
  const def = INVENTORY_EVENTS[e.event_type];
  const payload = def.payload.parse(e.payload) as PosEvent["payload"];
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) =>
    tx.append([
      {
        stream_type: "inventory",
        stream_id: e.stream_id,
        event_type: def.eventType,
        schema_version: def.version,
        payload,
        occurred_at: now,
        actor_id: o.actor_id ?? STAFF.manager,
        device_id: o.device_id ?? "hub",
      },
    ]),
  ).appended[0]!;
}

/** A sheet item (stock_unit from SHEET_STOCK_UNITS unless overridden) with every figure 0 / null (baseline, no cost), `flag` unreliable for `baseline`; override per test. */
export function sheetItem(
  stock_item_id: string,
  o: Partial<DailySheetClosedPayload["items"][number]> = {},
): DailySheetClosedPayload["items"][number] {
  return {
    stock_item_id,
    stock_unit: SHEET_STOCK_UNITS[stock_item_id] ?? "g", // [08d G-7] required on every sheet item
    opening: null,
    received: 0,
    transfer_in: 0,
    user_waste: 0,
    closing: 0,
    closing_raw: 0,
    closing_cooked_equiv: 0,
    actual_usage: null,
    sold: 0,
    comp: 0,
    void_waste: 0,
    staff_meal: 0,
    theoretical_usage: 0,
    sold_after_count_qty: 0,
    variance_qty: null,
    variance_bp: null,
    variance_value_minor: null,
    unit_cost_micro: null,
    unit_cost_source: null,
    cost_from: "close",
    variance_flag: null,
    flag: "unreliable",
    unreliable_reasons: ["baseline"],
    ...o,
  };
}

/** A DailySheetClosed payload for a day (P0.3 schema): the kit's required set, one baseline item per A-item, the hub default settings. */
export function dailySheetClosed(
  day: { business_day_id: string; business_date: string },
  o: Partial<DailySheetClosedPayload> = {},
): DailySheetClosedPayload {
  return DailySheetClosedPayload.parse({
    business_day_id: day.business_day_id,
    business_date: day.business_date,
    period_business_day_ids: [day.business_day_id],
    required: {
      a_item_ids: [...SHEET_A_ITEMS],
      cooked_item_ids: [...SHEET_COOKED_ITEMS],
    },
    settings: { pct_bp: 300, value_minor: "50000" },
    coverage_bp: 10_000,
    items: SHEET_A_ITEMS.map((id) => sheetItem(id)),
    ...o,
  });
}

/** Seeds a sheet for a day: a DailySheetClosed on `sheet:<business_day_id>` through appendFixtureEvent (AD-1). */
export function appendSheet(
  hub: TestHub,
  day: { business_day_id: string; business_date: string },
  o: { payload?: Partial<DailySheetClosedPayload>; actor_id?: string } = {},
): PosEvent {
  return appendFixtureEvent(
    hub,
    {
      event_type: "DailySheetClosed",
      stream_id: `sheet:${day.business_day_id}`,
      payload: dailySheetClosed(day, o.payload),
    },
    o.actor_id === undefined ? {} : { actor_id: o.actor_id },
  );
}
