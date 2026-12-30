import { adminEndedLine, adminIdleNote, deviceKindLine, SCREEN_KEYS, screenLabelKey, screensOffered, LISTED_ONLY_SCREENS } from '@pos/domain';
import { encodeCrockford128 } from '../auth/pair-page.js';
import { signInClient } from '../auth/signin-client.js';
import { globalStateClient } from '../lib/global-state.js';
import { hostChecksClient } from '../lifecycle/host-checks-client.js';
import { KEY_CARD_NOT_PRINTED } from '../lifecycle/host-checks.js';
import { clientPrelude, pageHead, scriptJson } from '../lib/page.js';

// 00-S16 … S20 and D01 … D03 (docs/design/handoff/00/00-design.md §1), M86: the hub admin home and its shell.
// Static like /admin/approve (M79): no credentials in the page; the script signs in an admin in this tab and calls
// only §6.7, §6.14–§6.18c. Lists refresh on open and after each action (no WebSocket). 00 v1.9.2 §8.2 (Q-43): also
// 03b's kds-config and 03c's print-queue, once each when home opens, for the Kitchen screens and Printers tiles.
export function adminPage(ctx: {
  tenant_id: string;
  branch_id: string;
  branch_name: string;
  links: { stock: boolean; kitchenScreens: boolean; printers: boolean; fiscal: boolean; foodCost: boolean; ownerView: boolean; customersBackfill: boolean };
  /** 05a v1.0.14 HA-7: the screens each staff device type offers (screensOffered), for the Edit view */
  offered?: Record<string, readonly string[]>;
}): string {
  return `${pageHead({ title: 'admin.title', theme: 'light' })}
<body class="pos-root">
<div class="pos-page" id="screen"></div>
<script>
${encodeCrockford128.toString()}
${adminEndedLine.toString()}
${adminIdleNote.toString()}
${deviceKindLine.toString()}
${clientPrelude()}
${globalStateClient()}
${signInClient()}
const LISTED_ONLY = ${scriptJson(LISTED_ONLY_SCREENS)};
const ctx = ${scriptJson({ ...ctx, offered: ctx.offered ?? { cashier_kiosk: screensOffered('cashier_kiosk'), tablet: screensOffered('tablet'), phone: screensOffered('phone') } })};
const screen = document.getElementById('screen');
const KDS_SILENT_MS = 120000; // Q8: a kitchen screen unseen for 2 min gets a warning
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// ⚠️ 05a v1.0.14 HA-8: every SCREEN_KEYS key, through screenLabelKey (was a hand list missing the 7th key, QA27 #5)
const SCREEN_KEY = ${scriptJson(Object.fromEntries(SCREEN_KEYS.map((key) => [key, screenLabelKey(key)])))};
const state = { health: null, addresses: null, addressNotice: null, editing: null, recovery: false, auth: null, deviceId: null, data: {}, tiles: {}, loadedAt: null, offline: false, notice: null, showRemoved: false, devicesWithRemoved: false, removedCount: null, lockoutsOpen: false, stopReconnect: null, backup: null, backupTimer: null };
function phone() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
}
function view() {
  const name = (location.hash || '').replace(/^#/, '');
  if (name.startsWith('edit=')) return 'edit'; // ⚠️ 05a v1.0.14 HA-7: a device's access settings, in admin
  return ['devices', 'sessions', 'lockouts'].includes(name) ? name : 'home';
}
function editId() {
  return decodeURIComponent((location.hash || '').replace(/^#edit=/, ''));
}
function go(name) {
  state.notice = null;
  state.lockoutsOpen = false;
  location.hash = name === 'home' ? '' : '#' + name;
  render();
}
function permissions() {
  try { return JSON.parse(sessionStorage.getItem('admin_permissions') || '{}'); } catch { return {}; }
}
function can(permission) {
  // Only an explicit true shows anything: a missing key (an older sign-in, an unknown name) is no permission.
  return permissions()[permission] === true;
}
function openDeviceDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pos-device', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('device')) request.result.createObjectStore('device');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function readKey(db, key) {
  return new Promise((resolve) => {
    const read = db.transaction('device').objectStore('device').get(key);
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => resolve(undefined);
  });
}
// ⚠️ 05a v1.0.14 HA-6, 00 v1.21 HP-2: on the hub machine itself (localhost) a tab with no device token, or one the hub
// refuses, claims the Hub console's token (POST /pair/console answers a loopback socket only).
function onHubMachine() {
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);
}
async function claimConsole(db) {
  if (!onHubMachine()) return null;
  let res;
  try {
    res = await call('/pair/console', { method: 'POST' });
  } catch {
    return null;
  }
  if (res.status !== 200) return null;
  const store = (key, value) => new Promise((resolve) => {
    const write = db.transaction('device', 'readwrite').objectStore('device').put(value, key);
    write.onsuccess = () => resolve();
    write.onerror = () => resolve();
  });
  await store('token', res.body.data.device_token);
  await store('device_id', res.body.data.device_id);
  await store('device_type', res.body.data.device_type);
  return res.body.data.device_token;
}
// a token the hub refuses, on the hub machine: claim again and reload (never F02 there)
async function reclaimOnRefused(error) {
  if (!onHubMachine() || !error || (error.code !== 'DEVICE_TOKEN_INVALID' && error.code !== 'DEVICE_REVOKED')) return false;
  const db = await openDeviceDb();
  if ((await claimConsole(db)) === null) return false;
  location.reload();
  return true;
}
function headers() {
  return Object.assign({ 'content-type': 'application/json', 'x-admin-session': sessionStorage.getItem('admin_session_token') }, state.auth);
}
// --- formatting (times, counts and codes stay LTR) ---
function day(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return t('devices.today', { time: hhmm(ts) });
  return d.getDate() + ' ' + MONTHS[d.getMonth()];
}
function ago(ts) {
  if (ts === null || ts === undefined) return t('devices.seen_never');
  const ms = Date.now() - ts;
  if (ms < 30000) return t('devices.seen_now');
  if (ms < 60000) return t('devices.seen_sec', { n: Math.floor(ms / 1000) });
  if (ms < 3600000) return t('devices.seen_min', { n: Math.floor(ms / 60000) });
  return t('devices.seen_hour', { n: Math.floor(ms / 3600000) });
}
function silentKds(device) {
  return device.device_type === 'kds' && device.revoked_at === null && (device.last_seen_at === null || Date.now() - device.last_seen_at > KDS_SILENT_MS);
}
function minutesLeft(until) {
  return Math.max(1, Math.ceil((until - Date.now()) / 60000));
}
function stationName(id) {
  const station = ((state.data.stations && state.data.stations.stations) || []).find((item) => item.station_id === id);
  return station ? station.name : id || '';
}
// Text with one LTR part, e.g. "until {time}".
function mixed(tag, className, key, vars, ltrName) {
  const el = node(tag, className);
  const parts = T[key].split('{' + ltrName + '}');
  const plain = Object.assign({}, vars);
  delete plain[ltrName];
  el.appendChild(document.createTextNode(fill(parts[0], plain)));
  if (parts.length > 1) {
    el.appendChild(ltr(String(vars[ltrName])));
    el.appendChild(document.createTextNode(fill(parts[1], plain)));
  }
  return el;
}
function fill(text, vars) {
  let out = text;
  for (const name of Object.keys(vars || {})) out = out.split('{' + name + '}').join(String(vars[name]));
  return out;
}
function button(label, className, iconName, onClick) {
  const b = node('button', 'pos-btn' + (className ? ' ' + className : ''));
  b.type = 'button';
  if (iconName) b.appendChild(icon(iconName));
  b.appendChild(document.createTextNode(label));
  b.addEventListener('click', onClick);
  return b;
}
function link(label, className, iconName, target) {
  const a = node('a', 'pos-btn' + (className ? ' ' + className : ''));
  a.href = target.startsWith('/') ? target : '#' + target;
  if (iconName) a.appendChild(icon(iconName));
  a.appendChild(document.createTextNode(label));
  if (!target.startsWith('/')) a.addEventListener('click', (event) => { event.preventDefault(); go(target); });
  return a;
}
// --- data ---
// ⚠️ Changed by 00 v1.21 (HP-6, QA28 #43): every list load also re-reads who is signed in and what they may do ('me').
const NEEDS = {
  home: ['devices', 'sessions', 'lockouts', 'me'],
  devices: ['devices', 'stations', 'me'],
  sessions: ['sessions', 'stations', 'me'],
  lockouts: ['lockouts', 'staff', 'me'],
  edit: ['devices', 'points', 'me'],
};
async function load(names) {
  const urls = { devices: '/admin/queries/devices' + (state.showRemoved ? '?include_revoked=true' : ''), sessions: '/admin/queries/sessions', lockouts: '/admin/queries/lockouts', staff: '/admin/queries/staff', stations: '/admin/queries/stations', points: '/admin/queries/kds-config', me: '/admin/queries/admin-session' };
  let results;
  try {
    results = await Promise.all(names.map((name) => call(urls[name], { headers: headers() })));
  } catch {
    setOffline(true);
    return false;
  }
  setOffline(false);
  for (let i = 0; i < names.length; i += 1) {
    const res = results[i];
    if (res.status === 200) {
      state.data[names[i]] = res.body.data;
      if (names[i] === 'devices') state.devicesWithRemoved = state.showRemoved;
      if (names[i] === 'me' && res.body.data && res.body.data.permissions) {
        sessionStorage.setItem('admin_permissions', JSON.stringify(res.body.data.permissions));
        if (res.body.data.display_name) sessionStorage.setItem('admin_name', res.body.data.display_name);
      }
      continue;
    }
    const error = res.body.error || {};
    if (error.code === 'ADMIN_SESSION_REQUIRED') {
      await sessionGone(error);
      return load(names);
    }
    if (error.code === 'PERMISSION_DENIED') {
      await signIn();
      return load(names);
    }
    if (globalScreen(error, {}, { pairAgain: () => { location.href = '/pair'; } })) return false;
  }
  state.loadedAt = Date.now();
  return true;
}
function setOffline(on) {
  state.offline = on;
  if (!on) {
    if (state.stopReconnect) state.stopReconnect();
    state.stopReconnect = null;
    return;
  }
  if (state.stopReconnect) return;
  state.stopReconnect = startReconnect(
    () => fetch('/health', { cache: 'no-store' }).then(() => true),
    async () => {
      state.stopReconnect = null;
      await load(NEEDS[view()]);
      paint();
    },
  );
}
// commandId: one per user action, so Try again after "Hub busy" (00-F05) repeats the same command.
async function command(name, type, payload, commandId) {
  const id = commandId || newCommandId();
  // §8.4 / 00-F05: one silent retry after retry_after_ms (same command_id), then the caller shows "Hub busy".
  for (let attempt = 0; ; attempt += 1) {
    let res;
    try {
      res = await call('/admin/commands/' + name, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          command_id: id,
          tenant_id: ctx.tenant_id,
          branch_id: ctx.branch_id,
          command_type: type,
          payload,
          occurred_at: Date.now(),
          actor_id: sessionStorage.getItem('admin_staff_id'),
          device_id: state.deviceId,
        }),
      });
    } catch {
      setOffline(true);
      paint();
      return null;
    }
    if (res.status === 200) return { result: res.body.data.result };
    const error = res.body.error || { code: 'INTERNAL_ERROR' };
    if (error.code === 'ADMIN_SESSION_REQUIRED') {
      await sessionGone(error);
      return null;
    }
    if (error.code === 'SERVICE_UNAVAILABLE') {
      const details = error.details || {};
      const wait = Math.min(details.retry_after_ms > 0 ? details.retry_after_ms : 1000, 5000);
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      state.busyWait = wait;
      return { error };
    }
    if (globalScreen(error, {}, { pairAgain: () => { location.href = '/pair'; } })) return null;
    return { error };
  }
}
// --- shell ---
function initials(name) {
  return String(name || '').split(' ').filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
}
function avatar(text) {
  const mark = node('i', 'pos-avatar', text);
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}
function nav(current) {
  const box = node('nav', 'pos-sidenav');
  box.setAttribute('aria-label', t('admin.title'));
  const brand = node('div', 'pos-sidenav__brand');
  brand.appendChild(avatar(initials(ctx.branch_name)));
  const names = node('div');
  names.appendChild(node('strong', '', ctx.branch_name));
  names.appendChild(node('span', '', t('admin.title')));
  brand.appendChild(names);
  box.appendChild(brand);
  const counts = {
    devices: state.data.devices ? state.data.devices.devices.filter((d) => d.revoked_at === null).length : null,
    sessions: state.data.sessions ? state.data.sessions.sessions.length : null,
    lockouts: lockoutCount(),
  };
  const item = (name, iconName, key) => {
    const a = node('a', 'pos-sidenav__item');
    a.href = name === 'home' ? '#' : '#' + name;
    if (name === current) a.setAttribute('aria-current', 'page');
    a.appendChild(icon(iconName));
    a.appendChild(document.createTextNode(t(key)));
    if (counts[name] !== null && counts[name] !== undefined) {
      const small = node('small');
      small.appendChild(ltr(String(counts[name])));
      a.appendChild(small);
    }
    a.addEventListener('click', (event) => { event.preventDefault(); go(name); });
    box.appendChild(a);
  };
  item('home', 'grid', 'admin.title');
  item('devices', 'screen', 'admin.nav_devices');
  item('sessions', 'user', 'admin.nav_sessions');
  item('lockouts', 'lock', 'admin.nav_lockouts');
  const others = otherLinks('pos-sidenav__item');
  if (others.length > 0) {
    box.appendChild(node('span', 'caption', t('admin.nav_other')));
    for (const other of others) box.appendChild(other);
  }
  // 00-S20 (Pulse): the signed-in name and "Branch hub · {host}" sit in the side-nav foot.
  const foot = node('div', 'pos-sidenav__foot');
  const who = node('div', 'pos-sidenav__who');
  const name = sessionStorage.getItem('admin_name') || '';
  who.appendChild(avatar(initials(name)));
  const lines = node('div');
  lines.appendChild(node('b', '', name));
  lines.appendChild(mixed('span', '', 'admin.branch_line', { host: location.host || '' }, 'host'));
  // 05a v1.0.14 HA-3: the session's own idle timeout, as /admin/auth returned it (shown = stored)
  const ttl = Number(sessionStorage.getItem('admin_idle_ttl_ms'));
  if (ttl > 0) {
    const note = node('span', 'caption', adminIdleNote(ttl, t('admin.idle_note')));
    note.dataset.adminIdle = String(ttl);
    lines.appendChild(note);
  }
  who.appendChild(lines);
  foot.appendChild(who);
  foot.appendChild(button(t('admin.sign_out'), '', 'logout', signOut));
  box.appendChild(foot);
  return box;
}
function stockLink(className) {
  const stock = node('a', className);
  stock.href = '/admin/stock/';
  stock.appendChild(icon('box'));
  stock.appendChild(document.createTextNode(t('admin.nav_stock')));
  return stock;
}
// 00 v1.9.2 §8.2 (Q-43): the 03b / 03c admin pages, shown when the hub serves the build and the admin has
// manage-devices (both pages need it). 00 v1.12 row H-2: the Fiscal page, shown by manage-fiscal-settings; its page
// body is 05's, so the tile has no status query. 08c (00 row H-1, M89): the Food cost page, shown by view-reports (true
// for an allowed or requires_approval grant; a sign-in without the key hides it); its figures are the page's own reads.
const MODULE_PAGES = [
  { name: 'kitchenScreens', href: '/admin/kitchen-screens/', icon: 'screen', key: 'admin.nav_kitchen_screens', query: '/admin/queries/kds-config', permission: 'manage-devices' },
  { name: 'printers', href: '/admin/printers/', icon: 'printer', key: 'admin.nav_printers', query: '/admin/queries/print-queue', permission: 'manage-devices' },
  { name: 'fiscal', href: '/admin/fiscal/', icon: 'lock', key: 'admin.nav_fiscal', query: null, permission: 'manage-fiscal-settings' },
  { name: 'foodCost', href: '/admin/food-cost/', icon: 'gauge', key: 'admin.nav_food_cost', query: null, permission: 'view-reports' },
  // 07 §8 (A1): the Owner view page; its tile line is the owner sync status (§7.4)
  { name: 'ownerView', href: '/admin/owner/', icon: 'chart', key: 'admin.nav_owner_view', query: '/admin/queries/owner-sync-status', permission: 'view-reports' },
  // ⚠️ 13 v1.1 row H-2 (00 HPA; owner 13-Q5): Backfill customers, under the other jobs (Tools); no status query. Its
  // command needs access-hub-admin, which every admin sign-in has (guards.ts hasAdmin), so permission null = any admin.
  { name: 'customersBackfill', href: '/admin/customers/backfill/', icon: 'user', key: 'admin.nav_customers_backfill', query: null, permission: null },
  // 02q R12-3: the QR cards of the tables
  { name: 'tableCards', href: '/admin/table-cards/', icon: 'grid', key: 'admin.nav_table_cards', query: null, permission: 'manage-devices' },
];
function modulePages() {
  return MODULE_PAGES.filter((p) => ctx.links[p.name] === true && (p.permission === null || can(p.permission)));
}
function otherLinks(className) {
  const links = ctx.links.stock ? [stockLink(className)] : [];
  for (const p of modulePages()) {
    const a = node('a', className);
    a.href = p.href;
    a.appendChild(icon(p.icon));
    a.appendChild(document.createTextNode(t(p.key)));
    links.push(a);
  }
  return links;
}
// Each tile reads its query once when home opens; a 404 / 403 / no answer → the tile without a status line.
// 10 §8, A30, A25: the hub checks and the address banner come from /health (not a guest here: full fields)
async function loadHealth() {
  try {
    const res = await call('/health', { cache: 'no-store' });
    state.health = res.status === 200 && res.body.data ? res.body.data : null;
  } catch {
    state.health = null;
  }
}
// 10 §8, A22a, row B-2 (05 v1.0.97 B-2): the backup state banner from GET /admin/backup/status (AD-4's admin twin);
// "running" is read again every 3 s while home is open, until it ends; a refused or missing read → no banner
const BACKUP_READ_MS = 3000;
async function loadBackup() {
  try {
    const res = await call('/admin/backup/status', { headers: headers(), cache: 'no-store' });
    state.backup = res.status === 200 && res.body.data ? res.body.data : null;
  } catch {
    state.backup = null;
  }
}
function watchBackup() {
  if (state.backupTimer || !state.backup || state.backup.state !== 'running') return;
  state.backupTimer = setTimeout(async () => {
    state.backupTimer = null;
    if (view() !== 'home') return;
    await loadBackup();
    if (view() === 'home') paint();
    watchBackup();
  }, BACKUP_READ_MS);
}
function backupReason(code) {
  const key = 'admin.backup.r.' + (code || 'unknown');
  if (Object.prototype.hasOwnProperty.call(T, key)) return t(key);
  const words = String(code || 'unknown');
  return words.charAt(0).toUpperCase() + words.slice(1).replace(/_/g, ' ');
}
function backupBanner() {
  const b = state.backup;
  if (!b) return null;
  if (b.state === 'running') return banner('warn', t('admin.backup.state_running'), '', 'backup_state', 'clock');
  if (b.state === 'done') return banner('ok', t('admin.backup.state_done'), '', 'backup_state');
  if (b.state === 'due') return banner('warn', t('admin.backup.state_due'), '', 'backup_state', 'alert');
  if (b.state === 'local_only') return banner('warn', t('admin.backup.state_local_only', { reason: backupReason(b.reason) }), '', 'backup_state', 'alert');
  return banner('danger', t('admin.backup.state_failed'), '', 'backup_state');
}
function backupAgeRed() {
  const rows = state.health && Array.isArray(state.health.host_checks) ? state.health.host_checks : [];
  return rows.filter((row) => typeof row.id === 'string' && row.id.indexOf('backup_age_') === 0 && row.level === 'red');
}
${hostChecksClient()}
function hostChecksPanel() {
  const rows = state.health && Array.isArray(state.health.host_checks) ? state.health.host_checks : [];
  if (rows.length === 0) return null;
  const box = node('section', 'pos-admin__section');
  box.name = 'host_checks';
  box.appendChild(node('h2', 'heading', t('admin.host.checks_title')));
  for (const line of hostCheckLines(rows)) box.appendChild(line);
  if (can('manage-devices')) box.appendChild(hubAddressControl());
  return box;
}
function hubAddressControl() {
  const box = node('div', '');
  if (state.addressNotice) box.appendChild(banner('ok', state.addressNotice));
  if (state.addresses === null) {
    const open = button(t('admin.host.change_address'), '', 'reload', async () => {
      const res = await call('/admin/queries/hub-addresses', { headers: headers() }).catch(() => null);
      state.addresses = res && res.status === 200 ? res.body.data.addresses : [];
      paint();
    });
    open.name = 'change_hub_address';
    box.appendChild(open);
    return box;
  }
  box.appendChild(node('p', 'caption', t(state.addresses.length === 0 ? 'admin.host.no_addresses' : 'admin.host.choose_address')));
  for (const address of state.addresses) {
    const pick = button(address, '', null, async () => {
      setBusy(pick, true);
      const done = await command('set-hub-address', 'SetHubAddress', { advertised_host: address });
      setBusy(pick, false);
      if (done === null) return;
      state.addresses = null;
      state.addressNotice = t('admin.host.address_changed', { host: done.result.advertised_host });
      await loadHealth();
      paint();
    });
    pick.name = 'hub_address_' + address;
    box.appendChild(pick);
  }
  return box;
}
// 10 §8, A23: "Backup key card not printed" while /health's key_card row says so (and not confirmed in this tab)
function keyCardNotPrinted() {
  if (state.keyCard && state.keyCard.confirmed) return false;
  const rows = state.health && Array.isArray(state.health.host_checks) ? state.health.host_checks : [];
  const row = rows.find((r) => r.id === 'key_card');
  return Boolean(row) && row.detail === ${JSON.stringify(KEY_CARD_NOT_PRINTED)};
}
// 10 §8, A23: Backup → Print key card: an active LAN printer (03c's print-config), print-key-card (sent straight to it,
// nothing stored), then the last 4 characters of the card (ConfirmKeyCard).
function keyCardSection() {
  const k = state.keyCard || (state.keyCard = { printers: null, sent: false, notice: null, error: null, confirmed: false });
  const box = node('section', 'pos-admin__section');
  box.name = 'key_card';
  box.appendChild(node('h2', 'heading', t('admin.backup.title')));
  if (k.notice) box.appendChild(banner('ok', k.notice));
  if (k.error) box.appendChild(banner('danger', k.error));
  if (k.sent) {
    const input = node('input', 'pos-input');
    input.name = 'key_card_last4';
    input.setAttribute('maxlength', '4');
    input.setAttribute('autocomplete', 'off');
    box.appendChild(node('p', 'caption', t('admin.backup.key_card_last4')));
    box.appendChild(input);
    const ok = button(t('admin.backup.key_card_confirm'), 'pos-btn--primary', 'check', async () => {
      setBusy(ok, true);
      const done = await command('confirm-key-card', 'ConfirmKeyCard', { last4: input.value });
      setBusy(ok, false);
      if (done === null) return;
      if (done.error) {
        k.error = done.error.code === 'KEY_CARD_MISMATCH' ? t('admin.backup.key_card_mismatch') : errorText(done.error);
        paint();
        return;
      }
      state.keyCard = { printers: null, sent: false, notice: t('admin.backup.key_card_confirmed'), error: null, confirmed: true };
      await loadHealth();
      paint();
    });
    ok.name = 'key_card_confirm';
    box.appendChild(ok);
    return box;
  }
  if (k.printers === null) {
    const open = button(t('admin.backup.print_key_card'), '', 'printer', async () => {
      const res = await call('/admin/queries/print-config', { headers: headers() }).catch(() => null);
      const all = res && res.status === 200 && res.body.data && Array.isArray(res.body.data.printers) ? res.body.data.printers : [];
      k.printers = all.filter((p) => p.connection === 'lan' && p.archived_at === null);
      k.notice = null;
      k.error = null;
      paint();
    });
    open.name = 'print_key_card';
    box.appendChild(open);
    return box;
  }
  box.appendChild(node('p', 'caption', t(k.printers.length === 0 ? 'admin.backup.no_lan_printer' : 'admin.backup.choose_printer')));
  for (const p of k.printers) {
    const pick = button(p.name, '', 'printer', async () => {
      setBusy(pick, true);
      let res = null;
      try {
        res = await call('/admin/commands/print-key-card', { method: 'POST', headers: headers(), body: JSON.stringify({ printer_id: p.printer_id }) });
      } catch {
        setOffline(true);
      }
      setBusy(pick, false);
      if (res !== null && res.status === 200) {
        k.sent = true;
        k.error = null;
      } else if (res !== null) {
        const error = res.body.error || { code: 'INTERNAL_ERROR' };
        if (error.code === 'ADMIN_SESSION_REQUIRED') return sessionGone(error);
        k.error = error.code === 'KEY_CARD_NOT_PRINTED' ? t('admin.backup.key_card_not_sent', { printer: p.name }) : errorText(error);
      }
      paint();
    });
    pick.name = 'key_card_printer_' + p.printer_id;
    box.appendChild(pick);
  }
  return box;
}
// 10 §8, A24d, A24e (task 10b): the restore hold. /health.restore_held → the banner on admin home; with
// close-business-day the Confirm (GET /admin/queries/restore-hold for the backup's time and age, the date question
// and the second confirmation; ConfirmRestore with the two paper numbers).
async function loadRestore() {
  state.restore = state.restore || { view: null, dateOk: null, step: null, notice: null, error: null, large: false };
  if (!(state.health && state.health.restore_held === true) || !can('close-business-day')) {
    state.restore.view = null;
    return;
  }
  const res = await call('/admin/queries/restore-hold', { headers: headers() }).catch(() => null);
  state.restore.view = res && res.status === 200 && res.body.data && res.body.data.held === true ? res.body.data : null;
}
function restoreHeld() {
  return Boolean(state.health && state.health.restore_held === true);
}
function restoreAge(v) {
  const h = Math.floor(v.age_ms / 3600000);
  return h < 24 ? t('admin.restore.age_hours', { n: h }) : t('admin.restore.age_days', { n: Math.floor(h / 24) });
}
function restoreSection() {
  const r = state.restore;
  const v = r.view;
  const box = node('section', 'pos-admin__section');
  box.name = 'restore_confirm';
  box.appendChild(node('h2', 'heading', t('admin.restore.title')));
  const d = new Date(v.backup_at);
  box.appendChild(node('p', '', t('admin.restore.backup_at', { date: d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(), time: hhmm(v.backup_at), age: restoreAge(v) })));
  if (r.error) box.appendChild(banner('danger', r.error));
  if (!v.clock_trusted && r.dateOk !== true) {
    const today = new Date(v.confirm_at);
    const q = node('p', '', t('admin.restore.date_question', { date: today.getDate() + ' ' + MONTHS[today.getMonth()] + ' ' + today.getFullYear() }));
    q.name = 'restore_date_question';
    box.appendChild(q);
    if (r.dateOk === false) {
      box.appendChild(banner('warn', t('admin.restore.date_fix')));
      return box;
    }
    const yes = button(t('admin.restore.date_yes'), 'pos-btn--primary', 'check', () => { r.dateOk = true; paint(); });
    yes.name = 'restore_date_yes';
    const no = button(t('admin.restore.date_no'), '', '', () => { r.dateOk = false; paint(); });
    no.name = 'restore_date_no';
    box.appendChild(yes);
    box.appendChild(no);
    return box;
  }
  const send = async (b, o) => {
    const read = (name) => {
      const raw = String(r.inputs[name].value || '').trim();
      return raw === '' ? null : /^[0-9]+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
    };
    const sale = read('sale');
    const credit = read('credit');
    if (sale === undefined || credit === undefined || (!o.none && (sale === null || credit === null))) {
      r.error = t('admin.restore.number_invalid');
      return paint();
    }
    const payload = { highest_sale_on_paper: sale, highest_credit_on_paper: credit, none_found_confirmed: o.none, old_backup_confirmed: o.second === true, confirm_large: o.large === true };
    setBusy(b, true);
    const done = await command('confirm-restore', 'ConfirmRestore', payload);
    setBusy(b, false);
    if (done === null) return;
    if (done.error) {
      // 10 v0.21 §9: 422 RESTORE_CONFIRMATION_REQUIRED names the missing confirmation in needed
      const needed = done.error.code === 'RESTORE_CONFIRMATION_REQUIRED' && done.error.details ? done.error.details.needed : null;
      if (needed === 'confirm_large') {
        // 10 v0.23 BR-40: caused only by a damaged restores.json → its own text
        r.step = { large: true, damaged: done.error.details.record_damaged === true, payload: o };
        r.error = null;
      } else if (needed === 'old_backup_confirmed') {
        r.step = { second: true, payload: o };
        r.error = null;
      } else r.error = done.error.code === 'RESTORE_NOT_HELD' ? t('errors.RESTORE_NOT_HELD') : errorText(done.error);
      return paint();
    }
    r.view = null;
    r.step = null;
    r.error = null;
    r.notice = t('admin.restore.confirmed', { n: done.result.next.sale });
    await loadHealth();
    paint();
  };
  r.inputs = r.inputs || {};
  // 10 v0.23 BR-34: without a fresh clock-ok the jump is 50 000 bigger; the screen names it
  if (!v.clock_trusted) box.appendChild(node('p', '', t('admin.restore.jump_untrusted', { n: v.jump })));
  box.appendChild(node('p', 'caption', t('admin.restore.paper_help')));
  for (const [name, key] of [['sale', 'admin.restore.sale_number'], ['credit', 'admin.restore.credit_number']]) {
    const old = r.inputs[name];
    const input = node('input', 'pos-input');
    input.name = 'restore_' + name;
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('autocomplete', 'off');
    if (old) input.value = old.value;
    r.inputs[name] = input;
    box.appendChild(node('p', 'caption', t(key)));
    box.appendChild(input);
  }
  if (r.step && r.step.large) {
    box.appendChild(banner('warn', t(r.step.damaged ? 'admin.restore.record_damaged' : 'admin.restore.large')));
    const large = button(t(r.step.damaged ? 'admin.restore.record_damaged_go' : 'admin.restore.large_go'), 'pos-btn--primary', 'check', () => send(large, Object.assign({}, r.step.payload, { large: true })));
    large.name = 'restore_large';
    box.appendChild(large);
    return box;
  }
  if (r.step && r.step.second) {
    box.appendChild(banner('warn', v.old_backup ? t('admin.restore.second_old', { n: v.days }) : t('admin.restore.second_clock')));
    const second = button(t('admin.restore.second_go'), 'pos-btn--primary', 'check', () => send(second, Object.assign({}, r.step.payload, { second: true })));
    second.name = 'restore_second';
    box.appendChild(second);
    return box;
  }
  const go = button(t('admin.restore.confirm'), 'pos-btn--primary', 'check', () => send(go, { none: false }));
  go.name = 'restore_go';
  const none = button(t('admin.restore.none_found'), '', '', () => {
    // A24e: "none found" with an old backup or an unchecked date asks a second time before anything is sent
    if (v.second_confirmation) {
      r.step = { second: true, payload: { none: true } };
      return paint();
    }
    return send(none, { none: true });
  });
  none.name = 'restore_none';
  box.appendChild(go);
  box.appendChild(none);
  return box;
}
async function loadTiles() {
  const pages = modulePages().filter((p) => p.query !== null);
  const results = await Promise.all(pages.map((p) => call(p.query, { headers: headers() }).catch(() => null)));
  state.tiles = {};
  pages.forEach((p, i) => {
    const res = results[i];
    state.tiles[p.name] = res && res.status === 200 ? res.body.data : null;
  });
}
function plural(key, n) {
  return n === 1 ? t(key + '_one') : t(key, { n });
}
// Status line: Kitchen screens = screens · Pass tablets, chip offline screens (else warnings); Printers = printers ·
// waiting, chip the first printer out of paper or offline.
// A malformed reply (a 200 without the expected fields) → the tile without a status line, never a broken page.
const NO_LINE = { num: null, small: null, chipNode: null };
function tileLine(name, data) {
  try {
    if (name === 'kitchenScreens') {
      const screens = data.stations.reduce((all, s) => all.concat(s.screens), []);
      const offline = screens.filter((s) => s.state === 'offline').length;
      const pass = data.pass_tablets.length;
      const chipNode = offline > 0 ? chip('danger', 'screen', plural('admin.kitchen_offline', offline))
        : data.warnings.length > 0 ? chip('warn', 'alert', plural('admin.kitchen_warnings', data.warnings.length)) : null;
      return { num: String(screens.length), small: pass === 1 ? t('admin.tile_kitchen_one') : t('admin.tile_kitchen', { pass }), chipNode };
    }
    if (name === 'ownerView') return ownerSyncLine(data);
    const waiting = data.printers.reduce((sum, p) => sum + p.waiting, 0);
    const problem = data.printers.find((p) => p.status === 'paper_out' || p.status === 'offline');
    const chipNode = problem ? chip('danger', 'printer', t('admin.printer_problem', { name: problem.name, problem: t(problem.status === 'paper_out' ? 'admin.printer_paper_out' : 'admin.printer_offline') })) : null;
    return { num: String(data.printers.length), small: t('admin.tile_printers', { waiting }), chipNode };
  } catch {
    return NO_LINE;
  }
}
// 07 §7.4 (A1): "Up to date · N min ago" (last_ok_at), each with "· last sent HH:MM" (Q07-31) / "Offline since …" (status_at) / "Key refused" / "Reset required" /
// "Starting"; set-aside docs: "1 day / N days not accepted", or "may need Reset" when one is STALE (G-8) — the main line of an
// ok hub (v0.9.6 Q07-60), a chip beside any other state. Anything else → no line.
const OWNER_SYNC_STATES = ['ok', 'offline', 'unauthorized', 'reset_required'];
// v0.9.4 §7.4 (Q07-31, owner 2026-12-13): the owner-sync times are 12-hour local, like every owner screen ("7:01 PM")
function h12(ts) {
  const d = new Date(ts);
  const h = d.getHours();
  return (h % 12 === 0 ? 12 : h % 12) + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
}
function ownerSyncLine(data) {
  if (data.status === 'starting') return { num: null, small: t('admin.owner_sync.starting'), chipNode: null };
  if (!OWNER_SYNC_STATES.includes(data.status) || typeof data.status_at !== 'number' || typeof data.set_aside !== 'number' || typeof data.stale_count !== 'number') return NO_LINE;
  if (data.status === 'ok' && typeof data.last_ok_at !== 'number') return NO_LINE;
  // v0.9.6 Q07-60: days not accepted are the main state of an ok hub, never "Up to date" beside them (G-8: a stale doc
  // says "may need Reset" instead of the count)
  const refused = data.set_aside > 0 ? (data.stale_count > 0 ? t('admin.owner_sync.may_need_reset') : plural('admin.owner_sync.not_accepted', data.set_aside)) : null;
  const small = data.status === 'ok' && refused !== null ? refused
    : data.status === 'ok' ? t('admin.owner_sync.ok', { n: Math.max(0, Math.floor((Date.now() - data.last_ok_at) / 60000)) })
    : data.status === 'offline' ? t('admin.owner_sync.offline', { t: h12(data.status_at) })
    : data.status === 'unauthorized' ? t('admin.owner_sync.unauthorized')
    : t('admin.owner_sync.reset_required');
  // Q07-31: "· last sent HH:MM" whenever the hub has had an ok answer (last_ok_at)
  const line = typeof data.last_ok_at === 'number' ? small + ' · ' + t('admin.owner_sync.last_sent', { t: h12(data.last_ok_at) }) : small;
  // G-8: a stale doc (§7.2) says "may need Reset"; other set-aside docs say "N days not accepted"
  const chipNode = data.status !== 'ok' && refused !== null ? chip('warn', 'alert', refused) : null;
  return { num: null, small: line, chipNode };
}
// 07 §6.2, §8 (G-14): "Reset owner sync" for close-business-day, with a confirm. Off while the status says offline or a
// refused key, with its reason; it re-enables on the next status read. The route takes no body.
function ownerResetControl() {
  const status = state.tiles.ownerView ? state.tiles.ownerView.status : null;
  const reason = status === 'offline' ? 'admin.owner_sync.reset_off_net' : status === 'unauthorized' ? 'admin.owner_sync.reset_off_key' : null;
  const box = node('section', 'pos-admin__section');
  const press = button(t('admin.owner_sync.reset'), '', 'reload', ownerResetDialog);
  press.name = 'owner_sync_reset';
  press.disabled = reason !== null;
  box.appendChild(press);
  if (reason !== null) box.appendChild(node('p', 'caption', t(reason)));
  return box;
}
function ownerResetDialog() {
  dialog({
    title: t('admin.owner_sync.confirm_t'),
    body: t('admin.owner_sync.confirm_b'),
    confirm: t('admin.owner_sync.confirm_go'),
    danger: true,
    icon: 'reload',
    onConfirm: async () => {
      const h = headers();
      delete h['content-type'];
      let res = null;
      try {
        res = await call('/admin/owner-sync/reset', { method: 'POST', headers: h });
      } catch {
        res = null;
      }
      const error = res && res.body && res.body.error;
      if (error && error.code === 'ADMIN_SESSION_REQUIRED') {
        // Q07-49: the dialog closes (this returns), then the sign-in says why; after it, home with the same banner
        notice('danger', t('admin.owner_sync.session_gone'));
        setTimeout(() => {
          void signIn(t('admin.owner_sync.session_gone')).then(async () => {
            await loadTiles();
            paint();
          });
        }, 0);
        return;
      }
      if (res && res.status === 200) notice('ok', t('admin.owner_sync.done'));
      else notice('danger', t('admin.owner_sync.failed'));
      await loadTiles();
      paint();
    },
  });
}
function lockoutCount() {
  const l = state.data.lockouts;
  return l ? l.staff.length + l.devices.length + l.ips.length : null;
}
// 00-F01 banner (pulsing; the list stays, hub actions are off).
function offlineBanner() {
  const notice = banner('warn', t('admin.offline'), state.loadedAt ? t('admin.offline_body', { time: hhmm(state.loadedAt) }) : '', '', 'sync');
  notice.classList.add('pos-banner--pulse');
  return notice;
}
// One page frame. Tablets and laptops: side nav + a column that fits the screen; only the content region scrolls,
// an action bar (footer) stays under it. Phones: a phone app bar with a back link, the page scrolls as one.
function frame(current, titleKey, endParts, parts, footer) {
  closeMenu(false);
  const small = phone();
  screen.className = small ? 'pos-page' : 'pos-page pos-page--fit';
  const bar = node('header', 'pos-appbar' + (small ? ' pos-appbar--phone' : ''));
  if (small && current !== 'home') {
    const back = link('', '', 'back', 'home');
    back.firstChild.classList.add('pos-icon--flip');
    back.setAttribute('aria-label', t('admin.back'));
    bar.appendChild(back);
  }
  bar.appendChild(node('h1', 'pos-appbar__title', t(titleKey)));
  const end = node('div', 'pos-appbar__end');
  for (const part of endParts) end.appendChild(part);
  bar.appendChild(end);
  const main = node('main', 'pos-content pos-admin__content');
  // 00-F01: nothing loaded yet → the full hub-down state; otherwise the banner over the kept list.
  const down = state.offline && state.loadedAt === null;
  const hubDown = state.offline && !down ? offlineBanner() : null;
  if (hubDown && small) main.appendChild(hubDown);
  if (state.notice) main.appendChild(state.notice);
  if (down) main.appendChild(renderGlobalState({ id: 'F01', mode: 'screen' }, {}));
  else for (const part of parts) main.appendChild(part);
  const column = [bar];
  if (hubDown && !small) {
    const notice = node('div', 'pos-admin__notice');
    notice.appendChild(hubDown);
    column.push(notice);
  }
  column.push(main);
  if (footer && !down) column.push(footer);
  if (small) return screen.replaceChildren(...column);
  const box = node('div', 'pos-shell__main');
  for (const part of column) box.appendChild(part);
  const shell = node('div', 'pos-shell');
  shell.appendChild(nav(current));
  shell.appendChild(box);
  screen.replaceChildren(shell);
}
function refreshed() {
  const p = mixed('p', 'caption pos-admin__refreshed', 'admin.refreshed', { time: hhmm(state.loadedAt || Date.now()) }, 'time');
  return [p, button(t('admin.refresh'), '', 'reload', () => render())];
}
function list(className, heads) {
  const ul = node('ul', 'pos-list ' + (phone() ? 'pos-list--stack' : className));
  if (!phone() && heads) {
    const head = node('li', 'pos-list__head');
    for (const key of heads) head.appendChild(node('span', '', key ? t(key) : ''));
    ul.appendChild(head);
  }
  return ul;
}
function nameBlock(iconName, title, lines, tags) {
  const box = node('div', 'pos-list__name');
  const who = node('strong', 'pos-list__who');
  who.appendChild(icon(iconName));
  if (typeof title === 'string') who.appendChild(document.createTextNode(title));
  else who.appendChild(title);
  box.appendChild(who);
  for (const line of lines) box.appendChild(typeof line === 'string' ? node('span', '', line) : line);
  if (tags && tags.length > 0) {
    const tagBox = node('div', 'pos-list__tags');
    for (const tag of tags) tagBox.appendChild(tag);
    box.appendChild(tagBox);
  }
  return box;
}
function meta(text, sub) {
  const box = node('div', 'pos-list__meta');
  if (typeof text === 'string') box.appendChild(document.createTextNode(text));
  else box.appendChild(text);
  if (sub) box.appendChild(node('span', '', sub));
  return box;
}
// Loading: skeleton rows under the column heads (frame DevicesLoading); one bar per row on a phone.
function skeleton(rows, className, heads) {
  const ul = heads ? list(className, heads) : node('ul', 'pos-list pos-list--stack');
  ul.setAttribute('aria-busy', 'true');
  for (let i = 0; i < rows; i += 1) {
    const li = node('li', 'pos-list__row');
    for (let c = 0; c < (phone() || !heads ? 1 : heads.length); c += 1) li.appendChild(node('span', 'pos-skeleton'));
    ul.appendChild(li);
  }
  return ul;
}
function notice(kind, text, detail) {
  state.notice = banner(kind, text, detail);
}
// 00-F05: "Hub busy, try again." with an inline Try again that repeats the same command (same command_id).
// Try again stays off until retry_after_ms has passed again (the hub asked for that pause).
function busyNotice(retry) {
  const box = renderGlobalState({ id: 'F05', mode: 'banner' }, {
    retry: async () => {
      state.notice = null;
      paint();
      await retry();
    },
  });
  for (const child of Array.from(box.children)) {
    if (!child.classList.contains('pos-banner__action')) continue;
    child.disabled = true;
    setTimeout(() => { child.disabled = false; }, state.busyWait || 1000);
  }
  state.notice = box;
}
function newCommandId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return encodeCrockford128(bytes);
}
// --- row "more" menu (00-S16): kit .pos-more + .pos-menu. Escape, a tap outside and a pick close it; Escape and a
// pick give focus back to the ⋯ button; arrow keys move between the menu items.
let openMenu = null;
function closeMenu(focusBack) {
  if (!openMenu) return;
  const open = openMenu;
  openMenu = null;
  open.row.classList.remove('has-menu');
  open.row.removeChild(open.menu);
  open.button.setAttribute('aria-expanded', 'false');
  if (focusBack) open.button.focus();
}
function menuKeys(event) {
  if (!openMenu) return;
  const items = openMenu.items.filter((item) => !item.disabled);
  const at = items.indexOf(document.activeElement);
  const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMenu(true);
  } else if (event.key === 'Tab') {
    closeMenu(false);
  } else if (move !== undefined && items.length > 0) {
    event.preventDefault();
    items[(move + items.length) % items.length].focus();
  }
}
function moreMenu(row, o) {
  const more = node('button', 'pos-more');
  more.type = 'button';
  more.name = o.name;
  more.setAttribute('aria-label', o.label);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.appendChild(icon('more'));
  more.addEventListener('keydown', menuKeys);
  more.addEventListener('click', () => {
    const wasOpen = openMenu && openMenu.button === more;
    closeMenu(wasOpen);
    if (wasOpen) return;
    const menu = node('div', 'pos-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', o.title);
    if (o.info) {
      const info = node('div', 'pos-menu__info');
      info.appendChild(node('b', '', o.info.title));
      if (o.info.detail) info.appendChild(node('span', '', o.info.detail));
      menu.appendChild(info);
    }
    const items = [];
    for (const entry of o.items) {
      const item = node('button', 'pos-menu__item' + (entry.danger ? ' pos-menu__item--danger' : ''));
      item.type = 'button';
      item.name = entry.name || '';
      item.setAttribute('role', 'menuitem');
      item.setAttribute('tabindex', '-1');
      if (entry.icon) item.appendChild(icon(entry.icon));
      item.appendChild(document.createTextNode(entry.label));
      item.disabled = Boolean(entry.disabled);
      item.addEventListener('click', () => {
        if (item.disabled) return;
        closeMenu(true);
        entry.onSelect();
      });
      items.push(item);
      menu.appendChild(item);
    }
    menu.addEventListener('keydown', menuKeys);
    // Opens upwards when there is no room under the row in the scrolling region (frame DevicesRowMenu).
    const region = more.closest ? more.closest('.pos-content') : null;
    if (region && more.getBoundingClientRect) {
      const at = more.getBoundingClientRect();
      const box = region.getBoundingClientRect();
      const bottom = Math.min(box.bottom, window.innerHeight || box.bottom);
      const top = Math.max(box.top, 0);
      if (at.bottom + 200 > bottom && at.top - 200 > top) menu.classList.add('pos-menu--up');
    }
    row.classList.add('has-menu');
    row.appendChild(menu);
    more.setAttribute('aria-expanded', 'true');
    openMenu = { row, menu, button: more, items };
    const first = items.find((item) => !item.disabled);
    if (first) first.focus();
  });
  return more;
}
if (document.addEventListener) {
  document.addEventListener('pointerdown', (event) => {
    if (openMenu && !openMenu.menu.contains(event.target) && !openMenu.button.contains(event.target)) closeMenu(false);
  });
}
// --- dialogs (00-D01 … D03) ---
function dialog(o) {
  closeMenu(false);
  const opener = document.activeElement;
  const scrim = node('div', 'pos-scrim');
  const box = node('div', 'pos-dialog pos-dialog--form pos-dialog--confirm');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'admin_dialog_title');
  const title = typeof o.title === 'string' ? node('h2', 'pos-dialog__title', o.title) : o.title;
  title.id = 'admin_dialog_title';
  box.appendChild(title);
  box.appendChild(node('p', 'pos-dialog__body', o.body));
  for (const part of o.parts || []) box.appendChild(part);
  const footer = node('div', 'pos-dialog__footer');
  const close = () => {
    if (!scrim.isConnected) return;
    document.body.removeChild(scrim);
    if (opener && opener.isConnected && opener.focus) opener.focus();
  };
  const cancel = button(t('common.cancel'), '', '', close);
  footer.appendChild(cancel);
  const ok = button(o.confirm, o.danger ? 'pos-btn--danger' : 'pos-btn--primary', o.icon, async () => {
    setBusy(ok, true);
    await o.onConfirm();
    setBusy(ok, false);
    close();
  });
  ok.name = 'dialog_confirm';
  if (state.offline) ok.disabled = true;
  footer.appendChild(ok);
  box.appendChild(footer);
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !ok.disabled) close();
  });
  scrim.appendChild(box);
  document.body.appendChild(scrim);
  (o.focus || cancel).focus();
  return close;
}
// --- 00-S20 home ---
// Number + the rest of a "{n} …" string (tile: big number, small words).
function countWords(key, n) {
  return { num: String(n), words: fill(T[key].replace('{n}', ''), {}).trim() };
}
function home() {
  const tiles = node('div', 'pos-tiles--home');
  const tile = (target, iconName, titleKey, num, small, chipNode) => {
    const a = node('a', 'pos-tile');
    a.href = target.startsWith('/') ? target : '#' + target;
    const head = node('span', 'pos-tile__head');
    head.appendChild(icon(iconName));
    head.appendChild(document.createTextNode(t(titleKey)));
    a.appendChild(head);
    if (num !== null) a.appendChild(node('span', 'pos-tile__num', num));
    if (small) a.appendChild(node('small', '', small));
    if (chipNode) {
      const foot = node('div', 'pos-tile__foot');
      foot.appendChild(chipNode);
      a.appendChild(foot);
    }
    if (!target.startsWith('/')) a.addEventListener('click', (event) => { event.preventDefault(); go(target); });
    tiles.appendChild(a);
  };
  const devices = state.data.devices ? state.data.devices.devices.filter((d) => d.revoked_at === null) : [];
  const silent = devices.find(silentKds);
  const paired = countWords('admin.tile_devices', devices.length);
  tile('devices', 'screen', 'admin.nav_devices', paired.num, paired.words,
    silent ? chip('warn', 'clock', t('admin.not_seen_chip', { name: silent.device_name, n: silent.last_seen_at === null ? '—' : Math.floor((Date.now() - silent.last_seen_at) / 60000) })) : null);
  const l = state.data.lockouts;
  const count = lockoutCount() || 0;
  const first = l && l.staff[0];
  tile('lockouts', 'lock', 'admin.nav_lockouts', String(count), t('admin.tile_lockouts'),
    count === 0 ? null : chip('danger', 'lock', first && count === 1 ? t('admin.locked_chip', { name: first.display_name, min: minutesLeft(first.locked_until) }) : t('admin.locked_many', { n: count })));
  const signed = countWords('admin.tile_sessions', state.data.sessions ? state.data.sessions.sessions.length : 0);
  tile('sessions', 'user', 'admin.nav_sessions', signed.num, signed.words);
  for (const p of modulePages()) {
    const data = state.tiles[p.name];
    const line = data ? tileLine(p.name, data) : NO_LINE;
    tile(p.href, p.icon, p.key, line.num, line.small, line.chipNode);
  }
  const parts = adminWarnings().concat([tiles]);
  // 10 A25: advertised_host red two runs in a row → the banner; A30: the hub checks under the tiles
  if (state.health && state.health.advertised_host_missing === true) parts.unshift(banner('danger', t('admin.host.address_missing'), '', '', 'alert'));
  const checks = hostChecksPanel();
  if (checks) parts.push(checks);
  // 10 A22a, row B-2: the backup state, above the tiles
  const backup = backupBanner();
  if (backup) parts.unshift(backup);
  // 10 A22b, v0.22 BR-22: a red backup_age_* row (local or USB) → a danger banner with its detail
  for (const row of backupAgeRed().reverse()) parts.unshift(banner('danger', t('admin.backup.age_red', { detail: row.detail }), '', 'backup_age_red', 'alert'));
  // 10 A23: the key card banner until confirmed; the Backup section's Print key card (manage-devices)
  if (keyCardNotPrinted()) parts.unshift(banner('warn', t('admin.backup.key_card_not_printed'), '', '', 'alert'));
  if (can('manage-devices')) parts.push(keyCardSection());
  // 10 A24d, A24e: the restore banner (and "the old numbers could not be read"), then the Confirm for close-business-day
  if (state.restore && state.restore.notice) parts.unshift(banner('ok', state.restore.notice));
  if (restoreHeld()) {
    const v = state.restore && state.restore.view;
    if (v && v.unread.length > 0) parts.unshift(banner('danger', t('admin.restore.unread'), '', '', 'alert'));
    parts.unshift(banner('danger', t('admin.restore.banner'), '', '', 'alert'));
    if (v) parts.push(restoreSection());
  }
  // v0.9.6 Q07-62 (§7.2): reset_required → the banner text, above the tiles
  if (state.tiles.ownerView && state.tiles.ownerView.status === 'reset_required') parts.unshift(banner('warn', t('admin.owner_sync.reset_banner'), '', '', 'alert'));
  if (ctx.links.ownerView && can('close-business-day')) parts.push(ownerResetControl());
  // A phone has no side nav: the other jobs, the hub line and Sign out stay under the tiles.
  if (phone()) {
    const others = otherLinks('pos-btn pos-btn--block');
    if (others.length > 0) {
      const other = node('section', 'pos-admin__section');
      other.appendChild(node('h2', 'heading', t('admin.nav_other')));
      for (const link of others) other.appendChild(link);
      parts.push(other);
    }
    parts.push(mixed('p', 'caption pos-admin__host', 'admin.branch_line', { host: location.host || '' }, 'host'));
    parts.push(button(t('admin.sign_out'), 'pos-btn--block', 'logout', signOut));
  }
  const end = can('manage-devices') ? [link(phone() ? t('devices.approve_short') : t('devices.approve'), 'pos-btn--primary', 'plus', '/admin/approve')] : [];
  frame('home', 'admin.title', end, parts);
}
// 05a §6.11: "Recover admin access" at zero admin devices. The roster's recovery_available shows it (this tab's device
// token is the credential); the first press makes the link and shows it as a QR, a second says when it stops working.
function recoverControl() {
  const box = node('div', 'pos-stack pos-admin__recover');
  box.name = 'recover';
  const out = node('div', 'pos-stack');
  out.name = 'recover_out';
  const press = async () => {
    let res;
    try {
      res = await call('/admin/recovery-link', { method: 'POST', headers: state.auth });
    } catch {
      return out.replaceChildren(banner('danger', t('devices.recover_failed')));
    }
    const data = res.body && res.body.data;
    if (res.status === 200 && data && data.already_issued_until !== undefined) {
      return out.replaceChildren(banner('info', t('devices.recover_until', { time: hhmm(data.already_issued_until) })));
    }
    if (res.status === 200 && data && data.first_admin_url) {
      const qr = node('div', 'pos-qr');
      qr.name = 'recover_qr';
      qr.innerHTML = data.first_admin_qr_svg || '';
      const url = node('a', 'pos-link', data.first_admin_url);
      url.href = data.first_admin_url;
      return out.replaceChildren(node('p', 'caption', t('devices.recover_scan')), qr, url);
    }
    if (res.status === 403) {
      state.recovery = false;
      return box.replaceChildren();
    }
    out.replaceChildren(banner('danger', t('devices.recover_failed')));
  };
  const b = button(t('devices.recover'), 'pos-btn--primary', 'lock', press);
  b.name = 'recover_admin';
  box.appendChild(b);
  box.appendChild(out);
  return box;
}
// M-8 (§6.8 admin_warning): 0 or 1 unrevoked listed devices whose people can manage devices.
function adminWarnings() {
  const data = state.data.devices;
  const parts = [];
  if (!data) return parts;
  if (data.admin_warning === 0) {
    parts.push(banner('danger', t('devices.warn_none')));
    if (state.recovery && state.auth && state.auth.authorization) parts.push(recoverControl());
  }
  if (data.admin_warning === 1) parts.push(banner('warn', t('devices.warn_one')));
  return parts;
}
// --- 00-S16 devices ---
const GROUPS = [['cashier_kiosk', 'devices.group_cashier'], ['kds', 'devices.group_kitchen'], ['tablet', 'devices.group_tablet'], ['phone', 'devices.group_phone'], ['rider', 'devices.group_rider']];
const TYPE_ICON = { cashier_kiosk: 'screen', kds: 'flame', tablet: 'tablet', phone: 'phone', rider: 'phone' };
const DEVICE_HEADS = ['devices.col_name', 'devices.col_seen', 'devices.col_session', ''];
// ⚠️ Changed by 05a v1.0.14 (HA-11, QA28 #17): one function, deviceKindLine; a phone names its listed people (was the
// removed owner_name: "Phone · — only").
function deviceType(d) {
  const words = { phone: T['devices.type_phone_word'], rider: T['devices.type_rider_word'], tablet: T['devices.type_tablet'], cashier: T['devices.type_cashier'], kds: T['devices.type_kds'], only: T['devices.type_only'], everyone: T['devices.type_everyone'] };
  return deviceKindLine(Object.assign({}, d, { station_name: d.device_type === 'kds' ? stationName(d.station_id) : null }), words);
}
// In use (n) · Removed (n): the filter that replaced the Show removed switch; Removed refetches with include_revoked.
function deviceTabs(all) {
  const seg = node('div', 'pos-seg' + (phone() ? ' pos-seg--block' : ''));
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', t('devices.tabs'));
  const live = all ? all.filter((d) => d.revoked_at === null).length : null;
  if (all && state.devicesWithRemoved) state.removedCount = all.length - live;
  const opt = (key, removed, n) => {
    const b = node('button', 'pos-seg__opt', t(key));
    b.type = 'button';
    b.name = removed ? 'tab_removed' : 'tab_in_use';
    b.setAttribute('aria-pressed', String(state.showRemoved === removed));
    if (n !== null && n !== undefined) {
      b.appendChild(document.createTextNode(' '));
      b.appendChild(node('span', 'pos-seg__count pos-ltr', String(n)));
    }
    b.addEventListener('click', () => {
      if (state.showRemoved === removed) return;
      state.showRemoved = removed;
      render();
    });
    seg.appendChild(b);
  };
  opt('devices.tab_in_use', false, live);
  opt('devices.tab_removed', true, state.removedCount);
  return seg;
}
function devicesView() {
  const manage = can('manage-devices') && !state.offline;
  const all = state.data.devices ? state.data.devices.devices : null;
  const tabs = deviceTabs(all);
  // 05a H-1: every device pairs by request; Add a phone and Add a tablet (STAB-1) are gone.
  const approve = () => link(phone() ? t('devices.approve_short') : t('devices.approve'), 'pos-btn--primary', 'plus', '/admin/approve');
  const actions = can('manage-devices') ? [approve()] : [];
  const parts = [];
  if (phone()) {
    if (actions.length > 0) {
      const row = node('div', 'pos-row pos-admin__actions');
      for (const action of actions) row.appendChild(action);
      parts.push(row);
    }
    parts.push(tabs);
  }
  if (!can('manage-devices')) parts.push(banner('info', t('devices.read_only'), t('devices.read_only_body')));
  for (const part of adminWarnings()) parts.push(part);
  const end = phone() ? [] : [tabs].concat(actions);
  if (all === null) {
    parts.push(skeleton(4, 'pos-list--devices', DEVICE_HEADS));
    return frame('devices', 'devices.title', end, parts);
  }
  const ul = list('pos-list--devices', DEVICE_HEADS);
  if (state.showRemoved) {
    for (const d of all.filter((item) => item.revoked_at !== null)) ul.appendChild(deviceRow(d, manage));
    parts.push(ul);
    return frame('devices', 'devices.title', end, parts);
  }
  const live = all.filter((d) => d.revoked_at === null);
  // §6.8: requests waiting for approval (never their code); each opens the approve form for that request.
  const waiting = state.data.devices.pending_requests || [];
  if (waiting.length > 0 && can('manage-devices')) {
    ul.appendChild(node('li', 'pos-list__group', t('devices.pending_title')));
    for (const r of waiting) {
      const li = node('li', 'pos-list__row');
      li.name = 'request_' + r.request_id;
      const go = link(t('devices.approve_short'), 'pos-btn--primary', 'plus', '/admin/approve?r=' + encodeURIComponent(r.request_id));
      li.appendChild(nameBlock(TYPE_ICON[r.hardware_hint] || 'screen', r.device_name, []));
      li.appendChild(go);
      ul.appendChild(li);
    }
  }
  for (const [key, devices] of GROUPS.map(([type, groupKey]) => [groupKey, live.filter((d) => d.device_type === type)])) {
    if (devices.length === 0) continue;
    const group = node('li', 'pos-list__group', t(key));
    const count = node('small');
    count.appendChild(ltr(String(devices.length)));
    group.appendChild(count);
    ul.appendChild(group);
    for (const d of devices) ul.appendChild(deviceRow(d, manage));
  }
  parts.push(ul);
  // First run (only this screen): accent callout under the list (frame DevicesEmpty).
  if (live.length <= 1) {
    const callout = node('div', 'pos-callout pos-callout--accent');
    const mark = node('span', 'pos-callout__icon');
    mark.appendChild(icon('plus'));
    callout.appendChild(mark);
    const text = node('div', 'pos-callout__text');
    text.appendChild(node('h2', '', t('devices.first_run_title')));
    text.appendChild(node('p', '', t('devices.first_run_body')));
    callout.appendChild(text);
    if (can('manage-devices') && !phone()) {
      const act = node('div', 'pos-callout__actions');
      act.appendChild(approve());
      callout.appendChild(act);
    }
    parts.push(callout);
  }
  frame('devices', 'devices.title', end, parts);
}
function deviceRow(d, manage) {
  const removed = d.revoked_at !== null;
  const li = node('li', 'pos-list__row' + (removed ? ' is-muted' : ''));
  li.name = 'device_' + d.device_id;
  const tags = [];
  if (d.device_id === state.deviceId) tags.push(chip('accent', '', t('devices.this_screen')));
  const removedChip = removed ? chip('danger', 'x', t('devices.removed_on', { date: day(d.revoked_at) }) + (d.revoked_reason ? ' · ' + d.revoked_reason : '')) : null;
  const silent = silentKds(d);
  const seenText = ago(d.last_seen_at);
  const notSeen = silent ? chip('warn', 'clock', t('devices.not_seen', { n: d.last_seen_at === null ? '—' : Math.floor((Date.now() - d.last_seen_at) / 60000) })) : null;
  const who = d.active_session ? (d.active_session.kind === 'station' ? t('devices.kitchen_session') : d.active_session.display_name || '—') : t('devices.nobody');
  // ⚠️ 05a v1.0.14 HA-7 (QA27 #14): every non-kds row edits its access settings here, in the same admin session
  // (was /staff/#/devices, which needs a staff sign-in on a paired device).
  let passLink = null;
  if (!removed && d.device_type !== 'kds' && can('manage-devices')) {
    passLink = link(t('devices.edit'), 'pos-link', '', 'edit=' + encodeURIComponent(d.device_id));
    passLink.className = 'pos-link';
    passLink.name = 'edit_' + d.device_id;
  }
  // §6.8: who can sign in and the screens, from the profile (a kitchen screen has none).
  const profileText = d.device_type === 'kds' || !d.access ? null
    : (d.access === 'listed' ? t('devices.access_listed', { names: (d.people || []).map((p) => p.display_name).join(', ') }) : t('devices.access_everyone'))
      + (d.device_type === 'rider' ? '' : ' · ' + (d.screens || []).map((key) => t(SCREEN_KEY[key])).join(', '));
  if (d.needs_review && !removed) tags.push(chip('warn', 'alert', t('devices.needs_review')));
  // ⋯ holds the rare facts (paired, how) and Remove; read-only admins get no menu (frame DevicesReadOnly).
  const more = removed || !can('manage-devices') ? null : moreMenu(li, {
    name: 'more_' + d.device_id,
    label: t('devices.more', { name: d.device_name }),
    title: d.device_name,
    info: { title: t('devices.menu_paired', { date: day(d.paired_at), name: d.paired_by_name || '—' }), detail: profileText },
    items: [{ name: 'remove_' + d.device_id, label: t('devices.menu_remove', { name: d.device_name }), icon: 'x', danger: true, disabled: !manage, onSelect: () => openRemove(d) }],
  });
  if (phone()) {
    const lines = [deviceType(d)];
    if (profileText && !removed) lines.push(profileText);
    if (!removed && !notSeen) lines.push(seenText + ' · ' + who);
    if (passLink) lines.push(passLink);
    if (notSeen) tags.push(notSeen);
    if (removedChip) tags.push(removedChip);
    const row = node('div', 'pos-row pos-admin__phonerow');
    row.appendChild(nameBlock(TYPE_ICON[d.device_type], d.device_name, lines, tags));
    if (more) row.appendChild(more);
    li.appendChild(row);
    return li;
  }
  li.appendChild(nameBlock(TYPE_ICON[d.device_type], d.device_name, [deviceType(d)].concat(profileText && !removed ? [profileText] : [], passLink ? [passLink] : []), tags));
  if (removed) {
    const box = node('div', 'pos-list__tags pos-admin__span3');
    box.appendChild(removedChip);
    li.appendChild(box);
    return li;
  }
  li.appendChild(notSeen || meta(seenText));
  li.appendChild(meta(who));
  li.appendChild(more || node('span'));
  return li;
}
// ⚠️ 05a v1.0.14 HA-7 (QA27 #14): edit a device's name, who can sign in, screens and Pass point from hub admin;
// SetDeviceProfile with expected_version = the row's profile_version (409 CONFIG_STALE → reload).
function editView() {
  const all = state.data.devices ? state.data.devices.devices : null;
  const d = all ? all.find((item) => item.device_id === editId() && item.revoked_at === null && item.device_type !== 'kds') : null;
  if (all === null) return frame('devices', 'devices.title', [], [skeleton(4, 'pos-list--devices', DEVICE_HEADS)]);
  if (!d) {
    location.hash = '#devices';
    notice('info', t('edit.gone'));
    return render();
  }
  const staff = state.data.devices.staff || [];
  const points = state.data.points ? (state.data.points.points || []).filter((p) => !p.is_archived) : [];
  if (!state.editing || state.editing.device_id !== d.device_id) {
    state.editing = { device_id: d.device_id, version: d.profile_version || 0, name: d.device_name, access: d.access || 'everyone', staffIds: (d.people || []).map((p) => p.staff_id), screens: (d.screens || []).slice(), pointId: d.point_id || null, commandId: newCommandId() };
  }
  const e = state.editing;
  // 05a v1.0.20 §6.8: a rider phone's picker shows who may ride, and who is on it already
  const pickable = d.device_type === 'rider' ? staff.filter((p) => p.may_ride || (d.people || []).some((q) => q.staff_id === p.staff_id)) : staff;
  const rider = d.device_type === 'rider'; // 12r v0.9 RP-2: a rider phone has a name and people only
  const parts = [];
  const form = node('form', 'pos-card pos-stack');
  form.name = 'edit_form';
  form.addEventListener('submit', (event) => event.preventDefault());
  form.appendChild(node('h2', 'title', d.device_name));
  form.appendChild(node('p', 'caption', deviceType(d)));
  const field = (labelKey, child) => {
    const box = node('div', 'pos-field');
    box.appendChild(node('span', 'pos-field__label', t(labelKey)));
    box.appendChild(child);
    return box;
  };
  const tiles = (name, items, isOn, onPick) => {
    const box = node('div', 'pos-tiles');
    box.name = name;
    for (const [value, label] of items) {
      const tile = node('button', 'pos-tile', label);
      tile.type = 'button';
      tile.value = value;
      tile.setAttribute('aria-pressed', String(isOn(value)));
      tile.addEventListener('click', () => { onPick(value); paint(); });
      box.appendChild(tile);
    }
    return box;
  };
  const toggle = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : list.concat([value]));
  const nameInput = node('input', 'pos-input');
  nameInput.name = 'edit_name';
  nameInput.value = e.name;
  nameInput.setAttribute('maxlength', '40');
  nameInput.addEventListener('input', () => { e.name = nameInput.value; });
  form.appendChild(field('approve.name_label', nameInput));
  const seg = node('div', 'pos-seg pos-seg--block');
  seg.name = 'edit_access';
  for (const [value, key] of [['everyone', 'approve.access_everyone'], ['listed', 'approve.access_listed']]) {
    const opt = node('button', 'pos-seg__opt', t(key));
    opt.type = 'button';
    opt.value = value;
    opt.setAttribute('aria-pressed', String(e.access === value));
    opt.addEventListener('click', () => { e.access = value; if (value === 'everyone') { e.staffIds = []; e.screens = e.screens.filter((key) => !LISTED_ONLY.includes(key)); } paint(); });
    seg.appendChild(opt);
  }
  if (!rider) form.appendChild(field('approve.access_label', seg));
  if (e.access === 'listed') form.appendChild(field('approve.people_label', tiles('edit_people', pickable.map((p) => [p.staff_id, p.display_name]), (id) => e.staffIds.includes(id), (id) => { e.staffIds = toggle(e.staffIds, id); })));
  const offered = (ctx.offered[d.device_type] || []).filter((key) => e.access === 'listed' || !LISTED_ONLY.includes(key)); // 14 v0.3 P-43
  if (!rider) form.appendChild(field('approve.screens_label', tiles('edit_screens', offered.map((key) => [key, t(SCREEN_KEY[key])]), (key) => e.screens.includes(key), (key) => { e.screens = toggle(e.screens, key); if (!e.screens.includes('pass')) e.pointId = null; })));
  if (e.screens.includes('inventory')) {
    const note = node('div', 'pos-banner pos-banner--info'); // the line alone, no icon (picture 10)
    note.appendChild(node('p', '', t('approve.inventory_note')));
    note.name = 'edit_inventory_note';
    form.appendChild(note);
  }
  if (e.screens.includes('pass')) form.appendChild(field('approve.point_label', tiles('edit_point', points.map((p) => [p.point_id, p.name]), (id) => e.pointId === id, (id) => { e.pointId = id; })));
  const status = node('div');
  status.name = 'edit_status';
  form.appendChild(status);
  const save = button(t('edit.save'), 'pos-btn--primary pos-btn--lg', 'check', async () => {
    if (e.access === 'listed' && e.staffIds.length === 0) return status.replaceChildren(banner('danger', t(rider ? 'approve.err_people' : 'edit.need_people')));
    if (!rider && e.screens.length === 0) return status.replaceChildren(banner('danger', t('edit.need_screen')));
    if (e.screens.includes('pass') && !e.pointId) return status.replaceChildren(banner('danger', t('edit.need_point')));
    const payload = { device_id: e.device_id, expected_version: e.version, device_name: e.name.trim().slice(0, 40) || d.device_name, access: e.access };
    if (!rider) payload.screens = e.screens;
    if (e.access === 'listed') payload.staff_ids = e.staffIds;
    if (e.screens.includes('pass') && e.pointId) payload.point_id = e.pointId;
    save.disabled = true;
    const outcome = await command('set-device-profile', 'SetDeviceProfile', payload, e.commandId);
    save.disabled = false;
    if (outcome === null) return;
    if (outcome.error) {
      if (outcome.error.code === 'CONFIG_STALE') {
        state.editing = null;
        notice('warn', t('edit.stale'));
        await load(NEEDS.edit);
        return paint();
      }
      e.commandId = newCommandId();
      return status.replaceChildren(banner('danger', errorText(outcome.error)));
    }
    state.editing = null;
    location.hash = '#devices';
    notice('ok', t('edit.saved', { name: payload.device_name }));
    await render();
  });
  save.name = 'edit_save';
  const cancel = link(t('edit.cancel'), '', '', 'devices');
  cancel.name = 'edit_cancel';
  const row = node('div', 'pos-row');
  row.appendChild(save);
  row.appendChild(cancel);
  form.appendChild(row);
  parts.push(form);
  frame('devices', 'edit.title', [], parts);
}
// ⚠️ 12r §3.9 (QA R-15): the orders on the road as they are now, not as when this list was opened
async function openRemove(d) {
  if (d.device_type === 'rider') await load(['devices']);
  const now = d.device_type === 'rider' && state.data.devices ? state.data.devices.devices.find((x) => x.device_id === d.device_id) : null;
  removeDialog(now || d);
}
function removeDialog(d) {
  const reason = node('input', 'pos-input');
  reason.name = 'remove_reason';
  reason.id = 'remove_reason';
  reason.setAttribute('maxlength', '200');
  const help = node('p', 'pos-field__help');
  const counter = ltr('0 / 200');
  help.appendChild(document.createTextNode(t('devices.remove_help') + ' · '));
  help.appendChild(counter);
  reason.addEventListener('input', () => { counter.textContent = reason.value.length + ' / 200'; });
  const field = node('div', 'pos-field');
  const label = node('label', 'pos-field__label', t('devices.remove_reason'));
  label.setAttribute('for', 'remove_reason');
  field.appendChild(label);
  field.appendChild(reason);
  field.appendChild(help);
  const parts = [];
  const self = d.device_id === state.deviceId;
  if (self) {
    // Frame DevicesRemoveSelf: first sentence as the banner title, the rest under it.
    const text = t('devices.remove_self');
    const cut = text.indexOf('. ');
    parts.push(cut === -1 ? banner('warn', text, '', '', 'alert') : banner('warn', text.slice(0, cut + 1), text.slice(cut + 2), '', 'alert'));
  }
  // ⚠️ 12r §3.9 (QA R-15): it warns, it does not stop (a stolen phone must go at once)
  for (const who of d.out || []) parts.push(banner('warn', t(who.orders.length === 1 ? 'devices.remove_out_one' : 'devices.remove_out', { orders: who.orders.join(', '), name: who.name }), '', '', 'alert'));
  parts.push(field);
  const id = newCommandId();
  const run = async () => {
    const text = reason.value.trim();
    const outcome = await command('revoke-device', 'RevokeDevice', text === '' ? { device_id: d.device_id } : { device_id: d.device_id, reason: text }, id);
    if (outcome === null) return;
    if (outcome.error && outcome.error.code === 'SERVICE_UNAVAILABLE') {
      busyNotice(run);
      return paint();
    }
    if (outcome.error) {
      notice(outcome.error.code === 'DEVICE_NOT_FOUND' ? 'info' : 'danger', errorText(outcome.error));
    } else if (self) {
      document.body.replaceChildren(renderGlobalState({ id: 'F02', mode: 'screen', variant: 'screen' }, { pairAgain: () => { location.href = '/pair'; } }));
      return;
    } else if (outcome.result.already_revoked) {
      notice('ok', t('devices.already_removed', { name: d.device_name }));
    } else {
      notice('ok', t('devices.removed', { name: d.device_name }), t('devices.removed_body'));
    }
    const kept = state.notice;
    await load(NEEDS.devices);
    state.notice = kept;
    paint();
  };
  dialog({
    title: t('devices.remove_title', { name: d.device_name }),
    body: t('devices.remove_body'),
    parts,
    confirm: t('devices.remove'),
    danger: true,
    icon: 'x',
    focus: reason,
    onConfirm: run,
  });
}
// --- 00-S18 sessions ---
const SESSION_HEADS = ['sessions.col_who', 'sessions.col_on', 'sessions.col_activity', ''];
function sessionsView() {
  const parts = [];
  const manage = can('manage-staff');
  if (!manage) parts.push(banner('info', t('sessions.read_only'), t('devices.read_only_body')));
  const data = state.data.sessions;
  if (!data) {
    parts.push(skeleton(4, 'pos-list--sessions', SESSION_HEADS));
    return frame('sessions', 'sessions.title', refreshed(), parts);
  }
  const ul = list('pos-list--sessions', SESSION_HEADS);
  if (data.sessions.length === 0) parts.push(node('p', 'body', t('sessions.none')));
  const mine = sessionStorage.getItem('admin_staff_id');
  for (const s of data.sessions) {
    const station = s.kind === 'station';
    const name = station ? stationName(s.station_id) : s.display_name || '—';
    const kind = t(station ? 'sessions.kind_station' : s.kind === 'admin' ? 'sessions.kind_admin' : 'sessions.kind_staff');
    const you = s.kind === 'admin' && s.staff_id === mine;
    const li = node('li', 'pos-list__row');
    li.name = 'session_' + s.session_id;
    // Pulse: the row's sub-line is the kind only; "since" and the idle rule left the row, the warn stays.
    li.appendChild(nameBlock(station ? 'flame' : 'user', name, [kind], you ? [chip('accent', '', t('sessions.you'))] : []));
    li.appendChild(meta(s.device_name || t('sessions.hub_admin_device')));
    let soon = null;
    if (s.idle_ttl_ms !== null) {
      const left = s.last_activity_at + s.idle_ttl_ms - Date.now();
      if (left < 120000) soon = t('sessions.idle_soon', { n: Math.max(0, Math.ceil(left / 60000)) });
    }
    let activity = ago(s.last_activity_at);
    if (soon) {
      activity = node('span', 'pos-admin__warn');
      activity.appendChild(icon('clock'));
      activity.appendChild(document.createTextNode(ago(s.last_activity_at)));
    }
    li.appendChild(meta(activity, soon));
    li.appendChild(manage && !you && !state.offline ? button(t('sessions.log_out'), 'pos-btn--danger' + (phone() ? ' pos-btn--block' : ''), 'logout', () => logoutDialog(s, name)) : node('span'));
    ul.appendChild(li);
  }
  if (data.sessions.length > 0) parts.push(ul);
  frame('sessions', 'sessions.title', refreshed(), parts);
}
function logoutDialog(s, name) {
  const station = s.kind === 'station';
  const device = s.device_name || t('sessions.hub_admin_device');
  const id = newCommandId();
  const run = async () => {
    const outcome = await command('force-logout-session', 'ForceLogoutSession', { session_id: s.session_id }, id);
    if (outcome === null) return;
    if (outcome.error && outcome.error.code === 'SERVICE_UNAVAILABLE') {
      busyNotice(run);
      return paint();
    }
    if (outcome.error) notice('info', errorText(outcome.error));
    else if (outcome.result.already_ended) notice('ok', t('sessions.already_ended'));
    else notice('ok', t('sessions.logged_out', { name, device }));
    const kept = state.notice;
    await load(NEEDS.sessions);
    state.notice = kept;
    paint();
  };
  dialog({
    title: station ? t('sessions.end_kds_title', { station: name }) : t('sessions.logout_title', { name, device }),
    body: station ? t('sessions.end_kds_body', { station: name }) : t('sessions.logout_body', { device }),
    confirm: station ? t('sessions.end_kds') : t('sessions.log_out'),
    danger: true,
    icon: 'logout',
    onConfirm: run,
  });
}
// --- 00-S19 lockouts ---
const LOCKOUT_HEADS = ['lockouts.col_what', 'lockouts.col_locked', ''];
function lockoutsView() {
  const parts = [];
  const small = phone();
  const manage = can('manage-staff') && !state.offline;
  if (!can('manage-staff')) parts.push(banner('info', t('lockouts.read_only'), t('devices.read_only_body')));
  const data = state.data.lockouts;
  if (!data) {
    parts.push(skeleton(3, 'pos-list--lockouts', LOCKOUT_HEADS));
    return frame('lockouts', 'lockouts.title', small ? [] : refreshed(), parts);
  }
  const roles = new Map(((state.data.staff && state.data.staff.staff) || []).map((m) => [m.staff_id, m.role_names[0] || '']));
  const sections = [
    ['lockouts.people', 'lockouts.none_people', data.staff.map((s) => ({ type: 'staff', id: s.staff_id, name: s.display_name, until: s.locked_until, why: 'lockouts.why_person', icon: 'user', role: roles.get(s.staff_id) }))],
    ['lockouts.screens', 'lockouts.none_screens', data.devices.map((d) => ({ type: 'device', id: d.device_id, name: d.device_name || d.device_id, until: d.locked_until, why: 'lockouts.why_screen', icon: 'screen', role: t('lockouts.kind_screen') }))],
    ['lockouts.addresses', 'lockouts.none_ip', data.ips.map((ip) => ({ type: 'ip', id: ip.ip, name: ip.ip, until: ip.locked_until, why: 'lockouts.why_ip', icon: 'link', role: t('lockouts.kind_address') }))],
  ];
  const newest = small && data.staff[0];
  const row = (item) => {
    const li = node('li', 'pos-list__row');
    li.name = 'lockout_' + item.type + '_' + item.id;
    const title = item.type === 'ip' ? ltr(item.name) : item.name;
    const locked = chip('danger', 'lock', '');
    const minParts = T['staff.locked_min'].split('{min}');
    locked.appendChild(document.createTextNode(minParts[0]));
    locked.appendChild(ltr(String(minutesLeft(item.until))));
    locked.appendChild(document.createTextNode(minParts[1] || ''));
    const primary = newest && item.type === 'staff' && item.id === newest.staff_id;
    const label = primary ? t('lockouts.unlock_name', { name: item.name }) : t('lockouts.unlock');
    const action = manage ? button(label, (primary ? 'pos-btn--primary pos-btn--lg ' : '') + (small ? 'pos-btn--block' : ''), 'unlock', () => unlockDialog(item)) : node('span');
    if (small) {
      // Phone (frame LockoutsPhone): "{role} · until {time}" and the chip under the name; block Unlock.
      const why = item.role ? mixed('span', '', 'lockouts.until', { what: item.role, time: hhmm(item.until) }, 'time') : mixed('span', '', item.why, { time: hhmm(item.until) }, 'time');
      li.appendChild(nameBlock(item.icon, title, [why], item.type === 'staff' ? [locked] : []));
    } else {
      li.appendChild(nameBlock(item.icon, title, [mixed('span', '', item.why, { time: hhmm(item.until) }, 'time')]));
      li.appendChild(locked);
    }
    li.appendChild(action);
    return li;
  };
  const none = (key) => {
    const p = node('p', 'body pos-admin__none');
    p.appendChild(icon('check'));
    p.appendChild(document.createTextNode(t(key)));
    return p;
  };
  const section = (titleKey, noneKey, items) => {
    const box = node('section', 'pos-admin__section');
    const head = node('div', 'pos-section__head');
    head.appendChild(node('h2', '', t(titleKey)));
    box.appendChild(head);
    if (items.length === 0) {
      box.appendChild(none(noneKey));
      return box;
    }
    const ul = list('pos-list--lockouts', LOCKOUT_HEADS);
    for (const item of items) ul.appendChild(row(item));
    box.appendChild(ul);
    return box;
  };
  const items = sections.flatMap((entry) => entry[2]);
  if (small) {
    if (newest) parts.push(banner('danger', t('lockouts.banner_person', { name: newest.display_name }), t('lockouts.banner_person_small'), '', 'lock'));
    if (items.length === 0) for (const [titleKey, noneKey, list_] of sections) parts.push(section(titleKey, noneKey, list_));
    else {
      const ul = list('pos-list--lockouts', LOCKOUT_HEADS);
      for (const item of items) ul.appendChild(row(item));
      parts.push(ul);
    }
    return frame('lockouts', 'lockouts.title', [], parts);
  }
  parts.push(section(sections[0][0], sections[0][1], sections[0][2]));
  // People first; screens and addresses (rare) behind one disclosure row with their count (frames Lockouts, LockoutsAll).
  const rare = sections[1][2].length + sections[2][2].length;
  if (rare > 0 && !state.lockoutsOpen) {
    const more = node('button', 'pos-disclosure');
    more.type = 'button';
    more.name = 'lockouts_more';
    more.setAttribute('aria-expanded', 'false');
    more.appendChild(icon('screen'));
    const words = T['lockouts.more_toggle'].split(' · ');
    const label = node('span', '', words[0] + ' ');
    if (words.length > 1) {
      const count = node('small', '', '· ');
      const around = words.slice(1).join(' · ').split('{n}');
      count.appendChild(document.createTextNode(around[0]));
      count.appendChild(ltr(String(rare)));
      count.appendChild(document.createTextNode(around[1] || ''));
      label.appendChild(count);
    }
    more.appendChild(label);
    more.appendChild(icon('chevron'));
    more.addEventListener('click', () => {
      state.lockoutsOpen = true;
      paint();
    });
    parts.push(more);
  } else {
    for (const [titleKey, noneKey, list_] of sections.slice(1)) parts.push(section(titleKey, noneKey, list_));
  }
  frame('lockouts', 'lockouts.title', refreshed(), parts);
}
function unlockDialog(item) {
  let title = t('lockouts.confirm_title', { name: item.name });
  if (item.type === 'ip') {
    title = mixed('h2', 'pos-dialog__title', 'lockouts.confirm_title', { name: item.name }, 'name');
  }
  const id = newCommandId();
  const run = async () => {
    const outcome = await command('clear-pin-lockout', 'ClearPinLockout', { subject_type: item.type, subject_id: item.id }, id);
    if (outcome === null) return;
    if (outcome.error && outcome.error.code === 'SERVICE_UNAVAILABLE') {
      busyNotice(run);
      return paint();
    }
    if (outcome.error) notice('danger', errorText(outcome.error));
    else if (!outcome.result.cleared) notice('ok', t('lockouts.already_unlocked'));
    else notice('ok', t('lockouts.unlocked', { name: item.name }), t('lockouts.unlocked_body'));
    const kept = state.notice;
    await load(NEEDS.lockouts);
    state.notice = kept;
    paint();
  };
  dialog({
    title,
    body: t(item.type === 'ip' ? 'lockouts.confirm_ip_body' : 'lockouts.confirm_body'),
    confirm: t('lockouts.unlock'),
    danger: false,
    icon: 'unlock',
    onConfirm: run,
  });
}
// --- sign-in, sign-out, routing ---
const VIEWS = { home, devices: devicesView, sessions: sessionsView, lockouts: lockoutsView, edit: editView };
function paint() {
  VIEWS[view()]();
}
async function render() {
  paint();
  if ((await load(NEEDS[view()])) && view() === 'home') {
    await loadTiles();
    await loadHealth();
    await loadBackup();
    await loadRestore();
  }
  paint();
  watchBackup();
}
function signIn(why) {
  sessionStorage.removeItem('admin_session_token');
  return new Promise((resolve) => {
    const left = node('section', 'pos-stack');
    if (why) left.appendChild(banner('danger', why));
    left.appendChild(node('p', 'caption', t('app.brand_admin')));
    left.appendChild(node('h1', 'title', t('approve.who')));
    // 05a v1.0.14 HA-3: said before the PIN, so nobody is surprised by the short timeout
    left.appendChild(node('p', 'caption', t('admin.shared_note')));
    const roster = node('div', 'pos-staff');
    left.appendChild(roster);
    const recoverSlot = node('div');
    left.appendChild(recoverSlot);
    const card = node('form', 'pos-card pos-stack');
    card.addEventListener('submit', (event) => event.preventDefault());
    const split = node('div', 'pos-split');
    split.appendChild(left);
    split.appendChild(card);
    const main = node('main', 'pos-content pos-content--narrow');
    main.appendChild(split);
    screen.className = 'pos-page';
    screen.replaceChildren(main);
    adminSignIn({
      roster,
      card,
      load: async () => {
        const res = await call('/admin/login-roster', { headers: state.auth });
        // §6.11 (v1.0.3 G-g): the 200 roster says it, and so does the 403 listed_device_only of an everyone device.
        // ⚠️ 05a v1.0.14 HA-1: the roster no longer refuses an everyone device, so only the 200 says it.
        const says = res.status === 200 ? res.body.data.recovery_available : false;
        state.recovery = says === true && Boolean(state.auth.authorization);
        recoverSlot.replaceChildren(...(state.recovery ? [recoverControl()] : []));
        return res;
      },
      login: (staffId, pin) => call('/admin/auth', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, state.auth), body: JSON.stringify({ staff_id: staffId, pin }) }),
      onDone: (data) => {
        sessionStorage.setItem('admin_session_token', data.admin_session_token);
        sessionStorage.setItem('admin_staff_id', data.staff_id);
        sessionStorage.setItem('admin_name', data.display_name);
        sessionStorage.setItem('admin_permissions', JSON.stringify(data.permissions || {}));
        sessionStorage.setItem('admin_idle_ttl_ms', String(data.idle_ttl_ms || ''));
        resolve();
      },
      onExpired: notHere,
      global: (error) => {
        if (onHubMachine() && error && (error.code === 'DEVICE_TOKEN_INVALID' || error.code === 'DEVICE_REVOKED')) {
          void reclaimOnRefused(error).then((done) => { if (!done) globalScreen(error, {}, { pairAgain: () => { location.href = '/pair'; } }); });
          return true;
        }
        return globalScreen(error, {}, { pairAgain: () => { location.href = '/pair'; } });
      },
    });
  });
}
async function signOut() {
  const token = sessionStorage.getItem('admin_session_token');
  try { await fetch('/admin/auth/logout', { method: 'POST', headers: Object.assign({ 'x-admin-session': token }, state.auth) }); } catch {}
  for (const key of ['admin_session_token', 'admin_staff_id', 'admin_name', 'admin_permissions', 'admin_bootstrap', 'admin_idle_ttl_ms']) sessionStorage.removeItem(key);
  if (!state.auth.authorization) return notHere(t('admin.ended_no_device'));
  state.data = {};
  await signIn();
  render();
}
// ⚠️ 00 v1.21 HP-5: a tab with no device token (none, or a first-admin / recovery tab whose session ended) says where
// hub admin opens — never 00-F02 "must be paired again".
function notHere(line) {
  document.body.replaceChildren(stateScreen('info', 'screen', t('admin.not_here_title'), line || t('admin.ended_no_device'), [node('p', 'caption', t('approve.first_admin_hint'))]));
}
// 00 v1.21 HP-5 (#75): the admin session ended — say why (adminEndedLine), then the sign-in; no device token → notHere.
function endedLine(error) {
  const reason = error && error.details && typeof error.details.reason === 'string' ? error.details.reason : null;
  const ttl = Number(sessionStorage.getItem('admin_idle_ttl_ms')) || null;
  return adminEndedLine(reason, ttl, Boolean(state.auth && state.auth.authorization), { idle: t('admin.ended_idle'), ended: t('admin.ended_signed_out'), no_device: t('admin.ended_no_device') });
}
function sessionGone(error) {
  const line = endedLine(error);
  if (!state.auth || !state.auth.authorization) {
    for (const key of ['admin_session_token', 'admin_bootstrap']) sessionStorage.removeItem(key);
    notHere(line);
    return new Promise(() => {});
  }
  return signIn(line || undefined);
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('hashchange', () => render());
openDeviceDb().then(async (db) => {
  const bootstrap = sessionStorage.getItem('admin_bootstrap') === '1';
  const deviceToken = (await readKey(db, 'token')) || (bootstrap ? null : await claimConsole(db));
  if (!bootstrap && !deviceToken) return notHere();
  state.auth = bootstrap ? {} : { authorization: 'Bearer ' + deviceToken };
  state.deviceId = bootstrap ? 'hub-admin' : await readKey(db, 'device_id');
  if (!sessionStorage.getItem('admin_session_token')) await signIn();
  render();
});
</script>
</body>
</html>`;
}
