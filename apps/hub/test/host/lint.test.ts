// @vitest-environment node
// 10 T4 (A2, A3g; plan task 2): planted OS-specific `process` members fail lint outside src/host/ and src/launcher/;
// `new Database(` fails outside db/connection.ts, except `:memory:` in tests; the real hub tree passes.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

async function errorsFor(eslint: ESLint, code: string, relPath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: root + relPath });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => `${m.ruleId}: ${m.message}`);
}

const platform = 'export const w = process.platform === "win32";\n';
const uid = 'export const u = process.getuid?.();\n';
const euid = 'export const u = process.geteuid?.();\n';
const gid = 'export const g = process.getgid?.();\n';
const db = "import Database from 'better-sqlite3';\nexport const d = new Database('/tmp/x.sqlite');\n";
const memory = "import Database from 'better-sqlite3';\nexport const d = new Database(':memory:');\n";

describe('[10 T4] host lint rules', () => {
  it('A2: process.platform / getuid / geteuid / getgid only in src/host/ and src/launcher/ (tests excluded)', async () => {
    const eslint = new ESLint({ cwd: root });
    for (const code of [platform, uid, euid, gid]) {
      for (const file of ['apps/hub/src/x.ts', 'apps/hub/src/print/x.ts', 'apps/hub/src/main.ts', 'apps/hub/src/setup/issue-admin-bootstrap.ts', 'apps/hub/src/lib/clock.ts']) {
        expect(await errorsFor(eslint, code, file), `${file}: ${code}`).toEqual([expect.stringContaining('10 A2')]);
      }
      for (const file of ['apps/hub/src/host/x.ts', 'apps/hub/src/launcher/x.ts', 'apps/hub/src/x.test.ts', 'apps/hub/test/x.test.ts']) {
        expect(await errorsFor(eslint, code, file), `${file}: ${code}`).toEqual([]);
      }
    }
  }, 60_000);

  it('A3g: new Database( only in db/connection.ts; :memory: allowed in tests', async () => {
    const eslint = new ESLint({ cwd: root });
    for (const file of ['apps/hub/src/x.ts', 'apps/hub/src/host/x.ts', 'apps/hub/src/main.ts', 'apps/hub/test/x.test.ts', 'apps/hub/test/helpers/x.ts', 'apps/hub/src/x.test.ts']) {
      expect(await errorsFor(eslint, db, file), file).toEqual([expect.stringContaining('10 A3g')]);
    }
    expect(await errorsFor(eslint, memory, 'apps/hub/src/x.ts')).toEqual([expect.stringContaining('10 A3g')]);
    expect(await errorsFor(eslint, db, 'apps/hub/src/db/connection.ts')).toEqual([]);
    expect(await errorsFor(eslint, memory, 'apps/hub/test/x.test.ts')).toEqual([]);
    expect(await errorsFor(eslint, memory, 'apps/hub/src/x.test.ts')).toEqual([]);
  }, 60_000);

  it('the F §6.7 bans stay on hub source next to the host rules', async () => {
    const eslint = new ESLint({ cwd: root });
    expect(await errorsFor(eslint, 'export const t = Date.now();\n', 'apps/hub/src/x.ts')).toEqual([expect.stringContaining('F §6.7')]);
    expect(await errorsFor(eslint, 'export const t = Date.now();\n', 'apps/hub/src/host/x.ts')).toEqual([expect.stringContaining('F §6.7')]);
    expect(await errorsFor(eslint, 'export const t = Date.now();\n', 'apps/hub/src/main.ts')).toEqual([]);
  }, 60_000);

  it('the real hub tree passes', async () => {
    const eslint = new ESLint({ cwd: root });
    const results = await eslint.lintFiles(['apps/hub']);
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.message}`));
    expect(errors).toEqual([]);
  }, 120_000);
});
