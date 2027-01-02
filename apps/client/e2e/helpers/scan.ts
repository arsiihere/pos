import type { Page } from '@playwright/test';

/** A scanner's burst: every key in one go, as a scanner sends them (05 QA6-24: keys under 80 ms apart are one burst).
 *  `keyboard.type` waits for the page after each key, so on a slow CI machine the gap grew past 80 ms and the desk took the
 *  rest for a person's typing ("C1POSB" stayed in the box, main be0a6a336). */
export async function scan(page: Page, text: string): Promise<void> {
  await page.evaluate((chars) => {
    for (const key of chars) for (const type of ['keydown', 'keyup']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
  }, [...text]);
}
