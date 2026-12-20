import { describe, expect, it } from 'vitest';
import { EN, UR } from '../src/lib/strings';
import { uiVersion } from '../src/lib/ui-assets';
import { setupPage } from '../src/setup/page';
import { createTestHub } from './helpers/test-hub';

interface PageCase {
  name: string;
  html: () => Promise<string>;
  theme: 'light' | 'dark';
  ids: string[];
  classes?: string[];
}

async function served(url: string): Promise<string> {
  const hub = await createTestHub();
  try {
    return (await hub.app.inject({ method: 'GET', url })).body;
  } finally {
    await hub.close();
  }
}

const PAGES: PageCase[] = [
  { name: '/setup', html: async () => setupPage(), theme: 'light', ids: ['setup'] },
  { name: '/admin/bootstrap', html: () => served('/admin/bootstrap'), theme: 'light', ids: ['login', 'roster'] },
  { name: '/admin/approve', html: () => served('/admin/approve'), theme: 'light', ids: ['screen'] },
  { name: '/pair', html: () => served('/pair'), theme: 'dark', ids: ['screen'], classes: ['display-code'] },
  { name: '/admin', html: () => served('/admin'), theme: 'light', ids: ['screen'] },
];

describe('hub pages on the UI kit', () => {
  it('[00 §10 #136] every page links the kit, is served with lang/dir/theme and pos-root, has one inline script and no remote asset, keeps its ids, looks up only EN keys and masks PINs', async () => {
    const v = uiVersion();
    for (const page of PAGES) {
      const html = await page.html();
      expect(html, page.name).toContain(`<link rel="stylesheet" href="/ui/tokens.css?v=${v}">`);
      expect(html, page.name).toContain(`<link rel="stylesheet" href="/ui/components/bundle.css?v=${v}">`);
      expect(html, page.name).toContain(`<html lang="en" dir="ltr" data-theme="${page.theme}">`);
      expect(html, page.name).toContain('<body class="pos-root">');
      expect(html.match(/<script/g), page.name).toHaveLength(1);
      expect(html, page.name).not.toMatch(/(?:src|href)="https?:/);
      for (const id of page.ids) expect(html, `${page.name} #${id}`).toContain(`id="${id}"`);
      for (const cls of page.classes ?? []) expect(html, `${page.name} .${cls}`).toContain(cls);
      for (const [, key] of html.matchAll(/\bt\('([a-z0-9_.]+)'/gi)) {
        expect(EN, `${page.name} t('${key}')`).toHaveProperty([key as string]);
      }
      for (const input of html.match(/<input[^>]*name="pin"[^>]*>/g) ?? []) {
        expect(input).toContain('type="password"');
        expect(input).toContain('inputmode="numeric"');
      }
      expect(html, page.name).not.toContain('window.prompt');
    }
    // M83: Urdu is a subset of the English keys, so a missing Urdu text falls back to English.
    for (const key of Object.keys(UR)) expect(EN, `UR ${key}`).toHaveProperty([key]);
  });
});

// ⚠️ QA 2026-12-20 (owner manual run): the hub runs under tsx (apps/hub/deploy/hub.service), whose esbuild keepNames
// wraps inner functions in `__name(fn, "name")`. A page script that inlines `fn.toString()` then throws
// `__name is not defined` in the browser (/admin/approve was blank). Every page script defines the helper.
describe('[QA 2026-12-20] inlined functions keep working under tsx keepNames', () => {
  it('every page script defines __name, and a keepNames-style body runs with it', async () => {
    for (const page of PAGES) {
      const html = await page.html();
      const script = html.slice(html.indexOf('<script'), html.indexOf('</script>'));
      expect(script, page.name).toContain('var __name');
    }
    const html = await served('/admin/approve');
    const script = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'));
    const shim = script.slice(script.indexOf('var __name'), script.indexOf('\n', script.indexOf('var __name')));
    const run = new Function(`${shim}\nfunction outer() { const inner = __name(() => 7, "inner"); return inner(); }\nreturn outer();`);
    expect(run()).toBe(7);
  });
});
