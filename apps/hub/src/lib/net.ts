/// <reference types="node" />
import { BlockList } from 'node:net';
import type os from 'node:os';
import type { NicKind } from '../host/types.js';

export function createNetMatcher(cidrs: string[]): (ip: string) => boolean {
  const list = new BlockList();
  for (const cidr of cidrs) {
    const slash = cidr.lastIndexOf('/');
    list.addSubnet(cidr.slice(0, slash), Number(cidr.slice(slash + 1)), 'ipv4');
  }
  return (ip) => {
    const v4 = ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
    try {
      return list.check(v4, 'ipv4');
    } catch {
      return false;
    }
  };
}

export interface HostChoice {
  address: string;
  kind: 'cable' | 'wifi' | 'other';
  name: string;
}

// M85: the setup page's address tiles: non-internal IPv4 without link-local, cable first, then Wi-Fi.
// ⚠️ 10 A26: the adapter's kind comes from the Host (`host.nicKind()`: Linux by name, Windows `Get-NetAdapter`);
// a `hidden` adapter (Windows `Virtual`) is left out.
export function hostChoices(ifaces: ReturnType<typeof os.networkInterfaces>, kindOf: (name: string) => NicKind): HostChoice[] {
  const choices: HostChoice[] = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    const kind = kindOf(name);
    if (kind === 'hidden') continue;
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== 'IPv4' || entry.address.startsWith('169.254.')) continue;
      choices.push({ address: entry.address, kind, name });
    }
  }
  const rank = { cable: 0, wifi: 1, other: 2 };
  return choices.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

// 00 M45 allowlist: localhost, 127.0.0.1 and the advertised host in use at start (setup mode: this PC's own addresses).
// 10 v0.22 BR-19 (replaces BR-12): `liveHost` reads the live config's `advertised_host` on each check, so a new address
// (SetHubAddress) passes at once; the address in use at start keeps passing until the next start. The live entry is
// cached until the value changes.
export function createHostMatcher(o: {
  port: number;
  advertisedHost: string | null;
  ownIPv4: string[];
  liveHost?: () => string | null | undefined;
}): (hostHeader: string | undefined) => boolean {
  const allowed = new Set<string>([`localhost:${o.port}`, `127.0.0.1:${o.port}`]);
  if (o.advertisedHost !== null) allowed.add(`${o.advertisedHost.toLowerCase()}:${o.port}`);
  else for (const ip of o.ownIPv4) allowed.add(`${ip.toLowerCase()}:${o.port}`);
  let liveSeen: string | null = o.advertisedHost;
  let liveEntry: string | null = null;
  return (hostHeader) => {
    if (hostHeader === undefined || hostHeader.length === 0) return false;
    const normalised = normaliseHost(hostHeader);
    if (normalised === null) return false;
    if (allowed.has(normalised)) return true;
    if (o.liveHost === undefined) return false;
    const live = o.liveHost() ?? null;
    if (live !== liveSeen) {
      liveSeen = live;
      liveEntry = live === null ? null : `${live.toLowerCase()}:${o.port}`;
    }
    return liveEntry !== null && normalised === liveEntry;
  };
}

function normaliseHost(header: string): string | null {
  const colon = header.lastIndexOf(':');
  if (colon <= 0) return null;
  let host = header.slice(0, colon).toLowerCase();
  const port = header.slice(colon + 1);
  if (host.endsWith('.')) host = host.slice(0, -1);
  return `${host}:${port}`;
}
