/// <reference types="node" />
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { appPath, appPathIn } from './app-path.js';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

// 10 §3.1a A3c: every file the hub reads from its install goes through appPath(rel). `rel` is the bundle layout
// (app/<v>/…, A7); in dev (tsx from the checkout) the same name is found in the repo.
describe('[10 §3.1a A3c] appPath', () => {
  it('dev: each bundle name maps to its place in the repo', () => {
    expect(appPathIn('dev', REPO, 'db/migrations')).toBe(`${REPO}apps/hub/src/db/migrations`);
    expect(appPathIn('dev', REPO, 'ui-kit/')).toBe(`${REPO}packages/ui-kit/`);
    expect(appPathIn('dev', REPO, 'client/dist/staff/')).toBe(`${REPO}apps/client/dist/staff/`);
    expect(appPathIn('dev', REPO, 'usb-child.mjs')).toBe(`${REPO}apps/hub/src/print/transport/usb-child.ts`);
    expect(appPathIn('dev', REPO, 'hub.mjs')).toBe(`${REPO}apps/hub/src/cli.ts`); // 10 A20
  });

  it('bundled: every name is relative to the folder of hub.mjs', () => {
    expect(appPathIn('bundled', '/x/app/0.3.0/', 'db/migrations')).toBe('/x/app/0.3.0/db/migrations');
    expect(appPathIn('bundled', '/x/app/0.3.0/', 'client/dist/kds/')).toBe('/x/app/0.3.0/client/dist/kds/');
    expect(appPathIn('bundled', '/x/app/0.3.0/', 'usb-child.mjs')).toBe('/x/app/0.3.0/usb-child.mjs');
  });

  it('a name outside the bundle layout (or leaving it) is refused', () => {
    expect(() => appPathIn('dev', REPO, 'src/main.ts')).toThrow(/appPath/);
    expect(() => appPathIn('bundled', '/x/', '../config.json')).toThrow(/appPath/);
  });

  it('from the checkout (tsx) the dev paths exist', () => {
    expect(existsSync(appPath('db/migrations'))).toBe(true);
    expect(existsSync(appPath('ui-kit/tokens.css'))).toBe(true);
    expect(existsSync(appPath('usb-child.mjs'))).toBe(true);
    expect(existsSync(appPath('hub.mjs'))).toBe(true);
  });
});
