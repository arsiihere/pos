import { describe, expect, it } from "vitest";
import { lineShareOf, returnLineText } from "./return-line.js";

describe("[05 v1.0.91 QA26-9] the share of a split receipt line and its text", () => {
  it("lineShareOf: equal { n, k } → 1/n; amount { share_minor } → a part; items / one split / null → none", () => {
    expect(lineShareOf({ n: 2, k: 1 })).toEqual({ kind: "equal", n: 2 });
    expect(lineShareOf({ share_minor: 79_900 })).toEqual({ kind: "amount" });
    expect(
      lineShareOf({ lines: [{ order_item_id: "L1", units: 1 }] }),
    ).toBeNull();
    expect(lineShareOf({ n: 1, k: 1 })).toBeNull();
    expect(lineShareOf(null)).toBeNull();
  });

  it('returnLineText: "½ of 1 × Chicken Karahi — Half" (QA26-9), ⅓ … ⅙, 1/n past 6, "Share of" for an amount split, plain otherwise', () => {
    expect(
      returnLineText("Chicken Karahi — Half", 1, { kind: "equal", n: 2 }),
    ).toBe("½ of 1 × Chicken Karahi — Half");
    expect(
      [3, 4, 5, 6].map((n) => returnLineText("Seekh", 1, { kind: "equal", n })),
    ).toEqual([
      "⅓ of 1 × Seekh",
      "¼ of 1 × Seekh",
      "⅕ of 1 × Seekh",
      "⅙ of 1 × Seekh",
    ]);
    expect(returnLineText("Seekh", 2, { kind: "equal", n: 8 })).toBe(
      "1/8 of 2 × Seekh",
    );
    expect(returnLineText("Seekh", 1, { kind: "amount" })).toBe(
      "Share of 1 × Seekh",
    );
    expect(returnLineText("Seekh", 1, null)).toBe("1 × Seekh");
  });
});
