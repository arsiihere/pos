import { expect, test } from '@playwright/test';
import { defaultBillingSettings } from '@pos/events';

// 01a v2.13 BD-1 / BD-2 (QA P9-34): the buttons that add a QR / wallet method stay inside their card at this config's four sizes.
for (const lang of ['en', 'ur'] as const)
  test(`Billing: the add buttons stay inside their card · ${lang}`, async ({ page }, info) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('owner_access_token', 'A1');
      sessionStorage.setItem('owner_refresh_token', 'R1');
      sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1'] }));
    });
    const billing = { ...defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }), branch_id: 'B1', version: 'v1' };
    const rule = { effective_from: '2026-01-01', prices_include_tax: false, rounding_step_minor: null, rounding_mode: 'nearest', rounding_applies_to: 'all', mixed_class_rule: 'higher_rate', buyer_id: { threshold_minor: null, accepted_types: [] }, receipt_fiscal: null, catch_up_window_ms: null, credit_support: 'credit_invoice', ref: null };
    const none = { jurisdiction_id: 'none', name: 'No authority', adapter_key: 'none', currency_code: null, rules: [rule], profile_taxes: [], tax_rates: [] };
    await page.route('**/v1/**', (route) => {
      const p = new URL(route.request().url()).pathname;
      const data =
        p === '/v1/admin/branches' ? { branches: [{ branch_id: 'B1', name: 'Branch 1', status: 'active' }] }
        : p.endsWith('/billing') ? { billing }
        : p === '/v1/admin/jurisdictions' ? { jurisdictions: [none] }
        : p === '/v1/admin/menu' ? { can_edit_tenant: true, tax_classes: [], categories: [], items: [], variant_groups: [], next_cursor: null }
        : null;
      return route.fulfill({ status: data === null ? 404 : 200, json: data === null ? { error: { code: 'ROUTE_NOT_FOUND', message: 'audit', details: {}, request_id: 'R' } } : { data } });
    });
    await page.goto(`/owner/?lang=${lang}#/billing`);
    const box = page.locator('.pos-settings__switches').filter({ hasText: /JazzCash|جاز کیش/ });
    await expect(box.locator('.pos-btn')).toHaveCount(3);
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`billing-${lang}.png`) });
    const out = await box.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [...el.querySelectorAll('.pos-btn')].filter((x) => {
        const r = x.getBoundingClientRect();
        return r.left < b.left - 0.5 || r.right > b.right + 0.5 || x.scrollWidth > x.clientWidth + 1;
      }).map((x) => `${x.textContent} ${Math.round(x.getBoundingClientRect().width)} in ${Math.round(b.width)}`);
    });
    expect(out).toEqual([]);
  });
