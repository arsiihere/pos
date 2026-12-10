// 08 v1.4 Part C (C§7 statement budgets); C§11 task 6 (08c plan P0.4): statement meters for the 08c hub tests. They
// reuse helpers/statement-counter's `statementCounter` and close-split.int.test's `countHandle` approach: the command's
// handler is wrapped, and `tx.append` inside it is metered apart, so a test pins the handler's own statements
// (`handler`) and the append with every fold it runs (`folds`) separately. No timing.
import type Database from 'better-sqlite3';
import type { CommandCtx, CommandDef } from '../../../src/commands/registry';
import { commandRegistry } from '../../../src/commands/route';
import { statementCounter } from '../../helpers/statement-counter';
import type { TestHub } from '../../helpers/test-hub';

export interface CommandMeter {
  /** the last call's handler statements, without the append and its folds; undefined before a call */
  readonly handler: number | undefined;
  /** the last call's append statements: the event rows and every projection fold the append runs */
  readonly folds: number | undefined;
  /** calls metered so far */
  readonly calls: number;
}

/**
 * Meters every later call of the command at `path` (e.g. 'close-split'). Wraps the registered def in place, as
 * close-split.int.test's countHandle does; a fresh hub per test drops the wrap. Throws when `path` is not registered.
 */
export function meterCommand(hub: TestHub, path: string): CommandMeter {
  const def = commandRegistry(hub.app).byPath(path) as CommandDef | undefined;
  if (def === undefined) throw new Error(`meterCommand: no command at ${path}`);
  const counter = statementCounter(hub.deps.db);
  const state = { handler: undefined as number | undefined, folds: undefined as number | undefined, calls: 0 };
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    let appendCost = 0;
    const tx = ctx.tx;
    const realAppend = tx.append.bind(tx);
    const counted = (drafts: Parameters<typeof tx.append>[0]) => {
      const before = counter.count;
      try {
        return realAppend(drafts);
      } finally {
        appendCost += counter.count - before;
      }
    };
    const wrapped = new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) });
    try {
      return original.call(def, { ...ctx, tx: wrapped } as CommandCtx, payload, cmd);
    } finally {
      state.handler = counter.count - appendCost;
      state.folds = appendCost;
      state.calls += 1;
    }
  };
  return {
    get handler() {
      return state.handler;
    },
    get folds() {
      return state.folds;
    },
    get calls() {
      return state.calls;
    },
  };
}

/** The statements `fn` runs on `db` (a query or an appender called directly), with its result. */
export function meterRead<T>(db: Database.Database, fn: () => T): { result: T; statements: number } {
  const counter = statementCounter(db);
  counter.reset();
  const result = fn();
  return { result, statements: counter.count };
}

/**
 * The statements one writer append runs, for a direct `writeOrderCosted`-style append: the event rows, every projection
 * fold, and whatever the writer runs around the append in the same transaction (its before-commit hooks, e.g. a test
 * hub's `testHooks.beforeCommit`, and checkpoint writes) — all on the same db handle, so all counted.
 */
export function meterAppend<T>(hub: TestHub, fn: () => T): { result: T; statements: number } {
  return meterRead(hub.deps.db, fn);
}
