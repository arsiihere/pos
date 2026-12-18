import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flush, mount, type Mounted } from "../../../test/dom";
import { setLanguage } from "../../i18n";
import type { BillingTransport } from "../billing/api";
import { DeskScreen } from "../desk/DeskScreen";
import { liveFlows } from "../desk/data/flows-live";
import { createFlowsFixture } from "../desk/testing/flows-fake";
import { askedByText, waitingForOf, waitingForText } from "./waiting-for";

// ⚠️ 01d v1.3.41 QA26-5 (docs/reviews/00-qa26.md): a requester's counter names who its request waits for ("waiting for
// Imran"), the hub's `waiting_for` — the same people its frames go to (hub frames.int / request-queries.int tests);
// the table sheet names the requester ("Asked by Bilal"), never "Someone". Each failed before its fix.

const NOW = Date.UTC(2026, 11, 13, 15, 40);
const PKT = 5 * 3_600_000;
let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage("en");
});

describe("[01d v1.3.41 QA26-5] who a waiting request waits for", () => {
  it("waitingForText: one, two, many, none signed in (en and ur)", () => {
    expect(waitingForText(["Imran"])).toBe("waiting for Imran");
    expect(waitingForText(["Imran", "Kashif"])).toBe(
      "waiting for Imran or Kashif",
    );
    expect(waitingForText(["Imran", "Kashif", "Owais", "Zara"])).toBe(
      "waiting for Imran, Kashif or 2 more",
    );
    expect(waitingForText([])).toBe("waiting for a manager to sign in");
    setLanguage("ur");
    expect(waitingForText(["Imran"])).toBe("\u2068Imran\u2069 کا انتظار"); // the name isolated in the RTL line
  });

  it('askedByText: names the requester and who it waits for; never "Someone" (no name → the plain line)', () => {
    expect(askedByText("Bilal", ["Imran"])).toBe(
      "Asked by Bilal · waiting for Imran",
    );
    expect(askedByText("Bilal", undefined)).toBe(
      "Asked by Bilal · a manager answers on their own phone.",
    );
    expect(askedByText("", ["Imran"])).not.toMatch(/Someone/);
    expect(waitingForOf({ waiting_for: ["Imran"] })).toEqual(["Imran"]);
    expect(waitingForOf({})).toBeNull();
  });

  it('the live adapter carries my-requests\' waiting_for; the counter\'s "Your requests waiting" row shows "waiting for Imran · 3 min" and offers no Open', async () => {
    const t: BillingTransport = {
      query: async <T,>() => ({
        ok: true as const,
        data: {
          requests: [
            {
              alert_id: "A1",
              kind: "cash_drop",
              state: "pending",
              raised_at: NOW,
              lock: {},
              waiting_for: ["Imran"],
            },
          ],
        } as T,
      }),
      page: async <T,>() => ({
        ok: true as const,
        data: { data: [] as T, next_cursor: null },
      }),
      command: async <T,>() => ({ ok: true as const, data: {} as T }),
    };
    const live = liveFlows({
      transport: t,
      me: () => null,
      roster: async () => ({ ok: true, data: { staff: [] } }),
      settings: () => null,
    });
    const read = await live.myRequests!();
    expect(read.ok && read.data[0]?.waiting_for).toEqual(["Imran"]);

    const data = createFlowsFixture({
      scenario: "normal",
      now: NOW,
      flows: "none",
    });
    data.myRequests = async () => ({
      ok: true,
      data: [
        {
          alert_id: "A1",
          kind: "cash_drop",
          raised_at: NOW - 3 * 60_000,
          text: "Cash to safe · Sana",
          waiting_for: ["Imran"],
        },
      ],
    });
    m.render(
      <DeskScreen
        data={data}
        flows={data}
        online
        dayOpen
        now={() => NOW}
        utcOffsetMs={PKT}
        drawerName="Counter 1"
      />,
    );
    await flush(8);
    const row = m.container.querySelector("[data-mine] .dk-mine__r");
    expect(row?.querySelector("[data-waiting-for]")?.textContent).toBe(
      `${waitingForText(["Imran"])} · 3 min`,
    );
    expect(
      [...(row?.querySelectorAll("button") ?? [])].map((b) => b.textContent),
    ).not.toContain("Open");
  });
});
