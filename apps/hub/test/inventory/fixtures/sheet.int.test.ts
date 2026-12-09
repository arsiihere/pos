// 08 v1.4 Part D §10, S2, §5.3; 08d plan P0.6: smoke tests of the 08d hub test kit (fixtures/sheet.ts). Each helper
// runs once on a real test hub and leaves what its doc says.
import { buildCostInputs, explodeStockItem } from "@pos/domain";
import { DailySheetClosedPayload, type BranchConfig } from "@pos/events";
import { afterEach, describe, expect, it } from "vitest";
import { currentDirectory } from "../../../src/auth/guards";
import { resetFiscalAdapters } from "../../../src/billing/fiscal/port";
import {
  branchConfig,
  swapBranchConfig,
} from "../../../src/sync/branch-config-holder";
import { STAFF } from "../../billing/fixtures";
import {
  appendSheet,
  closeSheetDay,
  nextSheetDay,
  openNextSheetDay,
  SHEET_A_ITEMS,
  SHEET_COOKED_ITEMS,
  SHEET_KEYS,
  startSheetKit,
  STORE,
  STORE_KEEPER_KEYS,
  SX,
  type SheetKit,
} from "./sheet";

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
const inputs = () =>
  buildCostInputs(
    (branchConfig() as BranchConfig & { inventory?: unknown }).inventory,
  );
const dayState = () =>
  (
    kit!.hub.deps.state.get() as {
      business_day: { business_date: string; closed_at: number | null } | null;
    }
  ).business_day;

describe("[08d P0.6] fixtures — the sheet kit", () => {
  it("[08d P0.6] fixtures — the snapshot applies: buildCostInputs returns the 7 named items (+ RICE), the S2 sets, paye's two flags", async () => {
    kit = await startSheetKit();
    const ci = inputs();
    expect(ci.dropped).toBe(0);
    expect([...ci.items.keys()].sort()).toEqual(
      [
        SX.anday,
        SX.beef,
        SX.biryani,
        SX.ghee,
        SX.paye,
        SX.payeCooked,
        SX.rice,
        SX.packet,
      ].sort(),
    );
    const ticked = [...ci.items.values()].filter((i) => i.is_a_item);
    expect(
      ticked
        .filter((i) => i.kind === "ingredient" || i.kind === "packet")
        .map((i) => i.stock_item_id)
        .sort(),
    ).toEqual([...SHEET_A_ITEMS].sort());
    expect(
      ticked.filter((i) => i.kind === "prepared").map((i) => i.stock_item_id),
    ).toEqual([...SHEET_COOKED_ITEMS]);
    expect(ci.items.get(SX.paye)).toMatchObject({
      kind: "ingredient",
      stock_unit: "g",
      must_weigh_on_receipt: true,
      track_piece_count: true,
    });
    expect(ci.items.get(SX.beef)!.must_weigh_on_receipt).toBeUndefined();
    expect(ci.items.get(SX.anday)).toMatchObject({
      kind: "ingredient",
      stock_unit: "piece",
    });
    expect(ci.items.get(SX.packet)).toMatchObject({
      kind: "packet",
      code: "TP-1",
    });
    expect(ci.items.get(SX.biryani)).toMatchObject({
      kind: "prepared",
      stock_unit: "piece",
      is_a_item: false,
    });
    expect(ci.prices.get(SX.packet)).toHaveLength(1);
    // the cooked items explode through their published per_batch recipes (1 piece = a tenth / a twentieth of a batch)
    const paye = explodeStockItem(ci, SX.payeCooked, 1n);
    expect(paye.status).toBe("costed");
    expect([...paye.usage.keys()].sort()).toEqual([SX.ghee, SX.paye]);
    const biryani = explodeStockItem(ci, SX.biryani, 1n);
    expect(biryani.status).toBe("costed");
    expect([...biryani.usage.keys()].sort()).toEqual([SX.ghee, SX.rice]);
  });

  it("[08d P0.6] fixtures — roles resolve their keys: Owner + Manager the five, Store keeper the four, Cashier none", async () => {
    kit = await startSheetKit();
    const dir = currentDirectory(kit.hub.app);
    const held = (staffId: string) =>
      SHEET_KEYS.filter((k) => dir.resolve(staffId, k).grant === "allowed");
    expect(held("S_OWNER")).toEqual([...SHEET_KEYS]);
    expect(held(STAFF.manager)).toEqual([...SHEET_KEYS]);
    expect(held(STORE.staff)).toEqual([...STORE_KEEPER_KEYS]);
    expect(held(STAFF.cashier)).toEqual([]);
    expect(kit.storeKeeper.staffId).toBe(STORE.staff);
  });

  it("[08d P0.6] fixtures — day open / close: the real Close day, then the next day open with the inventory key", async () => {
    kit = await startSheetKit();
    const d1 = kit.business_day_id;
    expect(dayState()).toMatchObject({
      business_date: kit.business_date,
      closed_at: null,
    });
    const closed = await closeSheetDay(kit);
    expect(closed.business_day_id).toBe(d1);
    expect(dayState()!.closed_at).not.toBeNull();
    expect(
      db()
        .prepare(
          `SELECT COUNT(*) FROM events WHERE event_type = 'BusinessDayClosed'`,
        )
        .pluck()
        .get(),
    ).toBe(1);
    const opened = await openNextSheetDay(kit);
    expect(opened.business_day_id).not.toBe(d1);
    expect(opened.business_date > closed.business_date).toBe(true);
    expect(dayState()).toMatchObject({
      business_date: opened.business_date,
      closed_at: null,
    });
    expect(inputs().items.size).toBe(8);
    const again = await nextSheetDay(kit);
    expect(again.closed.business_day_id).toBe(opened.business_day_id);
    expect(kit.business_day_id).toBe(again.opened.business_day_id);
  });

  it("[08d P0.6] fixtures — appendFixtureEvent stores a DailySheetClosed on stream inventory / sheet:<business_day_id>", async () => {
    kit = await startSheetKit();
    const { closed } = await nextSheetDay(kit);
    const e = appendSheet(kit.hub, closed);
    const row = db()
      .prepare(
        "SELECT stream_type, stream_id, event_type, schema_version, actor_id, payload FROM events WHERE event_id = ?",
      )
      .get(e.event_id) as Record<string, unknown>;
    expect(row).toMatchObject({
      stream_type: "inventory",
      stream_id: `sheet:${closed.business_day_id}`,
      event_type: "DailySheetClosed",
      schema_version: 1,
      actor_id: STAFF.manager,
    });
    const payload = DailySheetClosedPayload.parse(
      JSON.parse(row.payload as string),
    );
    expect(payload).toMatchObject({
      business_day_id: closed.business_day_id,
      business_date: closed.business_date,
      period_business_day_ids: [closed.business_day_id],
    });
    expect(payload.items.map((i) => i.stock_item_id)).toEqual([
      ...SHEET_A_ITEMS,
    ]);
  });
});
