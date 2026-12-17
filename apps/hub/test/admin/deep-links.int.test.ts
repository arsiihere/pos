import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 00 v1.21 HP-4 (QA27 #16, #79): browser deep links never answer raw JSON ROUTE_NOT_FOUND; API paths keep it.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
async function open(): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  return hub;
}
const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
const get = (hub: TestHub, url: string, headers: Record<string, string> = HTML, ip?: string) =>
  hub.app.inject({ method: 'GET', url, headers, ...(ip === undefined ? {} : { remoteAddress: ip }) });

describe('[00 v1.21 HP-4] deep links', () => {
  it('/ → /admin on the hub machine, /staff/ from the LAN', async () => {
    const hub = await open();
    const local = await get(hub, '/', HTML, '127.0.0.1');
    expect(local.statusCode).toBe(302);
    expect(local.headers.location).toBe('/admin');
    const lan = await get(hub, '/', HTML, '192.168.10.7');
    expect(lan.statusCode).toBe(302);
    expect(lan.headers.location).toBe('/staff/');
  });

  it('/admin/ → /admin; /admin/<page> → /admin/<page>/; /staff and /kds → their slash form', async () => {
    const hub = await open();
    const cases: Array<[string, string]> = [
      ['/admin/', '/admin'],
      ['/admin/stock', '/admin/stock/'],
      ['/admin/kitchen-screens', '/admin/kitchen-screens/'],
      ['/admin/printers', '/admin/printers/'],
      ['/admin/fiscal', '/admin/fiscal/'],
      ['/admin/food-cost', '/admin/food-cost/'],
      ['/admin/owner', '/admin/owner/'],
      ['/staff', '/staff/'],
      ['/kds', '/kds/'],
    ];
    for (const [from, to] of cases) {
      const res = await get(hub, from);
      expect(res.statusCode, from).toBe(302);
      expect(res.headers.location, from).toBe(to);
    }
  });

  it('an unknown page in a browser → 404 HTML "This page is not on the hub" with links to Hub admin and Staff screens, never JSON', async () => {
    const hub = await open();
    for (const url of ['/admin/nope', '/settings', '/admin/printers/../x']) {
      const res = await get(hub, url);
      expect(res.statusCode, url).toBe(404);
      expect(res.headers['content-type'], url).toContain('text/html');
      expect(res.body, url).toContain('This page is not on the hub');
      expect(res.body, url).toContain('href="/admin"');
      expect(res.body, url).toContain('href="/staff/"');
      expect(res.body, url).not.toContain('ROUTE_NOT_FOUND');
    }
  });

  it('API paths keep JSON errors; a non-browser request keeps 404 ROUTE_NOT_FOUND', async () => {
    const hub = await open();
    for (const url of ['/queries/nope', '/commands/nope', '/admin/queries/nope', '/admin/commands/nope', '/auth/nope', '/pair/requests/x/y', '/health/x']) {
      const res = await get(hub, url);
      // the API answers JSON (its own guard or ROUTE_NOT_FOUND), never the HTML page
      expect(res.headers['content-type'], url).toContain('application/json');
      expect(typeof res.json().error.code, url).toBe('string');
    }
    const plain = await get(hub, '/settings', { accept: 'application/json' });
    expect(plain.json().error.code).toBe('ROUTE_NOT_FOUND');
  });
});
