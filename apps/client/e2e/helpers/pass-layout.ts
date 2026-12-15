import { expect, type Page } from '@playwright/test';

// ⚠️ 03b v1.0.46 KR3-16 (layout (c)): what the Pass e2e checks about where cards sit. Replaces the equal-height grid's
// checks (`data-card-h`, "every card at the one computed height", KQ23-15 (1) / KQ24-10).

/** every place of the grid, in slot order: a card's order id or "gap", with its drawn box (px, the window's) */
export const passBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.pcards > *')].map((el) => {
      const b = el.getBoundingClientRect();
      const id = el.querySelector('article.pc')?.getAttribute('data-order') ?? el.getAttribute('data-order') ?? 'gap';
      return { id, x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
    }),
  );

/** the same boxes relative to the grid (unchanged by the page's scroll or a band that opens above the dock) */
export const passPlaces = (page: Page) =>
  page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>('.pcards')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.pcards > *')].map((el) => {
      const b = el.getBoundingClientRect();
      const id = el.querySelector('article.pc')?.getAttribute('data-order') ?? 'gap';
      return { id, x: Math.round(b.left - grid.left), y: Math.round(b.top - grid.top), w: Math.round(b.width), h: Math.round(b.height) };
    });
  });

/**
 * KR3-16 (2): every card is as tall as its dishes — never cut by its place, nothing inside it scrolls, no "+n more".
 * Called when nothing is mid-change (a height change waits for a finger, KR3-16 (4)).
 */
export async function cardsAsTallAsTheirDishes(page: Page): Promise<void> {
  const r = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.pcards > .pslot > article.pc')].map((c) => {
      const scrolls = [c, ...c.querySelectorAll<HTMLElement>('*')].filter((e) => {
        const s = getComputedStyle(e);
        return (s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1;
      }).length;
      return {
        id: c.getAttribute('data-order'),
        cut: Math.round(c.getBoundingClientRect().height - c.parentElement!.getBoundingClientRect().height),
        scrolls,
        more: c.querySelector('.pc__more') !== null,
      };
    }),
  );
  expect.soft(r.length, 'the grid draws cards').toBeGreaterThan(0);
  for (const c of r) {
    expect.soft(c.cut, `KR3-16: ${c.id} is not cut by its place`).toBeLessThanOrEqual(1);
    expect.soft(c.scrolls, `KR3-16: nothing scrolls inside ${c.id}`).toBe(0);
    expect.soft(c.more, `KR3-16: no "+n more" on ${c.id}`).toBe(false);
  }
}
