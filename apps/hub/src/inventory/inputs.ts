import { buildCostInputs, type CostInputs } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { HubDeps } from '../server.js';
import { currentConfigEntry, onBranchConfigApplied } from '../sync/branch-config-holder.js';

// 08 v1.4 Part C C8 (Part D Dp-22: the ONE CostInputs memo of module 08, shared with 08d; §7 Memory, Logging). One
// `buildCostInputs` per applied snapshot, keyed by the config OBJECT (`WeakMap<BranchConfig, CostInputs>`, one entry;
// no 01a change). The onBranchConfigApplied hook runs before COMMIT and only registers
// `tx.onCommit(() => { try { warm(next) } catch { log } })`: `next` is the object the poller swaps in
// (config-poller.ts `applyConfigPart`); it never reads currentConfigEntry(), because the poller's own swap is
// registered after the hooks and runs after this callback (run 3 T-1). Warming only after COMMIT and inside a try means
// a buildCostInputs bug never rolls back an apply nor turns a committed one into an error (writer.ts runs onCommit
// callbacks without a try; run 2 n-3). Also warmed at boot (after step 5's swap). A miss builds lazily. Not configured
// (no `inventory` key) → buildCostInputs(undefined) → no items (the closes then cost every line `no_recipe`).
// Log: `sale_cost.inputs_built { snapshot_hash, items, dropped }` once per apply (no values, no names).

type InputsLog = Pick<FastifyBaseLogger, 'info' | 'error'>;

// Process-wide (one hub per process): the memo, the "no config" inputs and the lazy-miss logger are module state;
// keyed by the config object, so a second hub in a test process only ever hits its own config's entry.
let memo = new WeakMap<BranchConfig, CostInputs>();
let none: CostInputs | null = null;
let lazyLog: InputsLog | null = null;

function build(config: BranchConfig): CostInputs {
  const inputs = buildCostInputs(config.inventory);
  memo = new WeakMap([[config, inputs]]); // one entry: the previous config's inputs go with it
  return inputs;
}

function logBuilt(log: InputsLog | null, snapshot_hash: string | null, inputs: CostInputs): void {
  log?.info({ snapshot_hash, items: inputs.items.size, dropped: inputs.dropped }, 'sale_cost.inputs_built');
}

function logFailed(log: InputsLog, error: unknown): void {
  try {
    log.error({ error: error instanceof Error ? error.name : typeof error }, 'sale_cost.inputs_failed');
  } catch {
    // a broken logger never fails an apply
  }
}

/**
 * C8: the inputs of `config` (a close passes `currentConfigEntry()?.config ?? null`). Hit → the cached inputs (0 work);
 * miss → built now and cached. `null` (no config applied) → inputs with no items. May throw only if buildCostInputs
 * does: the closes' C2a try catches it.
 */
export function costInputsFor(config: BranchConfig | null): CostInputs {
  if (config === null) return (none ??= buildCostInputs(undefined));
  const hit = memo.get(config);
  if (hit !== undefined) return hit;
  const inputs = build(config);
  const entry = currentConfigEntry();
  logBuilt(lazyLog, entry?.config === config ? entry.snapshotHash : null, inputs);
  return inputs;
}

/** Boot (after step 5 swapped the stored config in): one build of the current config, logged. Never throws. */
export function warmCostInputsAtBoot(log: InputsLog): void {
  const entry = currentConfigEntry();
  if (entry === null) return;
  try {
    logBuilt(log, entry.snapshotHash, build(entry.config));
  } catch (error) {
    logFailed(log, error);
  }
}

/**
 * At the server build (boot step 5; also the test hub): the hook for this hub's connection only (the hook list is
 * process-wide; a close unsubscribes). The `inputs_built` line is written by an after-commit hook, which runs after
 * every onCommit callback (the poller's swap included) and reads the snapshot hash from the BranchConfigApplied event
 * the apply appended; 0 statements.
 */
export function registerCostInputs(app: FastifyInstance, deps: Pick<HubDeps, 'db' | 'writer'>): void {
  lazyLog = app.log;
  let warmed: { config: BranchConfig; inputs: CostInputs } | null = null;
  const off = onBranchConfigApplied((_prev, next, tx) => {
    if (tx.db !== deps.db) return;
    tx.onCommit(() => {
      try {
        warmed = { config: next, inputs: build(next) };
      } catch (error) {
        warmed = null;
        logFailed(app.log, error);
      }
    });
  });
  deps.writer.addAfterCommit((appended) => {
    const done = warmed;
    warmed = null; // always cleared: a warm-up never carries over to a later commit
    if (done === null) return;
    try {
      // logged only for a commit that applied a snapshot (the hash is that event's)
      const applied = appended.find((e) => e.event_type === 'BranchConfigApplied');
      if (applied === undefined) return;
      logBuilt(app.log, (applied.payload as { snapshot_hash: string }).snapshot_hash, done.inputs);
    } catch {
      // logging only: never fails a committed apply
    }
  });
  app.addHook('onClose', async () => {
    off();
    if (lazyLog === app.log) lazyLog = null;
  });
}
