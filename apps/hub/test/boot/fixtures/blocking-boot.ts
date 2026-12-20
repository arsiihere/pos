// 10 T5: the real hub entry (src/main.ts) with three blocking boot steps registered in front of its own. Each prints
// `step <n>` and then blocks the event loop for 2 s, as a long synchronous step would.
import { registerBootStep } from '../../../src/lib/boot';

const block = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

for (const step of ['2', '3', '5'] as const) {
  registerBootStep(step, () => {
    process.stdout.write(`step ${step}\n`);
    block(2_000);
  });
}

await import('../../../src/main');
