/// <reference types="node" />
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// eslint-disable-next-line no-restricted-imports -- QA dev CLI like apps/cloud/src/cli/seed-demo.ts: the tenant and its branch code are born outside the owner API (M56)
import { SystemContext } from '../../apps/cloud/src/cli/system-context';
import { issueRegistrationCode } from '../../apps/cloud/src/cli/issue-registration-code';
import { seedTenant } from '../../apps/cloud/src/cli/seed-tenant';
import { createPool } from '../../apps/cloud/src/db/migrate';
import { systemClock } from '../../apps/cloud/src/lib/clock';
import { ulidGen } from '../../apps/cloud/src/lib/ids';
import { cryptoSecrets } from '../../apps/cloud/src/lib/secrets';
import { Cloud } from './api';
import { hubSqlite } from './hubdb';
import {
  BLANK_ASSETS,
  BLANK_FILE,
  BLANK_OWNER,
  BLANK_PORTS,
  BLANK_RESTAURANT,
  blankState,
  DB,
  KIT,
  lanIp,
  OWNER,
  PORTS,
  QA,
  setupState,
  sleep,
  SLIPS,
  USB_PRINTER,
  writeJson,
} from './env';

// QA-only (`qa.sh blank`): a restaurant from ZERO for a Chrome tester who sets up everything through the owner app and
// hub admin. Steps run by qa.sh:
//   seed           — the tenant (+ owner, + the product's own default roles) and ONE branch with its registration code,
//                    through the same cloud CLI functions setup.ts uses: the owner API has no signup and no "create branch"
//                    (M56). Nothing else is created.
//   sheet [host]   — the BLANK SHEET (localhost URLs by default); `prompt` also writes it to qa-local/BLANK-QA-SHEET.md
//   daygap <h>     — every kit: ONLY day_min_gap_hours on the running data through the owner API, then waits for the hub

// ------------------------------------------------------------------------------------------------ seed
async function seed(): Promise<void> {
  const pool = createPool(DB.url);
  const clock = systemClock();
  const ids = ulidGen(clock);
  const sys = new SystemContext(pool);
  try {
    const owner = await seedTenant(
      sys,
      { name: BLANK_RESTAURANT.tenant, currency: 'PKR', ownerEmail: BLANK_OWNER.email, ownerName: BLANK_OWNER.name, password: BLANK_OWNER.password, pin: BLANK_OWNER.pin },
      { clock, ids },
    );
    const issued = await issueRegistrationCode(sys, { tenantId: owner.tenant_id, branchName: BLANK_RESTAURANT.branch }, { clock, ids, secrets: cryptoSecrets });
    writeJson(BLANK_FILE, {
      lan_ip: lanIp(),
      tenant_id: owner.tenant_id,
      branch_id: issued.branch_id,
      owner_staff_id: owner.staff_id,
      registration_code: issued.code,
      code_expires_at: issued.expires_at,
    });
    console.log(`blank tenant "${BLANK_RESTAURANT.tenant}" with one branch "${BLANK_RESTAURANT.branch}" and its registration code (24 h)`);
  } finally {
    await pool.end();
  }
}

// ------------------------------------------------------------------------------------------------ what exists (queried)
type Row = Record<string, unknown>;
const nameOf = (x: unknown): string => {
  if (typeof x !== 'object' || x === null) return String(x);
  const r = x as Row;
  const n = r['name'] ?? r['display_name'] ?? r['mode_id'] ?? r['email'];
  return typeof n === 'string' ? n : JSON.stringify(r).slice(0, 40);
};
/** every array in a response, `key: n (names)` — what the owner API itself returns, never a hard-coded list */
function listArrays(data: unknown, prefix: string): string[] {
  if (typeof data !== 'object' || data === null) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(data as Row)) {
    if (Array.isArray(v)) out.push(`${prefix}${k}: ${v.length}${v.length === 0 ? '' : ` (${v.map(nameOf).join(', ')})`}`);
    else if (typeof v === 'object' && v !== null && !Array.isArray(v)) out.push(...listArrays(v, `${prefix}${k}.`));
  }
  return out;
}

async function existing(st: ReturnType<typeof blankState>): Promise<string[]> {
  const c = new Cloud();
  await c.login(BLANK_OWNER.email, BLANK_OWNER.password);
  const b = `/v1/admin/branches/${st.branch_id}`;
  const out: string[] = [];
  const get = async (path: string): Promise<unknown> => {
    try {
      return await c.call<unknown>('GET', path);
    } catch (e) {
      out.push(`  ${path}: could not read (${(e as Error).message.slice(0, 80)})`);
      return null;
    }
  };
  for (const path of ['/v1/admin/branches', '/v1/admin/roles']) {
    const d = await get(path);
    if (d !== null) out.push(...listArrays(d, '  '));
  }
  // staff with their roles
  const roles = ((await get('/v1/admin/roles')) as { roles?: Array<{ role_id: string; name: string }> } | null)?.roles ?? [];
  const staff = ((await get('/v1/admin/staff')) as { staff?: Array<Row> } | null)?.staff ?? [];
  out.push(`  staff: ${staff.length}`);
  for (const s of staff) {
    const ids = (s['role_ids'] as string[] | undefined) ?? ((s['roles'] as Array<{ role_id: string }> | undefined)?.map((r) => r.role_id) ?? []);
    out.push(`    ${nameOf(s)}: roles ${ids.map((id) => roles.find((r) => r.role_id === id)?.name ?? id).join(', ') || '?'}`);
  }
  // (zones come with their floor, points with the stations, tax classes with the menu: those have no list route of their own)
  for (const path of [`${b}/floors`, `${b}/stations`, '/v1/admin/menu', '/v1/admin/modifier-groups', '/v1/admin/deals', '/v1/admin/stock-items']) {
    const d = await get(path);
    if (d !== null) out.push(...listArrays(d, `  ${path.replace(b, 'branch')} → `));
  }
  const settings = ((await get(`${b}/settings`)) as { branch?: Row } | null)?.branch;
  if (settings !== undefined) {
    const keep = Object.entries(settings).filter(([k]) => !['branch_id', 'name', 'version', 'status', 'hub_last_seen_at', 'hub_synced_at'].includes(k));
    out.push(`  branch settings (product defaults): ${keep.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' · ')}`);
  }
  const billing = ((await get(`${b}/billing`)) as { billing?: Row } | null)?.billing;
  if (billing !== undefined) {
    const modes = (billing['payment_modes'] as unknown[] | undefined) ?? [];
    const scalars = Object.entries(billing).filter(([k, v]) => !['branch_id', 'version', 'payment_modes'].includes(k) && (v === null || typeof v !== 'object'));
    out.push(`  billing (product defaults): payment_modes ${modes.length}${modes.length === 0 ? '' : ` (${modes.map(nameOf).join(', ')})`} · ${scalars.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' · ')}`);
  }
  return out;
}

async function hubStatus(): Promise<string> {
  try {
    const r = await fetch(`http://127.0.0.1:${PORTS.hub}/health`, { headers: { host: `localhost:${PORTS.hub}` }, signal: AbortSignal.timeout(2_000) });
    const j = (await r.json()) as { data?: { status?: string } };
    return j.data?.status ?? 'not answering';
  } catch {
    return 'not answering';
  }
}

// ------------------------------------------------------------------------------------------------ sheet
export async function buildBlankSheet(host = 'localhost'): Promise<string> {
  const st = blankState();
  const lan = (() => {
    try {
      return lanIp();
    } catch {
      return st.lan_ip;
    }
  })();
  const out: string[] = [];
  const p = (s = '') => out.push(s);
  const hub = await hubStatus();
  const exp = new Date(st.code_expires_at);
  const expText = `${exp.toLocaleDateString('en-CA')} ${exp.toTimeString().slice(0, 5)}`;
  p(`BLANK SHEET — ${BLANK_RESTAURANT.tenant} (DEMO DATA, DEMO LOGIN AND PIN ONLY)   kit: blank`);
  p('A restaurant from ZERO: set everything up yourself in the owner app and hub admin.');
  p('Only the tenant, its owner and ONE branch with a registration code were created, through the cloud CLI: the owner API');
  p('has no signup and no "create branch" (M56). Nothing else (no floors, stations, menu, tax, staff, billing, QR, printers).');
  p();
  p('START HERE');
  p(`  Owner app        http://${host}:${PORTS.cloud}/owner/   — ${BLANK_OWNER.email} / ${BLANK_OWNER.password}`);
  p(`  Owner (person)   "${BLANK_OWNER.name}", PIN ${BLANK_OWNER.pin} (hub sign-in, first-admin link)`);
  p(`  Hub setup        http://${host}:${PORTS.hub}/setup   — hub now: ${hub === 'setup' ? 'setup (not provisioned yet)' : hub}`);
  p(`  Registration code ${st.registration_code}   (one use; expires ${expText}, 24 h after qa.sh blank)`);
  p(`  LAN IP           ${lan}   (pick this in the setup page's address list; printers and phones use it)`);
  p('  After "Provision" the hub restarts by itself (the kit supervises it like systemd): wait ~10 s, then open the');
  p('  first-admin link the setup page shows and sign in as Owner with PIN 1111.');
  p();
  p('DEVICE PORTS (each port = its own browser origin = its own device; pair each at /pair on its port, approve in hub admin)');
  for (const d of BLANK_PORTS) p(`  Device port ${d.port}  http://${host}:${d.port}/pair   — suggested: ${d.use}`);
  p(`  Customer display = a second window of the Counter origin at http://${host}:3301/staff/#/customer-display`);
  p(`  Control page     http://localhost:${PORTS.control}/   — cut / restore one port's network (offline tests; this laptop only)`);
  p(`  Kit tab          http://localhost:${PORTS.control}/kit   — kit buttons, slips, questions to the kit operator`);
  p();
  p('PRINTERS (fake ESC/POS LAN printers on this laptop; NOT added to the hub: add them in hub admin → Printers)');
  p(`  Counter printer  ${lan}:${PORTS.counterPrinter}   (LAN, 80 mm)`);
  p(`  Kitchen printer  ${lan}:${PORTS.kitchenPrinter}   (LAN, 80 mm)`);
  p(existsSync(USB_PRINTER) ? `  USB thermal printer present at ${USB_PRINTER} (not added; add it in hub admin if you want it)` : `  no USB thermal printer at ${USB_PRINTER}`);
  p(`  Slips: ${SLIPS}/ (one .txt per printed slip); all in one file: qa-local/dump-slips.sh`);
  p();
  p('QR IMAGES (demo, for the owner app\'s payment-mode QR upload)');
  for (const f of ['qa-easypaisa.png', 'qa-jazzcash.png', 'qa-raast.png']) p(`  ${join(BLANK_ASSETS, f)}`);
  p();
  p('WHAT ALREADY EXISTS (queried from the owner API now)');
  try {
    out.push(...(await existing(st)));
  } catch (e) {
    p(`  could not query the owner API: ${(e as Error).message}`);
  }
  p();
  p('OWNER ACTIONS (ask the owner to run them; from the repo root)');
  p('  qa-local/qa.sh restart              restart everything the kit runs, same data (after a power cut)');
  p('  qa-local/qa.sh health               one screen: cloud, hub, forwarder, printers, LAN IP, clock, sleep');
  p('  qa-local/qa.sh hub-stop | hub-start stop / start only the hub (data kept)');
  p('  qa-local/qa.sh printer off | on [counter | kitchen]   the fake printers unplugged / back');
  p('  qa-local/qa.sh daygap 0             QA ONLY: day_min_gap_hours = 0 (a day can close right after it opens); only that field');
  p('  qa-local/dump-slips.sh              every slip in one file: qa-local/slips-all.txt');
  p('  qa-local/qa.sh blank-save           snapshot this blank-built state (blank-load returns to it: split or retry the round)');
  p('  qa-local/qa.sh blank                wipe and start from zero again (new registration code)');
  return out.join('\n');
}

// ------------------------------------------------------------------------------------------------ daygap
async function dayGap(arg: string | undefined): Promise<void> {
  const h = Number(arg);
  if (arg === undefined || arg === '' || !Number.isInteger(h) || h < 0) throw new Error('usage: qa-local/qa.sh daygap <whole hours ≥ 0> (e.g. 0)');
  const blank = KIT === 'blank';
  const branch_id = blank ? blankState().branch_id : setupState().branch_id;
  const who = blank ? BLANK_OWNER : OWNER;
  const c = new Cloud();
  await c.login(who.email, who.password);
  const path = `/v1/admin/branches/${branch_id}/settings`;
  const { branch } = await c.call<{ branch: { version: string; day_min_gap_hours: number } }>('GET', path);
  await c.call('PATCH', path, { expected_version: branch.version, day_min_gap_hours: h });
  console.log(`day_min_gap_hours ${branch.day_min_gap_hours} → ${h} in the owner settings (QA only; nothing else changed); waiting for the hub…`);
  if ((await hubStatus()) !== 'ready') {
    console.log('the hub is not provisioned / not ready yet: it takes the setting with its config once it is (nothing to wait for)');
    return;
  }
  const want = `"day_min_gap_hours":${h}`;
  for (let t = 0; t < 120; t += 1) {
    try {
      const db = hubSqlite();
      try {
        const row = db.prepare(`SELECT s.body FROM branch_config b JOIN config_snapshots s ON s.snapshot_hash = b.snapshot_hash WHERE b.branch_id = ?`).get(branch_id) as { body: string } | undefined;
        if (row?.body.includes(want) === true) {
          console.log(`the hub has it: day_min_gap_hours ${h} (data kept)`);
          return;
        }
      } finally {
        db.close();
      }
    } catch {
      // no hub data yet
    }
    await sleep(1_000);
  }
  console.log('the hub has not applied it after 2 min: is the hub running (qa.sh status)? It applies the config on its next cloud sync.');
}

const step = process.argv[2];
const run =
  step === 'seed'
    ? seed()
    : step === 'sheet'
      ? buildBlankSheet(process.argv[3]).then((s) => console.log(s))
      : step === 'prompt'
        ? buildBlankSheet('localhost').then((s) => {
            writeFileSync(join(QA, 'BLANK-QA-SHEET.md'), `# BLANK QA SHEET (qa-local/qa.sh blank)\n\n> DEMO DATA ONLY: every login, PIN and code here is a demo value.\n\n\`\`\`\n${s}\n\`\`\`\n`);
            console.log(s);
          })
        : step === 'daygap'
          ? dayGap(process.argv[3])
          : Promise.reject(new Error(`unknown step ${step}`));
run.catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
