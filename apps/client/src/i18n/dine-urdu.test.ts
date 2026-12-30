// S35 f keeps node:* out of the browser code; this test reads the dine screens' sources from disk to list their keys
/* eslint-disable no-restricted-imports */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, describe, expect, it } from 'vitest';
import { en, type MessageKey } from './en';
import { setLanguage, t } from './index';
import { ur } from './ur';
import { compReasonText, reasonChips } from '../features/staff/orders/actions/comp-reasons';

// ⚠️ 02a v1.1.29 DN-88 (QA21-23): the Urdu tablet still read English — "Mark served", "Comp", "Remove items", "Only
// before the kitchen starts. Free, no approval", "Needs a manager's approval · online only", "Pick a reason", "Ask for
// approval", "Void asked — waiting for approval", "Withdraw", "Bilal has this table…". A missing Urdu key falls back to
// English without a sound, so this test lists every key the dine screens name (any quoted en key in their sources, a
// key map's included) and fails on one with no Urdu, or with placeholders other than the English ones.

const FEATURES = join(__dirname, '..', 'features');
const DINE_SCREENS = [
  'staff/tables',
  'staff/orders/table-view',
  'staff/orders/actions',
  'staff/orders/view',
  'staff/orders/sheets',
  'staff/orders/order-screen',
  'staff/orders/late',
  'staff/orders/zones',
  'voids',
];

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const isKey = (s: string): s is MessageKey => Object.hasOwn(en, s);
const dineKeys = (): Map<MessageKey, string> => {
  const found = new Map<MessageKey, string>();
  for (const dir of DINE_SCREENS)
    for (const file of sources(join(FEATURES, dir)))
      for (const m of readFileSync(file, 'utf8').matchAll(/'([a-z0-9_]+(?:\.[a-z0-9_]+)+)'/g)) if (isKey(m[1]!)) found.set(m[1], file.slice(FEATURES.length + 1));
  return found;
};
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => setLanguage('en'));

describe('[02a v1.1.29 DN-88, QA21-23] the dine screens are Urdu on an Urdu tablet', () => {
  it('finds the dine screens\' keys (the scan itself works)', () => {
    const keys = dineKeys();
    expect(keys.size).toBeGreaterThan(300);
    for (const k of ['served.title', 'comp.do', 'remove.title', 'void.toast.asked', 'sheet.read_only_holder'] as const) expect(keys.has(k)).toBe(true);
  });

  // QA S-2: the PIN box's title and the line under Approve / Reject stood in English in an Urdu request
  it('[01d QA S-2] a request is answered in Urdu, the PIN words too', () => {
    for (const k of ['answer.pin_title_approve', 'answer.pin_title_reject', 'void.answer.pin_both'] as const) {
      expect(ur[k], k).toMatch(/[\u0600-\u06FF]/);
      expect(holes(ur[k]!)).toEqual(holes(en[k]));
    }
  });

  it('every key a dine screen names has Urdu', () => {
    const missing = [...dineKeys()].filter(([k]) => ur[k] === undefined).map(([k, file]) => `${k} (${file})`);
    expect(missing).toEqual([]);
  });

  it('each Urdu text keeps the English placeholders', () => {
    const wrong = [...dineKeys().keys()].filter((k) => ur[k] !== undefined && holes(ur[k]).join() !== holes(en[k]).join());
    expect(wrong).toEqual([]);
  });

  // ⚠️ 02b v1.0.58 DN-B73 (QA22-4): the free-item reason chips were still English ("Late", "Wrong item", "Quality",
  // "Guest"); the built-in defaults are keys now, the owner's own chips are data
  it('the built-in comp reasons read Urdu; an owner-typed reason stays as typed (QA22-4)', () => {
    const keys = ['comp.reason.late', 'comp.reason.wrong_item', 'comp.reason.quality', 'comp.reason.guest', 'comp.other'] as const;
    const scanned = dineKeys();
    for (const k of keys) expect(scanned.has(k), k).toBe(true);
    setLanguage('ur');
    for (const k of keys) {
      expect(t(k)).not.toBe(en[k]);
      expect(t(k)).toMatch(/[؀-ۿ]/);
    }
    const labels = reasonChips(['Late', 'Wrong item', 'Quality', 'Guest', 'Bhai ka mehmaan']).map((c) => c.label);
    expect(labels.slice(0, 4).every((l) => /[؀-ۿ]/.test(l))).toBe(true);
    expect(labels[4]).toBe('Bhai ka mehmaan');
    expect(compReasonText('Late')).toBe(t('comp.reason.late'));
  });

  it('the QA21-23 strings read Urdu', () => {
    setLanguage('ur');
    const keys = ['served.title', 'comp.do', 'remove.title', 'remove.sub', 'comp.needs_manager', 'comp.pick_reason', 'comp.ask', 'void.toast.asked', 'comp.withdraw', 'void.pending.other', 'sheet.read_only_holder'] as const;
    for (const k of keys) {
      expect(t(k)).not.toBe(en[k]);
      expect(t(k)).toMatch(/[؀-ۿ]/);
    }
  });
});
