import { expect, test, type TestInfo } from '@playwright/test';
import { pairAs } from './02a-support';
import { hub } from './02b-support';
import { t1Hub } from './hub-driver';
import { E2E_QR } from './t1-fixture';

// ⚠️ 05 v1.0.44 DB-38 (owner 2026-11-29 DESK-BUILD fix 2, item 1): the customer display's QR image was blocked by the
// hub's CSP (`default-src 'self'` refuses the blob: URL the display makes from the payment-QR route's bytes). A
// `static_qr` mode with an uploaded QR is applied through the hub's own config poll, the order screen's channel sends
// `pay_qr` for it, and the display's <img> must actually load (naturalWidth > 0) with no CSP violation.
// Runs at the counter viewports (kiosk, landscape tablet).

const COUNTER = ['kiosk', 'tablet-landscape'];

test('[05 DB-38; 05a CD-1/CD-2] the customer display shows the payment QR image from the hub (CSP allows exactly it)', async ({ browser }, info: TestInfo) => {
  test.skip(!COUNTER.includes(info.project.name), 'the counter viewports');
  const applied = await t1Hub<{ outcome: string; problem: unknown }>({ kind: 'qrMode', on: true });
  expect(applied.outcome, JSON.stringify(applied.problem)).toBe('applied');
  const context = await browser.newContext({ viewport: info.project.use.viewport ?? null });
  try {
    const page = await context.newPage();
    await pairAs(page, hub().kiosk, 'en');
    // the mode's QR url as the hub lists it (DB-1 `paymentQrUrl`; the listing itself needs a staff session — hub test #65a)
    const qr = { url: `/assets/payment-qr/${E2E_QR.mode_id}?v=${E2E_QR.sha256.slice(0, 12)}` };

    const display = await context.newPage();
    const violations: string[] = [];
    display.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    await display.goto(`${hub().baseURL}/staff/#/customer-display`);
    const screen = display.locator('.cd');
    await expect(screen.getByRole('heading', { name: 'Welcome · خوش آمدید' })).toBeVisible();

    // the order screen's message (channel.ts `payQrDisplay`), sent on the display channel from the same origin
    await page.evaluate((msg) => {
      const ch = new BroadcastChannel('pos-customer-display');
      ch.postMessage(msg);
      ch.close();
    }, { v: 1, kind: 'pay_qr', bill_ref: { order_id: 'O-E2E-QR' }, mode_id: E2E_QR.mode_id, mode_name: E2E_QR.name, amount_minor: 125_000, qr_url: qr.url, lang: 'en' });

    const img = screen.locator('img.cd-qr-img');
    await expect(img).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
    expect(violations).toEqual([]);
    await display.screenshot({ path: info.outputPath('customer-display-qr.png') });
  } finally {
    await context.close();
    const removed = await t1Hub<{ outcome: string; problem: unknown }>({ kind: 'qrMode', on: false });
    expect(removed.outcome, JSON.stringify(removed.problem)).toBe('applied');
  }
});
