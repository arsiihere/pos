/* global process, URL */
// 02q T-20 (plan 13c): the load test as one ZIP with its own Node, no pnpm and no Git on the PC that runs it.
// Usage: node tools/qr-load/build.mjs <win32 | linux> [--test] [--out <dir>]     (default out: tools/qr-load/dist)
// It takes the hub's own package (apps/hub/package-hub.mjs: Node checked against nodejs.org, natives, migrations, pages) and
// puts the test in place of the hub's entry. Without --test the tree must be clean; --test takes the running Node, for a try here.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = fileURLToPath(new URL('./', import.meta.url));
const HUB = join(HERE, '../../apps/hub');
const { build } = createRequire(join(HUB, 'package.json'))('esbuild');

const { positionals, values } = parseArgs({ allowPositionals: true, options: { test: { type: 'boolean', default: false }, out: { type: 'string' } } });
const os = positionals[0];
if (os !== 'win32' && os !== 'linux') throw new Error('usage: build.mjs <win32 | linux> [--test] [--out <dir>]');
const out = values.out ?? join(HERE, 'dist');
const name = `qr-load-${os === 'win32' ? 'windows' : 'linux'}`;
const target = join(out, name);

const temp = mkdtempSync(join(tmpdir(), 'qr-load-'));
try {
  execFileSync(process.execPath, [join(HUB, 'package-hub.mjs'), os, ...(values.test ? ['--test'] : ['--build', readFileSync(join(HUB, 'deploy/BUILD'), 'utf8').trim()]), '--out', temp], { stdio: ['ignore', 'ignore', 'inherit'] });
  mkdirSync(out, { recursive: true });
  rmSync(target, { recursive: true, force: true });
  execFileSync('cp', ['-r', join(temp, readdirSync(temp)[0]), target]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
// neither an installer nor the hub's own start: this folder can only run the test
for (const f of ['hub.mjs', 'usb-child.mjs', 'launcher', 'deploy']) rmSync(join(target, f), { recursive: true, force: true });
await build({
  absWorkingDir: HUB, entryPoints: [join(HERE, 'src/main.ts')], outfile: join(target, 'load.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'warning',
  external: ['better-sqlite3', '@node-rs/argon2', '@resvg/resvg-js'],
  banner: { js: "import { createRequire as __posCreateRequire } from 'node:module'; const require = __posCreateRequire(import.meta.url);" },
  define: { __POS_HUB_BUNDLED__: 'true', __POS_HUB_VERSION__: '"0.0.0"' },
});
const start = os === 'win32' ? 'start.cmd' : 'start.sh';
copyFileSync(join(HERE, start), join(target, start));
if (os === 'linux') execFileSync('chmod', ['755', join(target, start)]);
const zip = join(out, `${name}.zip`);
rmSync(zip, { force: true });
execFileSync('python3', ['-c', ZIP(), out, name, `${zip}.part`], { stdio: 'inherit' });
renameSync(`${zip}.part`, zip);
process.stdout.write(`${zip}\n`);

/** python3 has a ZIP writer that keeps the right to execute; `zip` is not on every machine */
function ZIP() {
  return `
import os, sys, zipfile
out, name, to = sys.argv[1:]
with zipfile.ZipFile(to, 'w', zipfile.ZIP_DEFLATED) as z:
    for d, _, fs in os.walk(os.path.join(out, name)):
        for f in sorted(fs):
            p = os.path.join(d, f)
            z.write(p, os.path.relpath(p, out))
`;
}
