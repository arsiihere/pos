import { expect, test } from "@playwright/test";
import {
  hub,
  pairAs,
  runKey,
  signInPass,
  signOut,
  tr,
  withLiveClock,
  type Lang,
} from "./03b-support";

// 03b v1.0.8 §3.6, §6.15, §8, #74, test #40, #41 (Z1): takeover. The kitchen screen is open ;
// its window is closed, so the hub sees the screen drop. After kds_offline_ms (3 s in the
// e2e config) the Pass of the station's point ~~shows "{station} screen offline" with the station's Now rows~~
// ⚠️ 03b v1.0.46 KR3-19: says so in the red strip ("{station} screen is offline — cook its dishes from here", with Give me
// more), and the station's dishes are run from the cards: Start works from the Pass, and so does Reprint (the card's
// printer icon; the station prints too, IR-15, Q-51). No takeover panel. The screen comes back: the red pill goes and
// the Pass says "{station} screen is back" (Q-56).

for (const lang of ["en", "ur"] as Lang[]) {
  test(`[03b §3.6, #74, #40, #41; 03c §3.5 @combined] a screen drops: the Pass takes over its rows, then it is back (${lang})`, async ({
    page,
    browser,
  }, info) => {
    // the hub's clock runs for this flow: the screen is dark after kds_offline_ms of hub time
    await withLiveClock(async () => {
      test.skip(
        !["tablet-landscape", "tablet-portrait"].includes(info.project.name),
        "the Pass runs on a tablet, landscape and portrait",
      );
      const key = runKey("takeover", info, lang);
      const h = hub();
      const station = `Grill ${key}`;
      const screen = h.devices03[`kds:${key}`]!;
      const keys = {
        token: screen.token,
        device_id: screen.device_id,
        device_type: "kds",
      };
      // the kitchen screen: its own browser context, paired (its keys in the pairing store), live with its three rows
      const openScreen = async () => {
        const ctx = await browser.newContext({
          ...info.project.use,
          viewport: { width: 1920, height: 1080 },
        });
        const kds = await ctx.newPage();
        await kds.goto(`${h.baseURL}/kds/`);
        await kds.evaluate(
          (k) =>
            new Promise<void>((resolve) => {
              const open = indexedDB.open("pos-device", 1);
              open.onupgradeneeded = () =>
                open.result.createObjectStore("device");
              open.onsuccess = () => {
                const tx = open.result.transaction("device", "readwrite");
                for (const [key, value] of Object.entries(k))
                  tx.objectStore("device").put(value, key);
                tx.oncomplete = () => resolve();
              };
            }),
          keys,
        );
        await kds.reload();
        await expect(kds.locator("article.kl")).toHaveCount(3);
        return ctx;
      };
      let context = await openScreen();
      try {
        // the Pass tablet of the station's point: no takeover while the screen is up
        await pairAs(
          page,
          { ...h.devices03[`pass:${key}`]!, device_type: "tablet" },
          lang,
        );
        await signInPass(page, "Cook");
        await expect(page.locator("article.pc")).toHaveCount(1);
        const pill = page.locator(".pstrip--r3 [data-offline]");
        await expect(pill).toHaveCount(0);
        // ⚠️ 03b v1.0.46 KR3-19: no takeover panel, ever
        await expect(page.locator("section.tko")).toHaveCount(0);

        // the screen's window closes: the hub sees it drop
        await context.close();
        await expect(pill).toBeVisible({ timeout: 30_000 });
        await expect(pill).toContainText(tr(lang, "pass.r3.offline_strip", { station }).split(" — ")[0]!);
        await expect(page.locator("section.tko")).toHaveCount(0);
        const card = page.locator("article.pc").first();
        // the station's heading on the card: red with ⚠ (KR3-3), its 3 dishes on the card, nothing cut or scrolled (KR3-16)
        await expect(card.locator(".pc__g--off")).toBeVisible();
        const rows = card.locator(".pl.pl--r3");
        await expect(rows).toHaveCount(3);

        // run it from the Pass: Start on the card row, and Reprint (the card's printer icon: this station's ticket)
        const first = rows.first();
        await first.locator(".btn--start").click();
        await expect(first).toHaveAttribute("data-state", "flame", { timeout: 10_000 });
        await expect(first.locator(".btn--done")).toBeVisible();
        await card.locator(".pc__rp").click();
        await expect(
          // ⚠️ 05 v1.0.65 QA10-16 (03c v1.0.22 PQ10-5): one ticket is "Reprinting 1 ticket" (was "1 tickets")
          page.getByText(tr(lang, "print.reprinting_one", { n: "1" })),
        ).toBeVisible();
        // Give me more (was the panel's): on the red pill
        await expect(pill.getByRole("button", { name: tr(lang, "kds.give_more") })).toBeVisible();

        // the screen is back: the takeover ends at once and the Pass says so
        context = await openScreen();
        await expect(pill).toHaveCount(0, { timeout: 60_000 });
        await expect(
          page.getByText(tr(lang, "pass.screen_back", { station })),
        ).toBeVisible();
      } finally {
        await context.close();
        await signOut(page, info, lang);
      }
    });
  });
}
