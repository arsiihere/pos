import { describe, expect, it } from 'vitest';
import { printerUsers } from './printer-users';
import type { BillRoute, StationOutput } from './api';

// 03c v1.0.37 PQ28-1 (QA28 #78): "Used by" names the stations and the bill routes on a printer.
const out = (station_id: string, name: string, mode: StationOutput['mode'], printer_id: string | null, archived = false): StationOutput => ({
  station_id,
  name,
  mode,
  printer_id,
  show_taker: true,
  show_order_id: true,
  screen_paired: true,
  archived,
});
const names: Record<string, string> = { 'device:D1': 'Counter 1', 'zone:Z1': 'Ground · Garden' };
const routeName = (id: string) => names[id] ?? id;

describe('[03c v1.0.37 PQ28-1] printerUsers', () => {
  it('a printer that is only the bill printer is used by the bill routes, not "nothing"', () => {
    const routes: BillRoute[] = [{ scope: 'default', ref_id: '', printer_id: 'P1' }];
    expect(printerUsers('P1', [], routes, routeName)).toEqual(['bill printer: all bills']);
  });

  it('stations first (archived left out), then each route naming the printer: device, zone, reports', () => {
    const outputs = [out('S1', 'Grill', 'printer', 'P1'), out('S2', 'Fryer', 'printer', 'P1', true), out('S3', 'Cold', 'printer', 'P2')];
    const routes: BillRoute[] = [
      { scope: 'device', ref_id: 'D1', printer_id: 'P1' },
      { scope: 'zone', ref_id: 'Z1', printer_id: 'P1' },
      { scope: 'report', ref_id: '', printer_id: 'P1' },
      { scope: 'default', ref_id: '', printer_id: 'P2' },
    ];
    const users = printerUsers('P1', outputs, routes, routeName);
    expect(users).toHaveLength(4);
    expect(users[0]).toMatch(/^Grill \(/);
    expect(users.slice(1)).toEqual(['bill printer: Counter 1', 'bill printer: Ground · Garden', 'reports']);
    expect(printerUsers('P3', outputs, routes, routeName)).toEqual([]);
  });
});
