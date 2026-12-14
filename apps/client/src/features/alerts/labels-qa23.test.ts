// ⚠️ 01d v1.3.36 QA23-10: "Handi: 1 lines not started · 8 min" — the alert cards' own filler (fillLine) skipped the
// singular rule `fill` has. Every alert template now goes through the one filler, and a count of 1 reads singular.
import type { AlertCard, AlertLock } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { fillLine } from './fill-line';
import { alertText } from './labels';

const PLURAL_AFTER_ONE = /(^|[^\d])1 (people|orders|items|bills|lines|payments|requests|shifts|tables|days|drops|entries|tokens|returns|discounts|voids|notes|minutes|dishes|things)\b/;

describe('[01d v1.3.36 QA23-10] a count of 1 on an alert card reads singular', () => {
  it('the QA\'s card: "Handi: 1 line not started · 8 min"; 2 stays plural', () => {
    const lock: AlertLock = { kind_label_key: 'alert.station_not_started.lock', table_code: null, point_code: null, requester_name: null };
    const card = (quantity: number): AlertCard => ({ ...lock, kind_label_key: 'alert.station_not_started.card', device_name: null, details: { station_name: 'Handi', quantity, minutes_late: 8 } });
    expect(alertText({ kind: 'station_not_started', family: 'action', lock, card: card(1) })).toBe('Handi: 1 line not started · 8 min');
    expect(alertText({ kind: 'station_not_started', family: 'action', lock, card: card(2) })).toBe('Handi: 2 lines not started · 8 min');
  });

  it('every alert template (alert.* / alerts.*) filled with 1 in each slot has no "1 <plural>"', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('alert.') || k.startsWith('alerts.'));
    const bad: string[] = [];
    for (const k of keys) {
      const tpl = (en as Record<string, string>)[k]!;
      const slots = [...tpl.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
      if (slots.length === 0) continue;
      const out = fillLine(tpl, Object.fromEntries(slots.map((s) => [s, '1'])));
      if (PLURAL_AFTER_ONE.test(out)) bad.push(`${k}: ${out}`);
    }
    expect(bad).toEqual([]);
  });
});
