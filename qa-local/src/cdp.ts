/// <reference types="node" />
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT } from './env';

// QA-only (QA25): reads the page open on the real tablet through the DevTools socket that tools/qa/device.sh cdp
// forwarded (Chrome -> 127.0.0.1:9222, the app's WebView -> :9223). Prints the url, the viewport in CSS px, the device
// pixel ratio, console errors / warnings (replayed: earlier ones too) and, for [text], every visible element whose own
// text has it, with its CSS box and the device-px point to give to `device.sh tap`. Read-only: it never clicks.
//   args: <cdp port> [text] [content bounds "l,t,r,b" in device px, from uiautomator]

type Pw = typeof import('@playwright/test');
const pw = createRequire(join(ROOT, 'apps', 'client', 'package.json'))('@playwright/test') as Pw;

const [portArg, text = '', boundsArg = ''] = process.argv.slice(2);
const port = Number(portArg);

const browser = await pw.chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10_000 });
try {
  const pages = browser.contexts().flatMap((c) => c.pages());
  if (pages.length === 0) throw new Error('no page open');
  let page = pages[0]!;
  for (const p of pages) {
    if ((await p.evaluate(() => document.visibilityState).catch(() => 'hidden')) === 'visible') page = p;
  }
  const s = await page.context().newCDPSession(page);
  const logs: string[] = [];
  s.on('Runtime.consoleAPICalled', (e: { type: string; args: Array<{ value?: unknown; description?: string }> }) => {
    if (e.type === 'error' || e.type === 'warning') logs.push(`${e.type}: ${e.args.map((a) => a.description ?? String(a.value)).join(' ').slice(0, 300)}`);
  });
  s.on('Runtime.exceptionThrown', (e: { exceptionDetails: { text: string; exception?: { description?: string } } }) => {
    logs.push(`exception: ${(e.exceptionDetails.exception?.description ?? e.exceptionDetails.text).split('\n')[0]}`);
  });
  s.on('Log.entryAdded', (e: { entry: { level: string; source: string; text: string; url?: string } }) => {
    if (e.entry.level === 'error' || e.entry.level === 'warning') logs.push(`${e.entry.level} (${e.entry.source}): ${e.entry.text.slice(0, 600)}${e.entry.url ? ` ${e.entry.url}` : ''}`);
  });
  await s.send('Runtime.enable');
  await s.send('Log.enable');
  await new Promise((r) => setTimeout(r, 1500));

  const info = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    innerWidth,
    innerHeight,
    dpr: devicePixelRatio,
    vv: visualViewport === null ? null : { w: visualViewport.width, h: visualViewport.height, top: visualViewport.offsetTop },
    screen: { w: screen.width, h: screen.height },
    orientation: screen.orientation?.type ?? '?',
  }));
  console.log(`page: ${info.url}  "${info.title}"  (${pages.length} page(s) on this socket)`);
  console.log(`viewport: ${info.innerWidth} x ${info.innerHeight} CSS px · dpr ${info.dpr} · visual ${info.vv ? `${Math.round(info.vv.w)} x ${Math.round(info.vv.h)}` : '?'} · screen ${info.screen.w} x ${info.screen.h} CSS px · ${info.orientation}`);

  // where the page's (0,0) is on the screen, device px: the content view's bounds from uiautomator; its bottom edge
  // is the page's bottom (Chrome's toolbar sits above the page inside the same view)
  let origin: { x: number; y: number } | null = null;
  const b = /^(\d+),(\d+),(\d+),(\d+)$/.exec(boundsArg);
  if (b !== null) origin = { x: Number(b[1]), y: Number(b[4]) - Math.round(info.innerHeight * info.dpr) };
  console.log(origin === null ? 'screen origin: unknown (no content bounds)' : `page origin on screen: ${origin.x},${origin.y} device px`);

  console.log(logs.length === 0 ? 'console: no errors or warnings' : `console (${logs.length}):\n  ${logs.slice(-30).join('\n  ')}`);

  if (text !== '') {
    const hits = await page.evaluate((t) => {
      const out: Array<{ tag: string; text: string; x: number; y: number; w: number; h: number }> = [];
      const all = document.querySelectorAll<HTMLElement>('body *');
      for (const el of all) {
        const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
        const label = own || (el.getAttribute('aria-label') ?? '');
        if (!label.toLowerCase().includes(t.toLowerCase())) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight) continue;
        out.push({ tag: el.tagName.toLowerCase(), text: label.slice(0, 60), x: r.x, y: r.y, w: r.width, h: r.height });
        if (out.length >= 25) break;
      }
      return out;
    }, text);
    console.log(hits.length === 0 ? `"${text}": no visible element` : `"${text}": ${hits.length} visible`);
    for (const h of hits) {
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      const tap = origin === null ? '' : ` -> tap ${Math.round(origin.x + cx * info.dpr)} ${Math.round(origin.y + cy * info.dpr)}`;
      console.log(`  <${h.tag}> "${h.text}" css ${Math.round(h.x)},${Math.round(h.y)} ${Math.round(h.w)}x${Math.round(h.h)}${tap}`);
    }
  }
  await s.detach();
} finally {
  // connectOverCDP: close() only drops this connection; the tablet's browser keeps running
  await browser.close();
}
