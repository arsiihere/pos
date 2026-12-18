/* global process, URL */
// 10 §6.2 (B-1…B-3): the hub bundle. src/cli.ts → hub.mjs (the only dispatcher, A3e), usb-child.ts → usb-child.mjs.
// ⚠️ src/launcher/main.ts → launcher.mjs joins ENTRIES when the launcher exists (10 plan task 6).
// The natives stay outside the bundle (A7: node_modules/ beside hub.mjs, copied by package-hub.mjs).
// Usage: node build.mjs [--out <dir>] [--version <x.y.z>]   (defaults: dist/bundle, 0.0.0 = dev, A10)
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HUB_DIR = fileURLToPath(new URL('./', import.meta.url));

const ENTRIES = {
  hub: 'src/cli.ts',
  'usb-child': 'src/print/transport/usb-child.ts',
};

export async function buildHub({ outdir, version }) {
  await build({
    absWorkingDir: HUB_DIR,
    entryPoints: ENTRIES,
    outdir,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['better-sqlite3', '@node-rs/argon2'],
    // bundled CommonJS packages call require(); ESM output has none
    banner: { js: "import { createRequire as __posCreateRequire } from 'node:module'; const require = __posCreateRequire(import.meta.url);" },
    // A3c: appPath reads files relative to hub.mjs; A10: /health's hub_version and the cloud calls carry this build
    define: { __POS_HUB_BUNDLED__: 'true', __POS_HUB_VERSION__: JSON.stringify(version) },
    logLevel: 'warning',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: 'string' }, version: { type: 'string' } } });
  await buildHub({ outdir: values.out ?? `${HUB_DIR}dist/bundle`, version: values.version ?? '0.0.0' });
}
