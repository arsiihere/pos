/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { hubSqlite } from './hubdb';
import { BLANK_PORTS, blankState, DEVICES, hubConfigPath, hubNowMs, KIT, lanIp, PORTS, PRINTERS_OFF_FILE, setupState, STATE, USB_PRINTER, wallNow } from './env';

/** QA22: the kit's hub clock setting (qa.sh clock): the hub is meant to run this far ahead of the laptop */
function clockOffset(): number {
  try {
    const j = JSON.parse(readFileSync(join(STATE, 'hub-clock.json'), 'utf8')) as { offset_ms?: unknown };
    return typeof j.offset_ms === 'number' ? j.offset_ms : 0;
  } catch {
    return 0;
  }
}

// QA-only (QA9 kit fix): `qa.sh health` — one screen: every process the kit runs (up / down), the printers (the kit's
// switch, whether they answer, and what the hub itself last saw), the LAN address against the one registered, the hub's
// clock against this machine's, and whether sleep is blocked. Read-only: it changes nothing. `qa.sh restart` ends with it.

const PIDS = join(STATE, 'pids');
const pidUp = (name: string): number | null => {
  try {
    const pid = Number(readFileSync(join(PIDS, `${name}.pid`), 'utf8').trim());
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
};
const answers = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 1_500 }, () => {
      s.destroy();
      resolve(true);
    });
    s.on('timeout', () => {
      s.destroy();
      resolve(false);
    });
    s.on('error', () => resolve(false));
  });
const getJson = async (url: string, host?: string): Promise<Record<string, unknown> | null> => {
  try {
    const r = await fetch(url, { headers: host === undefined ? {} : { host }, signal: AbortSignal.timeout(2_000) });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const hhmmss = (ms: number) => new Date(ms).toTimeString().slice(0, 8);
const UP = 'up  ';
const DOWN = 'DOWN';
const line = (name: string, state: string, detail: string) => console.log(`${name.padEnd(17)} ${state.padEnd(5)} ${detail}`);

async function main(): Promise<void> {
  const st = setupState();
  const warn: string[] = [];
  const machine = wallNow();
  console.log(`QA kit health · ${KIT === 'dine' ? 'dine-in' : 'desk'} data · ${hhmmss(machine)} on this machine`);

  // ---------------------------------------------------------------- processes
  const cloudPid = pidUp('cloud');
  const cloud = await getJson(`http://127.0.0.1:${PORTS.cloud}/v1/health`);
  line('cloud', cloudPid !== null && cloud !== null ? UP : DOWN, `:${PORTS.cloud}${cloudPid === null ? ' (no process)' : cloud === null ? ' (process up, not answering)' : ''}`);

  const hubPid = pidUp('hub');
  const health = await getJson(`http://127.0.0.1:${PORTS.hub}/health`, `localhost:${PORTS.hub}`);
  const hubStatus = (health?.['data'] as { status?: string } | undefined)?.status ?? null;
  line('hub', hubPid !== null && hubStatus === 'ready' ? UP : DOWN, `:${PORTS.hub}${hubPid === null ? ' (no process)' : ` status ${hubStatus ?? 'not answering'}`}`);

  const fwdPid = pidUp('forwarder');
  const ports = [...DEVICES.map((d) => d.port), PORTS.control];
  const open = await Promise.all(ports.map((p) => answers('127.0.0.1', p)));
  const closed = ports.filter((_, i) => !open[i]);
  line('device forwarder', fwdPid !== null && closed.length === 0 ? UP : DOWN, `:${DEVICES[0]!.port}-${DEVICES[DEVICES.length - 1]!.port}, control :${PORTS.control}${fwdPid === null ? ' (no process)' : closed.length > 0 ? ` (not answering: ${closed.join(', ')})` : ''}`);

  const slipsPid = pidUp('slips');
  line('slip printers', slipsPid !== null ? UP : DOWN, slipsPid !== null ? 'the fake printers + the USB text copies' : '(no process: nothing prints, no slip files)');

  // ---------------------------------------------------------------- printers: kit switch, answers on the LAN address, the hub's view
  let off = new Set<string>();
  try {
    off = new Set(readFileSync(PRINTERS_OFF_FILE, 'utf8').split(/\s+/).filter((x) => x !== ''));
  } catch {
    // none off
  }
  type Rt = { last_error: string | null; last_ack_at: number | null; waiting: number };
  const hubView = (printer_id: string): Rt | null => {
    try {
      const db = hubSqlite();
      try {
        return db
          .prepare(
            `SELECT r.last_error, r.last_ack_at,
                    (SELECT COUNT(*) FROM print_jobs j WHERE COALESCE(j.sent_printer_id, j.printer_id) = @p AND j.acked_at IS NULL AND j.cancelled_at IS NULL) AS waiting
               FROM (SELECT @p AS printer_id) x LEFT JOIN printer_runtime r ON r.printer_id = x.printer_id`,
          )
          .get({ p: printer_id }) as Rt;
      } finally {
        db.close();
      }
    } catch {
      return null;
    }
  };
  const hubSays = (v: Rt | null) =>
    v === null ? 'hub: unknown' : `hub: ${v.last_error !== null ? `last send FAILED (${v.last_error})` : v.last_ack_at !== null ? `last printed ${hhmmss(v.last_ack_at)}` : 'nothing printed yet'}${v.waiting > 0 ? `, ${v.waiting} waiting` : ''}`;
  for (const [key, name, port, id] of [
    ['counter', 'Counter printer', PORTS.counterPrinter, st.printers.counter],
    ['kitchen', 'Kitchen printer', PORTS.kitchenPrinter, st.printers.kitchen],
  ] as const) {
    const ok = await answers(st.printer_host ?? st.lan_ip, port);
    const state = off.has(key) ? 'OFF' : ok ? UP : DOWN;
    if (!off.has(key) && !ok) warn.push(`${name} does not answer at ${st.printer_host ?? st.lan_ip}:${port}: run qa-local/qa.sh restart`);
    line(`  ${name}`, state, `${st.printer_host ?? st.lan_ip}:${port}${off.has(key) ? ' (qa.sh printer off)' : ''} · ${hubSays(hubView(id))}`);
  }
  if (st.printers.usb != null) {
    const plugged = existsSync(USB_PRINTER);
    const unplugged = existsSync(join(STATE, 'usb-off'));
    line('  USB thermal', unplugged ? 'OFF' : plugged ? UP : DOWN, `${USB_PRINTER}${unplugged ? ' (qa.sh printer off)' : plugged ? '' : ' not connected: every bill ends "-USB-not-printed"'} · ${hubSays(hubView(st.printers.usb))}`);
  } else line('  USB thermal', '-', 'none at set-up: bills go to the Counter printer');

  // ---------------------------------------------------------------- LAN address
  let now = '?';
  try {
    now = lanIp();
  } catch {
    warn.push('no LAN address: is Wi-Fi on?');
  }
  line('LAN IP', now === st.lan_ip ? 'ok' : 'CHANGED', now === st.lan_ip ? now : `this machine ${now}, the kit registered ${st.lan_ip}: run qa-local/qa.sh restart (it re-registers)`);
  if (now !== st.lan_ip) warn.push('the LAN address changed');

  // ---------------------------------------------------------------- clock: the hub's against this machine's
  const hub = await hubNowMs();
  const mach = wallNow();
  if (hub === null) line('clock', DOWN, `hub not answering · machine ${hhmmss(mach)}`);
  else {
    const shift = clockOffset();
    const diff = (hub - mach - shift) / 1_000;
    const ok = Math.abs(diff) <= 2;
    line('clock', ok ? 'ok' : 'DIFF', `hub ${hhmmss(hub)} · machine ${hhmmss(mach)} · ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} s${shift !== 0 ? ` (kit hub clock: ${shift >= 0 ? '+' : '-'}${Math.round(Math.abs(shift) / 60_000)} min, qa.sh clock show)` : ''}`);
    if (!ok) warn.push(`the hub's clock is ${Math.abs(diff).toFixed(0)} s ${diff < 0 ? 'behind' : 'ahead of'} this machine (a laptop that slept stops the hub clock); every stamp uses the hub's`);
  }

  // ---------------------------------------------------------------- sleep
  const awake = pidUp('awake');
  let how = '';
  try {
    how = readFileSync(join(STATE, 'awake-how'), 'utf8').trim();
  } catch {
    how = '';
  }
  line('sleep / suspend', awake !== null ? 'off' : 'ON', awake !== null ? `blocked while the kit runs (${how})` : 'NOT blocked: keep the laptop awake and plugged in (lid open), or the hub clock stops');
  if (awake === null) warn.push('sleep is not blocked');

  console.log(warn.length === 0 ? 'ALL OK' : `WARNING: ${warn.join(' · ')}`);
}

/**
 * Blank kit (`qa.sh blank`): the same screen for a restaurant the tester sets up. The hub may still be in `setup` (not
 * provisioned yet) and the printers may not be added in hub admin yet: both are shown, neither is a failure.
 */
async function blankMain(): Promise<void> {
  const st = blankState();
  const warn: string[] = [];
  console.log(`QA kit health · blank data · ${hhmmss(wallNow())} on this machine`);

  const cloudPid = pidUp('cloud');
  const cloud = await getJson(`http://127.0.0.1:${PORTS.cloud}/v1/health`);
  line('cloud', cloudPid !== null && cloud !== null ? UP : DOWN, `:${PORTS.cloud}${cloudPid === null ? ' (no process)' : cloud === null ? ' (process up, not answering)' : ''}`);
  if (cloudPid === null || cloud === null) warn.push('the cloud is down: run qa-local/qa.sh restart');

  const hubPid = pidUp('hub');
  const health = await getJson(`http://127.0.0.1:${PORTS.hub}/health`, `localhost:${PORTS.hub}`);
  const hubStatus = (health?.['data'] as { status?: string } | undefined)?.status ?? null;
  const hubOk = hubPid !== null && (hubStatus === 'ready' || hubStatus === 'setup');
  line('hub', hubOk ? UP : DOWN, `:${PORTS.hub}${hubPid === null ? ' (no process)' : hubStatus === 'setup' ? ' setup (not provisioned yet)' : ` status ${hubStatus ?? 'not answering'}`} · supervised (restarts by itself)`);
  if (!hubOk) warn.push('the hub is down: run qa-local/qa.sh hub-start (or restart)');

  const fwdPid = pidUp('forwarder');
  const ports = [...BLANK_PORTS.map((d) => d.port), PORTS.control];
  const open = await Promise.all(ports.map((p) => answers('127.0.0.1', p)));
  const closed = ports.filter((_, i) => !open[i]);
  line('device forwarder', fwdPid !== null && closed.length === 0 ? UP : DOWN, `:${BLANK_PORTS[0]!.port}-${BLANK_PORTS[BLANK_PORTS.length - 1]!.port}, control :${PORTS.control}${fwdPid === null ? ' (no process)' : closed.length > 0 ? ` (not answering: ${closed.join(', ')})` : ''}`);
  if (fwdPid === null || closed.length > 0) warn.push('the device forwarder is down: run qa-local/qa.sh restart');

  const slipsPid = pidUp('slips');
  line('slip printers', slipsPid !== null ? UP : DOWN, slipsPid !== null ? 'the fake printers (+ text copies of a USB printer added in hub admin)' : '(no process: nothing prints, no slip files)');
  if (slipsPid === null) warn.push('the slip printers are down: run qa-local/qa.sh restart');

  let off = new Set<string>();
  try {
    off = new Set(readFileSync(PRINTERS_OFF_FILE, 'utf8').split(/\s+/).filter((x) => x !== ''));
  } catch {
    // none off
  }
  type Hp = { printer_id: string; name: string; address: string; last_error: string | null; last_ack_at: number | null };
  const inHub = (where: string, arg: string): Hp | null => {
    try {
      const db = hubSqlite();
      try {
        return (
          (db
            .prepare(
              `SELECT p.printer_id, p.name, p.address, r.last_error, r.last_ack_at FROM printers p LEFT JOIN printer_runtime r ON r.printer_id = p.printer_id
                WHERE p.archived_at IS NULL AND ${where} ORDER BY p.updated_at DESC LIMIT 1`,
            )
            .get(arg) as Hp | undefined) ?? null
        );
      } finally {
        db.close();
      }
    } catch {
      return null;
    }
  };
  for (const [key, name, port] of [
    ['counter', 'Counter printer', PORTS.counterPrinter],
    ['kitchen', 'Kitchen printer', PORTS.kitchenPrinter],
  ] as const) {
    const ok = await answers(st.printer_host ?? st.lan_ip, port);
    if (!off.has(key) && !ok) warn.push(`${name} does not answer at ${st.printer_host ?? st.lan_ip}:${port}: run qa-local/qa.sh restart`);
    const h = inHub(`p.connection = 'lan' AND p.address LIKE ?`, `%:${port}`);
    const hub =
      h === null
        ? 'not registered in the hub (add it in hub admin)'
        : `in the hub as "${h.name}" (${h.address}) · ${h.last_error !== null ? `last send FAILED (${h.last_error})` : h.last_ack_at !== null ? `last printed ${hhmmss(h.last_ack_at)}` : 'nothing printed yet'}`;
    line(`  ${name}`, off.has(key) ? 'OFF' : ok ? UP : DOWN, `${st.printer_host ?? st.lan_ip}:${port}${off.has(key) ? ' (qa.sh printer off)' : ''} · ${hub}`);
  }
  const usb = inHub(`p.connection = 'usb' AND p.address LIKE ?`, '%');
  line('  USB thermal', existsSync(USB_PRINTER) ? 'here' : '-', `${existsSync(USB_PRINTER) ? `${USB_PRINTER} connected` : `no ${USB_PRINTER}`} · ${usb === null ? 'not added in the hub' : `in the hub as "${usb.name}" (${usb.address})`}`);

  let now = '?';
  try {
    now = lanIp();
  } catch {
    warn.push('no LAN address: is Wi-Fi on?');
  }
  let adv: string | null = null;
  try {
    adv = (JSON.parse(readFileSync(hubConfigPath(), 'utf8')) as { advertised_host?: string }).advertised_host ?? null;
  } catch {
    adv = null;
  }
  const same = now === st.lan_ip && (adv === null || adv === now);
  line('LAN IP', same ? 'ok' : 'CHANGED', same ? `${now}${adv === null ? ' (hub not provisioned yet)' : ''}` : `this machine ${now}, the kit started at ${st.lan_ip}${adv === null ? '' : `, the hub was provisioned at ${adv}`}: run qa-local/qa.sh restart`);
  if (!same) warn.push('the LAN address changed');

  const hub = await hubNowMs();
  const mach = wallNow();
  if (hub === null) line('clock', '-', `${hubStatus === 'setup' ? 'hub in setup: no clock yet' : 'hub not answering'} · machine ${hhmmss(mach)}`);
  else {
    const shift = clockOffset();
    const diff = (hub - mach - shift) / 1_000;
    const ok = Math.abs(diff) <= 2;
    line('clock', ok ? 'ok' : 'DIFF', `hub ${hhmmss(hub)} · machine ${hhmmss(mach)} · ${diff >= 0 ? '+' : ''}${diff.toFixed(1)} s${shift !== 0 ? ` (kit hub clock: ${shift >= 0 ? '+' : '-'}${Math.round(Math.abs(shift) / 60_000)} min, qa.sh clock show)` : ''}`);
    if (!ok) warn.push(`the hub's clock is ${Math.abs(diff).toFixed(0)} s ${diff < 0 ? 'behind' : 'ahead of'} this machine`);
  }

  const awake = pidUp('awake');
  line('sleep / suspend', awake !== null ? 'off' : 'ON', awake !== null ? 'blocked while the kit runs' : 'NOT blocked: keep the laptop awake and plugged in (lid open), or the hub clock stops');
  if (awake === null) warn.push('sleep is not blocked');

  console.log(warn.length === 0 ? 'ALL OK' : `WARNING: ${warn.join(' · ')}`);
}

void (KIT === 'blank' ? blankMain() : main()).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
