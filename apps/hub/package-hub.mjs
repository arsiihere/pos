/* global process, URL, fetch, Buffer */
// 10 §6.2 (B-6), §3.3 A7, A7a, §3.4 A10: one hub package folder `<out>/pos-hub-<version>-<os>-x64/`.
// Usage: node package-hub.mjs <win32 | linux> (--build <n> | --test [--build <n>]) [--out <dir>]   (default out: dist/)
//   --build <n>  a release build: n = deploy/BUILD, clean tree, n above the last build packaged into <out>; the target
//                OS's Node binary from nodejs.org, checked against SHASUMS256.txt (same version as the running Node).
//   --test       build n (default 1), dirty tree allowed, the running Node binary copied (no download), manifest.test.
// linux also carries deploy/linux/ (install.sh + units + pos-hub, BR-14).
// Fails when any part is missing: a native for the OS, the migrations, the ui-kit, any client build client-dist.ts serves.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildHub } from './build.mjs';

const HUB_DIR = fileURLToPath(new URL('./', import.meta.url));
const REPO = join(HUB_DIR, '../..');
const require = createRequire(join(HUB_DIR, 'package.json'));

// A6d: the oldest launcher that can install and run this package (the first Part P launcher). Raised by the build
// that needs a newer launcher.
const LAUNCHER_MIN = '0.1.0';
// A9 / A9d: the client version this build requires (the value every config carries today).
const MIN_CLIENT_VERSION = '1.0.0';

const NATIVE = {
  linux: { node: 'bin/node', sqlite: 'linux-x64.node', argon2: '@node-rs/argon2-linux-x64-gnu', resvg: '@resvg/resvg-js-linux-x64-gnu', nodeDist: 'linux-x64' },
  win32: { node: 'pos-hub.exe', sqlite: 'win32-x64.node', argon2: '@node-rs/argon2-win32-x64-msvc', resvg: '@resvg/resvg-js-win32-x64-msvc', nodeDist: 'win-x64' },
};

function fail(message) {
  process.stderr.write(`package-hub: ${message}\n`);
  process.exit(1);
}

function git(...args) {
  return execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function files(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

function copyFile(from, to) {
  if (!existsSync(from)) fail(`missing ${from}`);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** A3c / A7: every client build lib/client-dist.ts serves (its appPath('client/dist/<app>/') calls). */
function clientApps() {
  const source = readFileSync(join(HUB_DIR, 'src/lib/client-dist.ts'), 'utf8');
  const apps = [...source.matchAll(/appPath\('client\/dist\/([a-z0-9-]+)\/'\)/g)].map((m) => m[1]);
  if (apps.length === 0) fail('no client build found in src/lib/client-dist.ts');
  return apps;
}

async function nodeFromNodejsOrg(os, to) {
  const version = process.version;
  const base = `https://nodejs.org/dist/${version}/`;
  const name = os === 'win32' ? `${NATIVE.win32.nodeDist}/node.exe` : `node-${version}-${NATIVE.linux.nodeDist}.tar.xz`;
  const fetchOk = async (url) => {
    const res = await fetch(url);
    if (!res.ok) fail(`${url}: HTTP ${res.status}`);
    return res;
  };
  const sums = await (await fetchOk(`${base}SHASUMS256.txt`)).text();
  const expected = sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === name)?.[0];
  if (expected === undefined) fail(`${name} is not in SHASUMS256.txt of ${version}`);
  const body = Buffer.from(await (await fetchOk(base + name)).arrayBuffer());
  if (createHash('sha256').update(body).digest('hex') !== expected) fail(`${name}: sha256 does not match SHASUMS256.txt`);
  mkdirSync(dirname(to), { recursive: true });
  if (os === 'win32') {
    writeFileSync(to, body);
    return version;
  }
  const temp = mkdtempSync(join(tmpdir(), 'pos-node-'));
  try {
    writeFileSync(join(temp, 'node.tar.xz'), body);
    const member = `node-${version}-${NATIVE.linux.nodeDist}/bin/node`;
    execFileSync('tar', ['-xJf', join(temp, 'node.tar.xz'), '-C', temp, member]);
    copyFileSync(join(temp, member), to);
    chmodSync(to, 0o755);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return version;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { build: { type: 'string' }, test: { type: 'boolean', default: false }, out: { type: 'string' } },
  });
  const [os, ...rest] = positionals;
  if (!(os in NATIVE) || rest.length > 0 || (!values.test && values.build === undefined))
    fail('usage: package-hub.mjs <win32 | linux> (--build <n> | --test [--build <n>]) [--out <dir>]');
  const build = Number(values.build ?? '1');
  if (!Number.isSafeInteger(build) || build < 1) fail('--build must be a positive integer');
  const version = `0.${build}.0`; // A10
  const out = values.out ?? join(HUB_DIR, 'dist');

  if (!values.test) {
    const pinned = Number(readFileSync(join(HUB_DIR, 'deploy/BUILD'), 'utf8').trim());
    if (build !== pinned) fail(`--build ${build} is not apps/hub/deploy/BUILD (${pinned})`);
    if (git('status', '--porcelain').length > 0) fail('the tree is not clean');
    const packaged = existsSync(out)
      ? readdirSync(out)
          .map((name) => /^pos-hub-0\.(\d+)\.0-(?:win32|linux)-x64$/.exec(name)?.[1])
          .filter((n) => n !== undefined)
          .map(Number)
      : [];
    if (packaged.some((n) => n >= build)) fail(`build ${build} is not above the last packaged build (${Math.max(...packaged)})`);
  }

  const native = NATIVE[os];
  const target = join(out, `pos-hub-${version}-${os}-x64`);
  const partial = `${target}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });

  // the bundle (A10: version through `define`)
  const bundle = mkdtempSync(join(tmpdir(), 'pos-bundle-'));
  try {
    await buildHub({ outdir: bundle, version });
    copyFile(join(bundle, 'hub.mjs'), join(partial, 'hub.mjs'));
    if (os === 'linux') copyFile(join(bundle, 'usb-child.mjs'), join(partial, 'usb-child.mjs')); // A7: Linux only
    // A6a / A6d: every installer installs the package's own launcher (with the package's Node, §3.3)
    copyFile(join(bundle, 'launcher.mjs'), join(partial, 'launcher/launcher.mjs'));
  } finally {
    rmSync(bundle, { recursive: true, force: true });
  }

  // Node binary
  let node;
  if (values.test) {
    copyFile(process.execPath, join(partial, native.node));
    chmodSync(join(partial, native.node), 0o755);
    node = process.version;
  } else {
    node = await nodeFromNodejsOrg(os, join(partial, native.node));
  }

  // A7 natives: better-sqlite3 with only this OS's prebuild; @node-rs/argon2 + its platform package
  const sqlite = dirname(require.resolve('better-sqlite3/package.json'));
  const sqliteTo = join(partial, 'node_modules/better-sqlite3');
  for (const f of ['package.json', 'LICENSE']) copyFile(join(sqlite, f), join(sqliteTo, f));
  cpSync(join(sqlite, 'lib'), join(sqliteTo, 'lib'), { recursive: true });
  copyFile(join(sqlite, 'prebuilds', native.sqlite), join(sqliteTo, 'prebuilds', native.sqlite));
  const argon2 = dirname(require.resolve('@node-rs/argon2/package.json'));
  for (const f of ['package.json', 'index.js', 'LICENSE']) copyFile(join(argon2, f), join(partial, 'node_modules/@node-rs/argon2', f));
  let argon2Platform;
  try {
    argon2Platform = dirname(createRequire(join(argon2, 'package.json')).resolve(`${native.argon2}/package.json`));
  } catch {
    fail(`${native.argon2} is not installed (pnpm-workspace.yaml supportedArchitectures, HA16-6)`);
  }
  cpSync(argon2Platform, join(partial, 'node_modules', native.argon2), { recursive: true, dereference: true });
  // ⚠️ 03c v1.0.42 IM-4: @resvg/resvg-js + this OS's prebuilt package, and the slip fonts (assets/fonts, appPath)
  const resvg = dirname(require.resolve('@resvg/resvg-js/package.json'));
  for (const f of ['package.json', 'index.js', 'js-binding.js', 'LICENSE']) copyFile(join(resvg, f), join(partial, 'node_modules/@resvg/resvg-js', f));
  let resvgPlatform;
  try {
    resvgPlatform = dirname(createRequire(join(resvg, 'package.json')).resolve(`${native.resvg}/package.json`));
  } catch {
    fail(`${native.resvg} is not installed (pnpm-workspace.yaml supportedArchitectures)`);
  }
  cpSync(resvgPlatform, join(partial, 'node_modules', native.resvg), { recursive: true, dereference: true });
  const fonts = readdirSync(join(HUB_DIR, 'assets/fonts')).filter((f) => f.endsWith('.ttf') || f === 'NOTICE.md');
  if (!fonts.some((f) => f.startsWith('nastaliq-'))) fail('assets/fonts is missing the Nastaliq font');
  for (const f of fonts) copyFile(join(HUB_DIR, 'assets/fonts', f), join(partial, 'assets/fonts', f));

  // BR-14 (I-4): the Linux installer travels in the package: deploy/linux/ (install.sh, the units, the pos-hub wrapper)
  if (os === 'linux') {
    for (const f of ['install.sh', 'pos-hub.service', 'media-posbackup.mount', 'media-posbackup.automount', 'pos-hub'])
      copyFile(join(HUB_DIR, 'deploy/linux', f), join(partial, 'deploy/linux', f));
    for (const f of ['install.sh', 'pos-hub']) chmodSync(join(partial, 'deploy/linux', f), 0o755);
  }

  // migrations, ui-kit (only what ui-assets.ts serves), client builds
  const migrations = readdirSync(join(HUB_DIR, 'src/db/migrations')).filter((f) => f.endsWith('.sql'));
  if (migrations.length === 0) fail('no migrations');
  for (const f of migrations) copyFile(join(HUB_DIR, 'src/db/migrations', f), join(partial, 'db/migrations', f));
  const kit = join(REPO, 'packages/ui-kit');
  const kitFiles = files(kit).filter((f) => f.endsWith('.css') || f.endsWith('.woff2'));
  for (const f of ['tokens.css', 'components/bundle.css']) if (!kitFiles.includes(f)) fail(`ui-kit is missing ${f}`);
  for (const f of kitFiles) copyFile(join(kit, f), join(partial, 'ui-kit', f));
  for (const app of clientApps()) {
    const dist = join(REPO, 'apps/client/dist', app);
    if (!existsSync(join(dist, 'index.html'))) fail(`client build ${app} is missing (pnpm --filter @pos/client build)`);
    cpSync(dist, join(partial, 'client/dist', app), { recursive: true });
  }

  // A7a manifest
  const listed = {};
  for (const f of files(partial)) listed[f] = { size: statSync(join(partial, f)).size, sha256: sha256(join(partial, f)) };
  const manifest = {
    version,
    build,
    commit: git('rev-parse', 'HEAD'),
    os,
    node,
    built_at: new Date().toISOString(),
    launcher_min: LAUNCHER_MIN,
    migrations_count: migrations.length,
    min_client_version: MIN_CLIENT_VERSION,
    test: values.test,
    files: listed,
  };
  writeFileSync(join(partial, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  rmSync(target, { recursive: true, force: true });
  renameSync(partial, target);
  process.stdout.write(`${target}\n`);
}

await main();
