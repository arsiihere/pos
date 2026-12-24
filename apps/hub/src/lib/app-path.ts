/// <reference types="node" />
import { fileURLToPath } from 'node:url';

// 10 §3.1a A3c: every file the hub reads from its install goes through appPath(rel). `rel` is the bundle layout
// (app/<v>/…, A7). Bundled (build.mjs sets __POS_HUB_BUNDLED__): relative to hub.mjs — in the bundle this module's
// import.meta.url is hub.mjs. Dev (tsx from the checkout): the same name in the repo.
declare const __POS_HUB_BUNDLED__: boolean | undefined;

const DEV: ReadonlyArray<readonly [string, string]> = [
  ['db/migrations', 'apps/hub/src/db/migrations'],
  ['ui-kit/', 'packages/ui-kit/'],
  ['client/dist/', 'apps/client/dist/'],
  ['usb-child.mjs', 'apps/hub/src/print/transport/usb-child.ts'],
  ['hub.mjs', 'apps/hub/src/cli.ts'], // 10 A20: the verify-backup child runs the hub's own entry
  ['assets/fonts/', 'apps/hub/assets/fonts/'], // ⚠️ 03c v1.0.42 IM-4: the image-mode slip fonts
];

export type AppPathMode = 'bundled' | 'dev';

/** The pure lookup: `base` is the folder of hub.mjs (bundled) or the repo root (dev), with a trailing separator. */
export function appPathIn(mode: AppPathMode, base: string, rel: string): string {
  for (const [name, dev] of DEV) {
    if (rel === name || rel.startsWith(name.endsWith('/') ? name : `${name}/`)) {
      if (rel.split('/').includes('..')) break;
      return base + (mode === 'bundled' ? rel : dev + rel.slice(name.length));
    }
  }
  throw new Error(`appPath: ${rel} is not part of the hub bundle`);
}

export const BUNDLED = typeof __POS_HUB_BUNDLED__ === 'boolean' && __POS_HUB_BUNDLED__;

const BASE = fileURLToPath(new URL(BUNDLED ? './' : '../../../../', import.meta.url));

export function appPath(rel: string): string {
  return appPathIn(BUNDLED ? 'bundled' : 'dev', BASE, rel);
}

/** 10 v0.22 BR-29: the running build's folder (`app/<v>/`, where hub.mjs lies) when bundled; null in dev */
export function runningBuildDir(): string | null {
  return BUNDLED ? BASE : null;
}
