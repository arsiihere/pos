import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// S35 a, S39 a: one config, one build per entry (`vite build --mode <entry>` → dist/<entry>/). No plugin.
const ENTRIES: Record<string, string> = {
  owner: '/owner/',
  'admin-stock': '/admin/stock/',
  // 01d task 41: the staff entry (inbox, requests, answer sheet, test alert)
  staff: '/staff/',
  // 03b W0.4 (00 v1.9.2 §8.2; Q-42, Q-43): the KDS (station session) and the 03b / 03c hub admin pages
  kds: '/kds/',
  'admin-kitchen-screens': '/admin/kitchen-screens/',
  'admin-printers': '/admin/printers/',
  // 05 row H-2: the fiscal admin shell (task 31a fills the page)
  'admin-fiscal': '/admin/fiscal/',
  // 08 v1.4 Part C §8 item 4 (00 row H-1): the hub admin Food cost page
  'admin-food-cost': '/admin/food-cost/',
  // 07 v0.9.3 §8 (A4): the hub owner page
  'admin-owner': '/admin/owner/',
  // 13 v1.1 row H-2 (00 HPA): the hub admin Backfill customers page
  'admin-customers': '/admin/customers/backfill/',
  // 12r RA-1: the rider app's screens go into the APK (Capacitor's own origin), so its files name each other relatively
  rider: './',
  // 12r §8.2: the same screens over the stand-in, for e2e and Chrome QA; no hub serves it
  'rider-browser': './',
  'admin-table-cards': '/admin/table-cards/', // 02q R12-3
  // 02q §6.1: the guest's page; its files at /g/assets/ on the guest door, the page itself at /q
  guest: '/g/',
};

export default defineConfig(({ mode }) => {
  const base = ENTRIES[mode];
  if (base === undefined) throw new Error(`unknown client entry mode: ${mode}`);
  return {
    root: fileURLToPath(new URL(`./${mode}/`, import.meta.url)),
    base,
    build: {
      // 12r-plan 2.1: apps/rider's webDir; `cap sync` copies it into the Android project
      outDir: fileURLToPath(new URL(mode === 'rider' ? '../rider/www/' : `./dist/${mode}/`, import.meta.url)),
      emptyOutDir: true,
      manifest: true,
      assetsInlineLimit: 0,
    },
  };
});
