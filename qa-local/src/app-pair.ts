/// <reference types="node" />
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { DEVICES, lanIp, PORTS, ROOT, setupState } from './env';

// QA-only (QA25): makes the Capacitor app on the real tablet a kit device (tablet1 | tablet2 | passTablet), as the
// forwarder's /qa/device does for a browser port: the device's pre-paired keys go into the `pos-device` IndexedDB of
// the app's hub origin (http://<LAN_IP>:3300), through the debug build's WebView DevTools socket
// (tools/qa/device.sh cdp app -> 127.0.0.1:9223), then the app opens /pair, whose resumePaired hands the token to native
// (setDeviceToken) and goes on to /staff/. DEMO tokens only.
//   args: <device key>

type Pw = typeof import('@playwright/test');
const pw = createRequire(join(ROOT, 'apps', 'client', 'package.json'))('@playwright/test') as Pw;

const key = process.argv[2] ?? '';
const plan = DEVICES.find((d) => d.key === key && d.type === 'tablet');
if (plan === undefined) throw new Error(`not a kit tablet: '${key}' (tablet1 | tablet2 | passTablet)`);
const keys = setupState().devices[key];
if (keys === undefined) throw new Error(`no pre-paired keys for ${key} (run qa-local/qa.sh setup)`);
const origin = `http://${lanIp()}:${PORTS.hub}`;

const browser = await pw.chromium.connectOverCDP('http://127.0.0.1:9223', { timeout: 10_000 });
try {
  const page = browser.contexts().flatMap((c) => c.pages())[0];
  if (page === undefined) throw new Error('the app has no page open');
  if (!page.url().startsWith(origin + '/')) {
    throw new Error(`the app is on ${page.url()}, not the hub ${origin}: connect the app to ${lanIp()}:${PORTS.hub} first`);
  }
  await page.evaluate(
    (k) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pos-device', 1);
        open.onupgradeneeded = () => {
          if (!open.result.objectStoreNames.contains('device')) open.result.createObjectStore('device');
        };
        open.onsuccess = () => {
          const tx = open.result.transaction('device', 'readwrite');
          for (const [n, v] of Object.entries(k)) tx.objectStore('device').put(v, n);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      }),
    { token: keys.token, device_id: keys.device_id, device_type: keys.device_type },
  );
  // /pair with the keys present = resumePaired: it hands the token to native (setDeviceToken, allowed on /pair
  // only), then opens the staff app
  await page.goto(`${origin}/pair`);
  await page.waitForURL((u) => !u.pathname.startsWith('/pair'), { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(2000);
  console.log(`app paired as ${plan.name} (${keys.device_id}); now on ${page.url()}`);
} finally {
  await browser.close();
}
