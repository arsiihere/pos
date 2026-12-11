// QA-only (QA22): `qa.sh clock HH:MM | +<n>m | +<n>h | show` — the hub's clock, for a day across midnight or two business
// days on one calendar date, without touching the laptop's clock. It writes qa-local/.state/hub-clock.json
// ({"offset_ms"}: hub time = laptop time + offset); src/clock-shift.cjs applies it in the hub process, and qa.sh restarts
// the hub (data kept) so the hub takes it. FORWARD ONLY: the hub never runs behind its last event, so `HH:MM` means the
// NEXT HH:MM after the hub's current time (today or tomorrow, Pakistan time, UTC+5, no DST). Real time again only through a
// reset (fresh / setup / rush / dinein / ready delete the file). One step moves at most 36 h.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATE } from './env';

const FILE = join(STATE, 'hub-clock.json');
const PKT = 5 * 3_600_000; // Asia/Karachi: UTC+5 all year
const MAX_STEP = 36 * 3_600_000;

function offset(): number {
  if (!existsSync(FILE)) return 0;
  try {
    const j = JSON.parse(readFileSync(FILE, 'utf8')) as { offset_ms?: unknown };
    return typeof j.offset_ms === 'number' && Number.isFinite(j.offset_ms) ? j.offset_ms : 0;
  } catch {
    return 0;
  }
}

const fmt = (ms: number): string => new Date(ms + PKT).toISOString().replace('T', ' ').slice(0, 16);
const dur = (ms: number): string => {
  const m = Math.round(ms / 60_000);
  return `${m < 0 ? '-' : '+'}${Math.floor(Math.abs(m) / 60)} h ${Math.abs(m) % 60} min`;
};

function target(arg: string, hubNow: number): number {
  const hm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(arg);
  if (hm !== null) {
    const local = hubNow + PKT;
    const dayStart = local - (local % 86_400_000);
    let t = dayStart + (Number(hm[1]) * 60 + Number(hm[2])) * 60_000 - PKT;
    if (t <= hubNow) t += 86_400_000;
    return t;
  }
  const rel = /^\+([1-9]\d{0,3})([mh])$/.exec(arg);
  if (rel !== null) return hubNow + Number(rel[1]) * (rel[2] === 'h' ? 3_600_000 : 60_000);
  throw new Error('usage: qa.sh clock HH:MM (the next HH:MM, forward only) | +<n>m | +<n>h | show');
}

const arg = process.argv[2] ?? 'show';
const now = Date.now();
const off = offset();
if (arg === 'show') {
  console.log(off === 0 ? `hub clock: real time (${fmt(now)})` : `hub clock: ${fmt(now + off)} (laptop ${fmt(now)}, ${dur(off)}); real time again on the next reset (fresh)`);
} else {
  const t = target(arg, now + off);
  if (t - (now + off) > MAX_STEP) throw new Error(`one step moves at most 36 h (asked ${dur(t - now - off)})`);
  writeFileSync(FILE, JSON.stringify({ offset_ms: t - now, set_at: new Date(now).toISOString(), asked: arg }) + '\n');
  console.log(`hub clock set to ${fmt(t)} (laptop ${fmt(now)}, ${dur(t - now)}); restarting the hub so it takes it (data kept)…`);
}
