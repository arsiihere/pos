import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { DESK_STRINGS } from '../desk/strings.gen';
import table from '../../../../../docs/design/handoff/07-owner-view/strings-table.md?raw';

// 07 v0.9.3 §8 (labels), D-1; strings-table.md: every `new` owner_view.* / admin.owner.* key goes into en.ts and ur.ts
// with the hand-off's text; every `desk` key is reused as built (DESK_STRINGS), never copied.

interface Row {
  key: string;
  source: string;
  en: string;
  ur: string;
}

const rows: Row[] = table
  .split('\n')
  .map((line) => /^\| `([^`]+)` \| (\w+) \| (.*) \| (.*) \|$/.exec(line))
  .filter((m): m is RegExpExecArray => m !== null)
  .map((m) => ({ key: m[1]!, source: m[2]!, en: m[3]!, ur: m[4]! }));

const nbsp = (s: string): string => s.replace(/\u00a0/g, ' ');
// Urdu round (QA P9-51): the app writes "void" in one way, ووئڈ; the hand-off's table still has the other spelling
const oneVoid = (s: string): string => s.replaceAll('وائیڈ', 'ووئڈ');
const enAll = en as Record<string, string>;
const urAll = ur as Record<string, string | undefined>;
const ownerKeys = Object.keys(enAll).filter((k) => k.startsWith('owner_view.') || k.startsWith('admin.owner.'));

describe('[07 §8, strings-table.md] owner view strings', () => {
  it('reads the table (230 keys)', () => {
    expect(rows.length).toBeGreaterThan(200);
  });

  it('every new owner_view.* and admin.owner.* key is in en.ts and ur.ts with the table text', () => {
    const fresh = rows.filter((r) => r.source === 'new' && (r.key.startsWith('owner_view.') || r.key.startsWith('admin.owner.')));
    expect(fresh.length).toBeGreaterThan(150);
    for (const r of fresh) {
      expect(enAll[r.key], r.key).toBe(r.en);
      // v0.9.9 §23 Q07-84: a no-break space ("2:31 PM تک") reads as a space in the table, as for the desk keys
      expect(nbsp(urAll[r.key] ?? ''), r.key).toBe(oneVoid(r.ur));
    }
  });

  it('every desk key the owner view uses is the desk table’s, en + ur, unchanged', () => {
    for (const r of rows.filter((x) => x.source === 'desk')) {
      const desk = (DESK_STRINGS as Record<string, readonly [string, string]>)[r.key];
      expect(desk, r.key).toBeDefined();
      // the desk joins a word and its number with a no-break space by hand (05 v1.0.55 QA5-29): the built text wins
      expect(nbsp(desk![0]), r.key).toBe(r.en);
      expect(nbsp(desk![1]), r.key).toBe(r.ur);
    }
  });

  it('the app key "Wallet not received" is the desk’s own, en + ur', () => {
    expect(enAll['desk.s5.wallet_not_received']).toBe('Wallet not received');
    expect(urAll['desk.s5.wallet_not_received']).toBe('والٹ کی رقم نہیں ملی');
  });

  it('every owner view key has its Urdu', () => {
    for (const k of ownerKeys) expect(urAll[k], k).toBeTruthy();
  });

  it('[D-1] no owner string says "Z" (void is "Void value (not on the day report)")', () => {
    expect(enAll['owner_view.k.void']).toBe('Void value (not on the day report)');
    const texts = [
      ...ownerKeys.flatMap((k) => [enAll[k]!, urAll[k] ?? '']),
      ...rows.filter((r) => r.source === 'desk').flatMap((r) => [r.en, r.ur]),
      enAll['billing.report.z_no']!,
    ];
    for (const s of texts) {
      expect(s, s).not.toMatch(/\bZ\b|\bZ-|Z[ -]?report|Z report/i);
    }
    // the check itself catches the forms the desk once used
    expect('Void value (not on the Z)').toMatch(/\bZ\b/);
    expect('Z-report').toMatch(/\bZ-/);
  });
});

describe('[v0.9.5 §19 help texts] every leakage help text follows the void wording rules', () => {
  it('no owner help text says a void was "before it was billed" (after-print voids are on the bill)', () => {
    const help = Object.entries(en).filter(([k]) => k.startsWith('owner_view.') && k.includes('help'));
    expect(help.length).toBeGreaterThan(2);
    for (const [k, v] of help) expect(v, k).not.toMatch(/before it was billed|before the bill was made|before billing/i);
    expect(en['owner_view.leak.help']).toContain('plus items removed after the check bill was printed'); // re-check F1 (Q07-99): the void card's definition
  });
});
