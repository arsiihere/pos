/// <reference types="node" />
// 10 §3.1a A3e: the dev entry for `pnpm issue-admin-bootstrap` (tsx from the checkout); src/cli.ts is the only dispatcher.
process.argv.splice(2, 0, 'issue-admin-bootstrap');
await import('../cli.js');

export {};
