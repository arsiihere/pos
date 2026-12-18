import { returnLineText } from "@pos/domain";
import { describe, expect, it } from "vitest";
import { entry } from "../audit/test-fixtures";
import { trailRow } from "./data/manager-live";
import type { DeskBill } from "./data/types";
import { receiptShare } from "./model";

// ⚠️ 05 v1.0.91 QA26-9 (docs/reviews/00-qa26.md): one share of an equal split returned read "1 × Chicken Karahi —
// Half" (the whole dish). The desk reads the share from the receipt's split plan and the trail from the audit row's
// `share`, through the same returnLineText the hub's request uses (hub desk-build-returns "[05 v1.0.91 QA26-9]").

const KARAHI = "Chicken Karahi — Half";
const split = (split_no: number, plan: unknown, invoice_id: string | null) => ({
  split_no,
  plan,
  invoice:
    invoice_id === null
      ? null
      : {
          invoice_id,
          invoice_ref: `QAS${split_no}`,
          fiscal_number: null,
          fiscal_state: null,
        },
});

describe("[05 v1.0.91 QA26-9] a returned share of a split line says it is a share", () => {
  it('receiptShare: the receipt\'s own plan — equal → ½ (the "left on" and returned lines); amount → "Share of"; by items or an unknown receipt → the whole line', () => {
    const bill = {
      splits: [split(1, { n: 2, k: 1 }, "I1"), split(2, { n: 2, k: 2 }, "I2")],
    } as unknown as Pick<DeskBill, "splits">;
    expect(returnLineText(KARAHI, 1, receiptShare(bill, "I2"))).toBe(
      "½ of 1 × Chicken Karahi — Half",
    );
    const amount = {
      splits: [split(1, { share_minor: 50_000 }, "I1")],
    } as unknown as Pick<DeskBill, "splits">;
    expect(returnLineText("Seekh", 1, receiptShare(amount, "I1"))).toBe(
      "Share of 1 × Seekh",
    );
    const items = {
      splits: [split(1, { lines: [{ order_item_id: "L1", units: 1 }] }, "I1")],
    } as unknown as Pick<DeskBill, "splits">;
    expect(returnLineText("Seekh", 1, receiptShare(items, "I1"))).toBe(
      "1 × Seekh",
    );
    expect(receiptShare(bill, "NONE")).toBeNull();
  });

  it('the Money trail / Live activity return row: "T1 · ½ of 1 × Chicken Karahi — Half" from the audit row\'s share; no share → "1 × …"', () => {
    const ret = (
      items: Array<{
        name: string;
        units: number;
        share?: { kind: "equal"; n: number } | null;
      }>,
    ) =>
      trailRow(
        entry({
          action: "bill_items_returned",
          subject_type: "bill",
          subject_id: "B1",
          table_code: "T1",
          table_name: "T1",
          bill_identifier: "T1",
          reason: "cold",
          amount_minor: 79_900,
          return_items: items,
          detail_json: JSON.stringify({ return_id: "R1", lines: [] }),
        }),
      )!.bill;
    expect(
      ret([{ name: KARAHI, units: 1, share: { kind: "equal", n: 2 } }]),
    ).toBe("T1 · ½ of 1 × Chicken Karahi — Half");
    expect(ret([{ name: KARAHI, units: 1, share: null }])).toBe(
      "T1 · 1 × Chicken Karahi — Half",
    );
    expect(ret([{ name: KARAHI, units: 1 }])).toBe(
      "T1 · 1 × Chicken Karahi — Half",
    );
  });
});
