// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// R22: reads the real build of `pnpm --filter @pos/client build` (the root `pnpm test` runs it first, S39 a).
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const ENTRIES = [
  { name: 'owner', base: '/owner/', otherFeatures: 'src/features/admin/' },
  { name: 'admin-stock', base: '/admin/stock/', otherFeatures: 'src/features/owner/' },
  // 01d task 41: the staff entry (/staff/) carries neither the owner app nor the stock page
  { name: 'staff', base: '/staff/', otherFeatures: 'src/features/owner/' },
  // 03b W0.4 (00 v1.9.2 §8.2; Q-42, Q-43): the KDS and the two 03b / 03c admin entries
  { name: 'kds', base: '/kds/', otherFeatures: 'src/features/owner/' },
  { name: 'admin-kitchen-screens', base: '/admin/kitchen-screens/', otherFeatures: 'src/features/owner/' },
  { name: 'admin-printers', base: '/admin/printers/', otherFeatures: 'src/features/owner/' },
  // 05 row H-2 (G-17): the fiscal admin shell
  { name: 'admin-fiscal', base: '/admin/fiscal/', otherFeatures: 'src/features/owner/' },
  // 08 v1.4 Part C §8 item 4 (00 row H-1): the Food cost page
  { name: 'admin-food-cost', base: '/admin/food-cost/', otherFeatures: 'src/features/owner/' },
  // 07 v0.9.3 §8 (A4): the hub owner page
  { name: 'admin-owner', base: '/admin/owner/', otherFeatures: 'src/features/owner/' },
  // 13 v1.1 row H-2 (00 HPA): the hub admin Backfill customers page
  { name: 'admin-customers', base: '/admin/customers/backfill/', otherFeatures: 'src/features/owner/' },
  { name: 'admin-table-cards', base: '/admin/table-cards/', otherFeatures: 'src/features/owner/' }, // 02q R12-3
  // 02q §8.1: the guest's page
  { name: 'guest', base: '/g/', otherFeatures: 'src/features/staff/' },
] as const;
// A data: URL (`data:image/svg+xml,…`, `data:font/woff2;base64,…`), not a minified `{data:null}` property.
const DATA_URL_RE = /data:[a-z]+\/[a-z0-9.+-]+[;,]/i;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name));
}

interface ManifestChunk {
  file: string;
  src?: string;
  css?: string[];
  imports?: string[];
  dynamicImports?: string[];
}

describe('client build output', () => {
  it('[01a §10 #113] each entry is self-contained: own files, no inline script, no data: URL, no other entry code, kit CSS only', () => {
    for (const entry of ENTRIES) {
      const dir = join(DIST, entry.name);
      const indexPath = join(dir, 'index.html');
      expect(existsSync(indexPath), indexPath).toBe(true);
      const html = readFileSync(indexPath, 'utf8');

      const refs = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1]!);
      expect(refs.length).toBeGreaterThan(0);
      for (const ref of refs) {
        expect(ref.startsWith(entry.base), `${entry.name}: ${ref}`).toBe(true);
        const rel = normalize(ref.slice(entry.base.length));
        expect(rel.startsWith('..'), `${entry.name}: ${ref}`).toBe(false);
        expect(existsSync(join(dir, rel)), `${entry.name}: ${ref}`).toBe(true);
      }

      for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
        expect(tag, `${entry.name}: ${tag}`).toMatch(/\ssrc="/);
      }

      for (const file of filesUnder(dir).filter((f) => f.endsWith('.css') || f.endsWith('.js'))) {
        expect(readFileSync(file, 'utf8'), file).not.toMatch(DATA_URL_RE);
      }

      const manifest = JSON.parse(readFileSync(join(dir, '.vite', 'manifest.json'), 'utf8')) as Record<string, ManifestChunk>;
      const sources = Object.entries(manifest).flatMap(([key, chunk]) => [key, chunk.src ?? '']).filter((s) => s !== '');
      expect(sources.length).toBeGreaterThan(0);
      for (const src of sources) {
        expect(src.includes(entry.otherFeatures), `${entry.name}: ${src}`).toBe(false);
        if (src.endsWith('.css')) expect(src.includes('packages/ui-kit/'), `${entry.name}: ${src}`).toBe(true);
      }
    }
  });

  it('[01d task 41] the staff build has staff/index.html, its own code and none of the stock page', () => {
    expect(existsSync(join(DIST, 'staff', 'index.html'))).toBe(true);
    const js = filesUnder(join(DIST, 'staff'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    // the page meta the hub serves (staff entry only) and the device-route sign-in
    expect(js).toContain('pos-tenant-id');
    expect(js).toContain('/auth/pin');
    // the stock page's admin queries stay in their own entry
    expect(js).not.toContain('/admin/queries/stock');
  });

  it('[01a S35 d] each dist has an assets/*.woff2 file', () => {
    for (const entry of ENTRIES) {
      const assets = readdirSync(join(DIST, entry.name, 'assets'));
      expect(assets.some((f) => f.endsWith('.woff2')), entry.name).toBe(true);
    }
  });

  it('[02q §8.1] the guest page: first load ≤ 200 KB gzip, without the fonts it may not need', () => {
    const files = filesUnder(join(DIST, 'guest')).filter((f) => /\.(js|css|html)$/.test(f));
    expect(files.reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0)).toBeLessThan(200 * 1024);
  });

  it('[03b §8, IR-23] /kds/ body is .pos-root, never .pos-staff: bundle.css defines .pos-staff as the name-tile grid, which squeezed the whole KDS into one 180 px column', () => {
    const html = readFileSync(fileURLToPath(new URL('../kds/index.html', import.meta.url)), 'utf8');
    const body = /<body[^>]*\bclass="([^"]*)"/.exec(html)?.[1]?.split(/\s+/) ?? [];
    expect(body).not.toContain('pos-staff');
    expect(body).toContain('pos-root');
    const built = readFileSync(join(DIST, 'kds', 'index.html'), 'utf8');
    expect(/<body[^>]*\bclass="([^"]*)"/.exec(built)?.[1]?.split(/\s+/) ?? []).not.toContain('pos-staff');
  });

  it('[03b W0.4] [05 row H-2] vite builds kds, admin-kitchen-screens, admin-printers and admin-fiscal into dist/<entry>/ with base /kds/, /admin/kitchen-screens/, /admin/printers/, /admin/fiscal/', () => {
    const want = { kds: '/kds/', 'admin-kitchen-screens': '/admin/kitchen-screens/', 'admin-printers': '/admin/printers/', 'admin-fiscal': '/admin/fiscal/', 'admin-food-cost': '/admin/food-cost/', 'admin-owner': '/admin/owner/' };
    // the build script builds each entry (`vite build --mode <entry>`)
    const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { scripts: { build: string } };
    const modes = [...pkg.scripts.build.matchAll(/vite build --mode (\S+)/g)].map((m) => m[1]);
    for (const [name, base] of Object.entries(want)) {
      expect(modes, name).toContain(name);
      const html = readFileSync(join(DIST, name, 'index.html'), 'utf8');
      const refs = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1]!);
      expect(refs.some((r) => r.endsWith('.js')), name).toBe(true);
      for (const ref of refs) expect(ref.startsWith(base), `${name}: ${ref}`).toBe(true);
      const manifest = JSON.parse(readFileSync(join(DIST, name, '.vite', 'manifest.json'), 'utf8')) as Record<string, ManifestChunk>;
      const entryChunks = Object.values(manifest).filter((c) => c.src === `${name}/index.html` || c.src === 'index.html');
      expect(entryChunks.length, name).toBe(1);
    }
  });

  it('[07 v0.9.3 §8 code layout] admin-owner carries the hub reads only: no cloudOwnerApi, no cloud route, no owner JWT', () => {
    const js = filesUnder(join(DIST, 'admin-owner'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(js).toContain('owner-home');
    expect(js).not.toContain('/v1/admin/owner-view');
    expect(js).not.toContain('owner_access_token');
    expect(js).not.toContain('owner_refresh_token');
    const manifest = JSON.parse(readFileSync(join(DIST, 'admin-owner', '.vite', 'manifest.json'), 'utf8')) as Record<string, ManifestChunk>;
    const sources = Object.entries(manifest).flatMap(([key, chunk]) => [key, chunk.src ?? '']);
    expect(sources.some((s) => s.includes('src/api/cloud-admin'))).toBe(false);
    // the owner-view layer (pulse-07-owner.css) is in the page's CSS
    const css = filesUnder(join(DIST, 'admin-owner')).filter((f) => f.endsWith('.css')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(css).toContain('.ov-hero');
  });
});
