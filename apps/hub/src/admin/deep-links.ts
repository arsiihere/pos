import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isLoopback } from '../auth/hub-console.js';
import { clientPrelude, esc, iconSvg, pageHead, tag } from '../lib/page.js';
import { EN } from '../lib/strings.js';

// ⚠️ 00 v1.21 HP-4 (QA27 #16, #79): a browser deep link never answers raw JSON ROUTE_NOT_FOUND. The served pages'
// no-slash forms redirect; any other browser GET outside the API gets an HTML "not on the hub" page.

const ADMIN_PAGES = ['stock', 'kitchen-screens', 'printers', 'fiscal', 'food-cost', 'owner'] as const;
const API_PREFIXES = ['/commands', '/queries', '/admin/commands', '/admin/queries', '/auth', '/admin/auth', '/pair/requests', '/pair/console', '/health', '/ws'];

export function registerDeepLinks(app: FastifyInstance): void {
  const config = { config: { group: 'admin-bootstrap' as const } };
  // the hub's own screen goes to admin (it holds the Hub console, 05a HA-6); a LAN screen to the staff shell
  app.get('/', config, async (request, reply) => reply.redirect(isLoopback(request.ip) ? '/admin' : '/staff/', 302));
  app.get('/admin/', config, async (_request, reply) => reply.redirect('/admin', 302));
  for (const page of ADMIN_PAGES) app.get(`/admin/${page}`, config, async (_request, reply) => reply.redirect(`/admin/${page}/`, 302));
  for (const shell of ['staff', 'kds']) app.get(`/${shell}`, config, async (_request, reply) => reply.redirect(`/${shell}/`, 302));
}

/** HP-4: a browser navigation (GET, Accept text/html) to a path outside the API. */
export function wantsHtmlPage(request: FastifyRequest): boolean {
  if (request.method !== 'GET') return false;
  const accept = request.headers.accept ?? '';
  if (!accept.includes('text/html')) return false;
  const path = request.url.split('?')[0] ?? '';
  return !API_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

export function notFoundPage(): string {
  return `${pageHead({ title: 'notfound.title', theme: 'light' })}
<body class="pos-root">
<main class="pos-screen pos-screen--info">
  <div class="pos-screen__icon">${iconSvg('alert')}</div>
  ${tag('h1', 'pos-screen__title', 'notfound.title')}
  ${tag('p', 'pos-screen__body', 'notfound.body')}
  <div class="pos-row pos-row--center">
    ${tag('a', 'pos-btn pos-btn--primary pos-btn--lg', 'notfound.admin', 'href="/admin"')}
    ${tag('a', 'pos-btn pos-btn--lg', 'notfound.staff', 'href="/staff/"')}
  </div>
</main>
<script>
${clientPrelude()}
</script>
</body>
</html>`;
}

/**
 * QA R3-27 (00 v1.21 HP-4 "never raw JSON"; M45): a browser page refused by the Host guard (the screen uses an address
 * the hub does not accept, e.g. the hub PC's IP changed) gets this page, status 403. It never names the hub's address
 * (00 open question Q13: echoing it to a wrong host "needs a security look first").
 */
// R3-27 attempt 2: the Host guard refuses /ui/*.css under this same address, so the page carries its own few rules
// and the icon its own size; it links no stylesheet.
const HOST_REFUSED_CSS =
  'html,body{margin:0;min-height:100%;background:#fff;color:#1a1a1a;font:16px/1.5 system-ui,sans-serif}' +
  'main{min-height:100vh;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
  'gap:12px;padding:24px;text-align:center;max-width:36rem;margin:0 auto}' +
  'h1{margin:0;font-size:1.5rem}p{margin:0}svg{flex:none;fill:none;stroke:currentColor;stroke-width:2}';

export function hostRefusedPage(): string {
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(EN['hostrefused.title'])}</title>
<style>${HOST_REFUSED_CSS}</style>
</head>
<body class="pos-root" data-code="HOST_NOT_ALLOWED">
<main class="pos-screen pos-screen--info">
  <div class="pos-screen__icon">${iconSvg('link').replace('<svg ', '<svg width="48" height="48" ')}</div>
  ${tag('h1', 'pos-screen__title', 'hostrefused.title')}
  ${tag('p', 'pos-screen__body', 'hostrefused.body')}
  ${tag('p', 'pos-screen__body', 'hostrefused.ask')}
</main>
<script>
${clientPrelude()}
</script>
</body>
</html>`;
}
