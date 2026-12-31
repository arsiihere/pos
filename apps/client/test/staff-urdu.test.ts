import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import plan from '../../../docs/plans/urdu-staff-texts.md?raw';
import { en } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';
import { piece, setLanguage } from '../src/i18n';
import { itemText } from '../src/i18n/line-qty';
import { seedName } from '../src/i18n/seed-names';

// Owner 2026-12-30 (docs/plans/urdu-staff-texts.md): no text the staff sees falls back to English. The test finds the
// screen of a text by its key in the code ('a.b' or `a.${…}`): a text without Urdu may stand only on the pages below,
// or in SIGNS.
const SRC = join(__dirname, '../src');
const EN = en as Record<string, string>;
const UR = ur as Record<string, string | undefined>;

/** pages of the owner or the installer; and the kitchen wall screen, English for now (owner 2026-12-30) */
const NOT_STAFF = [
  'features/owner/',
  'features/owner-view/',
  'features/admin/fiscal/',
  'features/admin/kitchen-screens/',
  'features/admin/owner/',
  'features/admin/printers/',
  'features/kds/',
  'features/native/DeviceHealth.tsx', // the installer's page of the Android app
];

/** refusals of the owner app's lists: the staff's code can only name them by their common start */
const OWNER_ERRORS = ['errors.CONFIG_NAME_TAKEN_table', 'errors.CONFIG_NAME_TAKEN_stock_item_code', 'errors.STAFF_NAME_TAKEN', 'errors.LAST_ADMIN_REQUIRED', 'errors.OWN_ADMIN_ACCESS', 'errors.OWN_ADMIN_ACCESS_owner_not_linked'];

/** a sign, the same in both languages */
const SIGNS = ['inventory.cost_per', 'inventory.count.zero', 'inventory.sheet.none'];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'i18n' ? [] : files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

/** key → the files that show it: by the whole key, and by the longest start of it that is completed in the code */
function screens(): (key: string) => string[] {
  const whole = new Map<string, Set<string>>();
  const starts = new Map<string, Set<string>>();
  const put = (m: Map<string, Set<string>>, k: string, f: string) => void (m.get(k) ?? m.set(k, new Set()).get(k)!).add(f);
  for (const p of files(SRC)) {
    const f = relative(SRC, p).replaceAll('\\', '/');
    const code = readFileSync(p, 'utf8');
    for (const m of code.matchAll(/['"`]([a-z]\w*(?:\.[\w-]+)+)['"`]/g)) put(whole, m[1]!, f);
    for (const m of code.matchAll(/`([a-z]\w*(?:\.[\w-]+)*\.?[\w-]*)\$\{/g)) if (m[1]!.includes('.')) put(starts, m[1]!, f);
  }
  return (key) => {
    const own = whole.get(key);
    const best = [...starts.keys()].filter((s) => key.startsWith(s)).sort((a, b) => b.length - a.length)[0];
    return [...(own ?? []), ...(best === undefined ? [] : starts.get(best)!)];
  };
}

describe('[owner 2026-12-30] Urdu for every staff text', () => {
  const missing = Object.keys(EN).filter((k) => UR[k] === undefined && !SIGNS.includes(k) && !OWNER_ERRORS.includes(k));

  it('no text of a staff screen is without Urdu', () => {
    const at = screens();
    const open = missing.flatMap((k) => {
      const staff = at(k).filter((f) => !NOT_STAFF.some((n) => f.startsWith(n)));
      return staff.length === 0 ? [] : [`${k} (${staff.join(', ')}): ${EN[k]}`];
    });
    expect(open).toEqual([]);
  });

  it('a text without Urdu that no screen shows is on the plan\'s list of old leftovers, so a text the scan cannot place is noticed', () => {
    const left = new Set([...plan.split('\n## ? No screen found by the scan')[1]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!));
    const at = screens();
    expect(missing.filter((k) => at(k).length === 0 && !left.has(k))).toEqual([]);
  });

  it('an Urdu text is written in Urdu, except signs, names of devices and an example address', () => {
    const own = ['owner.login.brand', 'pin.label', 'billing.count.note_value', 'alerts.amount', 'billing.report.z_no', 'dl.address_ph', 'devices.suggest.counter', 'devices.suggest.tablet', 'devices.suggest.phone', 'devices.suggest.kds', 'devices.suggest.kds_none'];
    const words = (t: string) => /[A-Za-z]{2,}/.test(t.replace(/\{\w+\}/g, ''));
    expect(Object.keys(EN).filter((k) => UR[k] !== undefined && words(UR[k]!) && !/[\u0600-\u06ff]/.test(UR[k]!) && !own.includes(k))).toEqual([]);
  });

  it('QA P9-39, P9-40, P9-46: a credit note does not read as money given back, nor a wish to pay as a payment', () => {
    expect(UR['audit.action.invoice_credited']).toContain('کریڈٹ نوٹ');
    expect(UR['audit.action.invoice_credited']).not.toContain('واپس');
    expect(UR['billing.reopen.done']).toContain('کریڈٹ نوٹ');
    // a sign-off can also be a dispute
    expect(UR['audit.action.shift_variance_signed_off']).not.toContain('منظور');
    // P9-46: the rider takes change along, never money back
    expect(UR['dd.pays_with']).toContain('کھلا');
    expect(UR['dd.pays_with']).not.toContain('واپس');
    const said = (k: string) => UR[k]!.replace(/\{\w+\}/g, '');
    expect(said('billing.desk.asked_mode')).not.toBe(said('billing.desk.ret.paid_by'));
  });

  it('QA P9-53: a rider short of money owes it: never the words of what we owe a supplier', () => {
    expect(UR['dc.owes_short']).toContain('کے ذمے');
    expect(UR['dc.owes_short']).not.toContain('دینے ہیں');
    expect(UR['kh.we_owe']).toContain('دینے ہیں');
  });

  it('[QA P9-58] a debt the rider has paid back never reads as still due', () => {
    expect(ur['billing.report.rider.repaid']).toBe('واجب رقم واپس ملی');
  });

  it('every Urdu text keeps the {places} of the English one', () => {
    // these take other places, which their code fills too: Urdu says all before the rest, no weekday, and the item
    const own = ['pj.left_of', 'audit.date', 'inventory.entry.count_first'];
    const holes = (t: string) => [...new Set([...t.matchAll(/\{\w+\}/g)].map((m) => m[0]))].sort().join();
    expect(Object.keys(EN).filter((k) => UR[k] !== undefined && !own.includes(k) && holes(UR[k]!) !== holes(EN[k]!))).toEqual([]);
  });

  it('QA P9-50: in Urdu each count stays with its dish and a time stays whole; the names of the start read in Urdu, the owner\'s own as typed', () => {
    try {
      setLanguage('ur');
      expect([itemText('Tikka', { units: 2 }), itemText('Boti', { units: 1 })].join('، ')).toBe('\u20682 × Tikka\u2069، \u20681 × Boti\u2069');
      expect(piece('3:22 PM')).toBe('\u20683:22 PM\u2069');
      expect([seedName('Cash'), seedName('Supplies'), seedName('Card · HBL'), seedName('Hassan bhai')]).toEqual(['کیش', 'سامان', 'کارڈ · HBL', 'Hassan bhai']);
      setLanguage('en');
      expect(itemText('Tikka', { units: 2 })).toBe('2 × Tikka');
      expect([piece('3:22 PM'), seedName('Cash')]).toEqual(['3:22 PM', 'Cash']);
    } finally {
      setLanguage('en');
    }
  });
});
