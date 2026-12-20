/// <reference types="node" />
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

async function messages(file: string, code: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: REPO });
  const [result] = await eslint.lintText(code, { filePath: `${REPO}${file}` });
  return (result?.messages ?? []).map((m) => m.message);
}

// 10 §3.1a A3c: in the bundle every module's import.meta.url is hub.mjs, so a `new URL('../…', import.meta.url)`
// that leaves its module's folder reads the wrong place. The lint rule keeps them out of apps/hub/src.
describe('[10 §3.1a A3c] lint: no new URL(…, import.meta.url) leaving its folder in apps/hub/src', () => {
  const leaving = "export const DIR = new URL('../db/migrations', import.meta.url);\n";

  it('is refused in apps/hub/src', async () => {
    expect(await messages('apps/hub/src/lib/sample.ts', leaving)).toContainEqual(expect.stringMatching(/appPath/));
  });

  it('is allowed in tests and outside apps/hub/src', async () => {
    expect(await messages('apps/hub/test/lib/sample.test.ts', leaving)).not.toContainEqual(expect.stringMatching(/appPath/));
    expect(await messages('apps/cloud/src/lib/sample.ts', leaving)).not.toContainEqual(expect.stringMatching(/appPath/));
  });

  it('a module still reaching its own folder is not this rule', async () => {
    const own = "export const F = new URL('./x.sql', import.meta.url);\n";
    expect(await messages('apps/hub/src/lib/sample.ts', own)).not.toContainEqual(expect.stringMatching(/appPath/));
  });
});
