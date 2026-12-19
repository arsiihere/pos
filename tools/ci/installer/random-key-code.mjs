/* global process */
// 10 v0.23 BR-42 (R2-3): prints the key-card code (A23) of a random 32-byte key: a well-formed key that is not the
// hub's, for the "restore refused, wrong key" check. Reuses the hub's own key-code module (pure, no imports).
//   node --experimental-strip-types random-key-code.mjs
import { randomBytes } from 'node:crypto';
import { formatKeyCode } from '../../../apps/hub/src/backup/key-code.ts';

process.stdout.write(`${formatKeyCode(randomBytes(32))}\n`);
