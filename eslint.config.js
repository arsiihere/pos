import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

const forbiddenCalls = [
  {
    selector: 'CallExpression[callee.object.name="Date"][callee.property.name="now"]',
    message: 'Date.now is forbidden; take a Clock (F §6.7).',
  },
  {
    selector: 'CallExpression[callee.object.name="performance"][callee.property.name="now"]',
    message: 'performance.now is forbidden; take a Clock (F §6.7).',
  },
  {
    selector: 'CallExpression[callee.object.name="Math"][callee.property.name="random"]',
    message: 'Math.random is forbidden; take an IdGen (F §6.7).',
  },
  {
    selector: 'CallExpression[callee.property.name="randomUUID"]',
    message: 'crypto.randomUUID is forbidden; take a SecretGen (F §6.7).',
  },
  {
    selector: 'CallExpression[callee.name="randomUUID"]',
    message: 'randomUUID is forbidden; take a SecretGen (F §6.7).',
  },
  {
    selector: 'CallExpression[callee.name="ulid"]',
    message: 'ulid is forbidden; take an IdGen (F §6.7).',
  },
];

// 10 A2: OS-specific `process` members live behind the Host (apps/hub/src/host/, src/launcher/)
const hostOnlyMembers = [
  {
    selector: 'MemberExpression[object.name="process"][property.name=/^(platform|getuid|geteuid|getgid)$/]',
    message: '10 A2: OS-specific process members only in apps/hub/src/host/ or src/launcher/; use the Host.',
  },
];

// 10 A3g: a lost DB is never recreated: every database opens through apps/hub/src/db/connection.ts
const newDatabaseInSource = {
  selector: 'NewExpression[callee.name="Database"]',
  message: '10 A3g: open databases only through apps/hub/src/db/connection.ts.',
};
const newDatabaseInTests = {
  selector: 'NewExpression[callee.name="Database"]:not([arguments.0.value=":memory:"])',
  message: '10 A3g: open databases through apps/hub/src/db/connection.ts (tests may use :memory:).',
};

// 10 §3.1a A3c (lane B): a file outside a module's own folder is found through appPath, never `new URL('../…', import.meta.url)`.
const urlOutsideModule = {
  selector:
    "NewExpression[callee.name='URL'][arguments.0.value=/^\\.\\.\\//][arguments.1.object.type='MetaProperty'][arguments.1.property.name='url']",
  message: '10 §3.1a A3c: a file outside this module’s folder is found through appPath (src/lib/app-path.ts).',
};

// the hub files the F §6.7 clock / id bans exempt (they create the Clock, the IdGen, the SecretGen or the entry)
const hubClockExempt = [
  'apps/hub/src/lib/clock.ts',
  'apps/hub/src/lib/ids.ts',
  'apps/hub/src/lib/secrets.ts',
  'apps/hub/src/main.ts',
  'apps/hub/src/setup/issue-admin-bootstrap.ts',
  'apps/hub/src/cli.ts', // 10 §3.1a A3e: the dispatcher hands the commands their wall clock
];

const dbClientImports = {
  patterns: [
    {
      group: ['**/db/client', '**/db/client.js'],
      message: 'Import the database client only from apps/cloud/src/db/ (D54).',
    },
  ],
};

const systemContextImports = {
  patterns: [
    {
      group: ['**/cli/system-context', '**/cli/system-context.js'],
      message: 'Import SystemContext only from apps/cloud/src/cli/ (M56).',
    },
  ],
};

const credentialLookupImports = {
  patterns: [
    {
      group: ['**/db/credential-lookup', '**/db/credential-lookup.js'],
      message:
        'Import credential-lookup only from plugins/tenant-scope.ts and plugins/owner-credentials.ts (M55).',
    },
  ],
};

const qrcodeImports = {
  patterns: [
    {
      group: ['qrcode', 'qrcode/*', 'qrcode/**'],
      message:
        'Import qrcode only from apps/hub/src/setup/issue-admin-bootstrap.ts and apps/hub/src/lib/qr.ts (M72, M77).',
    },
  ],
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/.turbo/**', '**/coverage/**', 'tools/tap-test/**'] }, // OQ4 field tool, not product code
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...dbClientImports.patterns,
            ...qrcodeImports.patterns,
            ...credentialLookupImports.patterns,
            ...systemContextImports.patterns,
          ],
        },
      ],
      'no-restricted-syntax': ['error', ...forbiddenCalls],
    },
  },
  {
    // S35 k: browser-safe packages. Flat config replaces the rule's options, so the root patterns repeat.
    files: ['packages/engine/**/*.ts', 'packages/domain/src/**/*.ts'],
    ignores: ['packages/domain/src/hash.ts', '**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...dbClientImports.patterns,
            ...qrcodeImports.patterns,
            ...credentialLookupImports.patterns,
            ...systemContextImports.patterns,
            { group: ['node:*'], message: 'S35 k: packages/engine and the @pos/domain root must stay browser-safe' },
          ],
        },
      ],
    },
  },
  {
    // 10 §3.1a A3c: in the bundle every module's import.meta.url is hub.mjs, so a file outside a module's own folder
    // is found through appPath (src/lib/app-path.ts). Flat config replaces the rule's options, so the root list repeats.
    files: ['apps/hub/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...forbiddenCalls,
        urlOutsideModule,
      ],
    },
  },
  {
    files: [
      'apps/*/src/lib/clock.ts',
      'apps/*/src/lib/ids.ts',
      'apps/*/src/lib/secrets.ts',
      'apps/*/src/main.ts',
      'apps/cloud/src/cli/*.ts',
      'apps/hub/src/setup/issue-admin-bootstrap.ts',
      'apps/hub/src/cli.ts', // 10 §3.1a A3e: the dispatcher hands the commands their wall clock
      'apps/hub/test/smoke/smoke.ts',
      '**/*.test.ts',
    ],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  // 10 A2, A3g (T4): OS-specific `process` members only in apps/hub/src/host/ and src/launcher/; `new Database(` only
  // in apps/hub/src/db/connection.ts (tests may open `:memory:`). Flat config replaces the rule's options, so the
  // F §6.7 bans repeat where they applied before; the files the block above exempts from them keep that exemption.
  {
    files: ['apps/hub/src/**/*.ts'],
    ignores: ['apps/hub/src/**/*.test.ts', 'apps/hub/src/host/**', 'apps/hub/src/launcher/**', 'apps/hub/src/db/connection.ts', ...hubClockExempt],
    rules: { 'no-restricted-syntax': ['error', ...forbiddenCalls, ...hostOnlyMembers, newDatabaseInSource, urlOutsideModule] },
  },
  {
    files: ['apps/hub/src/host/**/*.ts', 'apps/hub/src/launcher/**/*.ts'],
    ignores: ['**/*.test.ts', 'apps/hub/src/launcher/main.ts'],
    rules: { 'no-restricted-syntax': ['error', ...forbiddenCalls, newDatabaseInSource, urlOutsideModule] },
  },
  // 10 A6a: the launcher's entry creates its clocks and hands them to every mode (as src/cli.ts does for the hub)
  {
    files: ['apps/hub/src/launcher/main.ts'],
    rules: { 'no-restricted-syntax': ['error', newDatabaseInSource, urlOutsideModule] },
  },
  {
    files: hubClockExempt,
    rules: { 'no-restricted-syntax': ['error', ...hostOnlyMembers, newDatabaseInSource, urlOutsideModule] },
  },
  {
    files: ['apps/hub/src/db/connection.ts'],
    rules: { 'no-restricted-syntax': ['error', ...forbiddenCalls, ...hostOnlyMembers, urlOutsideModule] },
  },
  {
    files: ['apps/hub/test/**/*.ts'],
    ignores: ['**/*.test.ts', 'apps/hub/test/smoke/smoke.ts'],
    rules: { 'no-restricted-syntax': ['error', ...forbiddenCalls, newDatabaseInTests] },
  },
  {
    files: ['apps/hub/**/*.test.ts', 'apps/hub/test/smoke/smoke.ts'],
    rules: { 'no-restricted-syntax': ['error', newDatabaseInTests] },
  },
  {
    files: ['apps/cloud/src/db/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...qrcodeImports.patterns, ...credentialLookupImports.patterns, ...systemContextImports.patterns] },
      ],
    },
  },
  {
    files: ['apps/hub/src/setup/issue-admin-bootstrap.ts', 'apps/hub/src/lib/qr.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [...dbClientImports.patterns, ...credentialLookupImports.patterns, ...systemContextImports.patterns],
        },
      ],
    },
  },
  {
    files: ['apps/cloud/src/plugins/tenant-scope.ts', 'apps/cloud/src/plugins/owner-credentials.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...dbClientImports.patterns, ...qrcodeImports.patterns, ...systemContextImports.patterns] },
      ],
    },
  },
  {
    files: ['apps/cloud/src/cli/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...dbClientImports.patterns, ...qrcodeImports.patterns, ...credentialLookupImports.patterns] },
      ],
    },
  },
  {
    files: ['**/*.test.ts', 'apps/cloud/test/helpers/**/*.ts', 'apps/hub/test/helpers/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...dbClientImports.patterns, ...qrcodeImports.patterns] }],
    },
  },
  {
    // S35 d, e, f, j, S47: apps/client is browser code. It may read the clock (F §6.7 block above does not apply);
    // flat config replaces the rules' options, so the root patterns repeat. Kept last (R11).
    files: ['apps/client/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: 'S35 e' },
        { selector: 'JSXAttribute[name.name="style"]', message: 'S35 d: style only from packages/ui-kit' },
        { selector: 'CallExpression[callee.property.name="randomUUID"]', message: 'S35 j: use src/app/ulid.ts' },
        { selector: 'CallExpression[callee.property.name="getTimezoneOffset"]', message: 'S47: use hub_time.utc_offset_ms' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@pos/domain/hash', message: 'S27' },
            { name: 'ulid', message: 'S35 j' },
          ],
          patterns: [
            ...dbClientImports.patterns,
            ...qrcodeImports.patterns,
            ...credentialLookupImports.patterns,
            ...systemContextImports.patterns,
            { group: ['node:*'], message: 'S35 f' },
            { group: ['**/apps/hub/**', '**/apps/cloud/**', '**/hub/src/**', '**/cloud/src/**'], message: 'S35 f' },
            { regex: '^(?!.*packages/ui-kit/).*\\.css$', message: 'S35 d' },
          ],
        },
      ],
    },
  },
  {
    // 02 client W0.7 (Q-32): the Playwright specs and their config run in Node, not the browser: they may import
    // node:* and the hub's test helpers (to boot a test hub). The root patterns stay.
    files: ['apps/client/e2e/**/*.ts', 'apps/client/playwright.config.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...dbClientImports.patterns,
            ...qrcodeImports.patterns,
            ...credentialLookupImports.patterns,
            ...systemContextImports.patterns,
          ],
        },
      ],
    },
  },
);
