import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// ⚠️ 05 v1.0.55 QA5-18 (R5-18; QA5 lead triage, global guard "token label helper"): a token is named by the one helper
// (`i18n/token-label`), never written "#7" by hand. This guard fails CI on any new place that builds "#<n>" for a
// screen: a template `#${…}`, JSX text `#{…}`, or `'#' + …`. Hash routes, React keys and the receipt's "DUPLICATE #n"
// are not tokens and are allowed by name.

const ROOT = join(__dirname, '..', 'src');
const ALLOWED = /href|hash|location|history|window\.open|key: `|DUPLICATE|\.join\('#'\)/;
const BUILT = /`#\$\{|(^|>)\s*#\{|'#'\s*\+|"#"\s*\+/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) && !n.endsWith('.gen.ts') ? [p] : [];
  });
}

describe('[05 v1.0.55 QA5-18 R5-18] guard: no "#<n>" token built outside the token helper', () => {
  it('no source line builds "#" + a value for a screen', () => {
    const hits: string[] = [];
    for (const f of files(ROOT)) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
          if (BUILT.test(line) && !ALLOWED.test(line)) hits.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
