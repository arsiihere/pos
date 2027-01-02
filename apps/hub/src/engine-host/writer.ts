import type { EventDraft, PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import type { Clock } from '../lib/clock.js';
import type { IdGen } from '../lib/ids.js';
import type { ProjectionRegistry } from '../projections/registry.js';
import { AUTH_EVENTS, type AuthGeneration } from './auth-generation.js';
import { appendEvents } from './append-events.js';
import type { StateHolder } from './state-holder.js';

export interface WriterTx {
  db: Database.Database;
  state: Readonly<unknown>;
  clock: Clock;
  ids: IdGen;
  branchId: string;
  append(drafts: EventDraft[]): PosEvent[];
  onCommit(fn: () => void): void;
  /**
   * 21 §4 (the preview of a change): runs `fn` with this same transaction, gives back what it answers and takes back
   * everything it wrote: rows, appended events, onCommit callbacks. A throw takes back the same and goes on to the caller.
   */
  dryRun<T>(fn: () => T): T;
}

/** what ends a dry run's savepoint; never leaves the writer */
const TAKE_BACK = Symbol('dry run');

/**
 * ⚠️ 03b v1.0.16 §3.5 (run 3 R3-B-3, D8): what a before-commit hook gets: the events the transaction appended so far
 * (after their projections) and `tx()`, the transaction with `state` folded through them (folded on first call).
 * ⚠️ 03a v1.2.30 HD-4: `before`, the state as the transaction found it, costs no fold.
 */
export interface PreCommit {
  appended: readonly PosEvent[];
  before: Readonly<unknown>;
  tx(): WriterTx;
}

export interface Writer {
  run<T>(fn: (tx: WriterTx) => T): { result: T; appended: PosEvent[] };
  lastSeq(): number;
  addAfterCommit(fn: (appended: PosEvent[]) => void): void;
  /**
   * ⚠️ 03b v1.0.16 §3.5 (R3-B-3): runs once per transaction that appended something, inside it, after `fn` and before
   * COMMIT. It may append (those events commit, fold and publish with the rest, and are not passed to the hooks again);
   * a throw rolls the whole transaction back. Live writes only: boot replay does not use the writer.
   */
  addBeforeCommit(fn: (pre: PreCommit) => void): void;
}

export function createWriter<S>(o: {
  db: Database.Database;
  clock: Clock;
  ids: IdGen;
  tenantId: string;
  branchId: string;
  projections: ProjectionRegistry;
  state: StateHolder<S>;
  authGeneration: AuthGeneration;
  publish: (events: PosEvent[]) => void;
  testHooks?: { beforeCommit?: () => void; beforePublish?: () => void };
}): Writer {
  let lastSeq = (
    o.db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM events WHERE branch_id = ?').get(o.branchId) as {
      seq: number;
    }
  ).seq;
  const afterCommit: Array<(appended: PosEvent[]) => void> = [];
  const beforeCommit: Array<(pre: PreCommit) => void> = [];
  const authEvents = new Set<string>(AUTH_EVENTS);
  return {
    lastSeq: () => lastSeq,
    addAfterCommit(fn) {
      afterCommit.push(fn);
    },
    addBeforeCommit(fn) {
      beforeCommit.push(fn);
    },
    run(fn) {
      const onCommit: Array<() => void> = [];
      const appended: PosEvent[] = [];
      // what the after-commit hooks and the publish get: `appended`, or the same events as the array of the staged fold
      let events: PosEvent[] = appended;
      let next = o.state.get() as S;
      const result = o.db
        .transaction(() => {
          const tx: WriterTx = {
            db: o.db,
            state: o.state.get(),
            clock: o.clock,
            ids: o.ids,
            branchId: o.branchId,
            append(drafts) {
              const events = appendEvents(o.db, drafts, {
                clock: o.clock,
                ids: o.ids,
                tenantId: o.tenantId,
                branchId: o.branchId,
              });
              o.projections.applyAll(o.db, events, o.branchId);
              appended.push(...events);
              return events;
            },
            onCommit(cb) {
              onCommit.push(cb);
            },
            dryRun<R>(part: () => R): R {
              const had = { events: appended.length, callbacks: onCommit.length };
              let answer: { value: R } | undefined;
              try {
                o.db.transaction(() => {
                  answer = { value: part() };
                  throw TAKE_BACK; // the savepoint rolls back
                })();
              } catch (error) {
                if (error !== TAKE_BACK) throw error;
              } finally {
                appended.length = had.events;
                onCommit.length = had.callbacks;
              }
              return answer!.value;
            },
          };
          const value = fn(tx);
          const staged: Array<{ events: PosEvent[]; state: S }> = []; // at most one
          if (beforeCommit.length > 0 && appended.length > 0) {
            const own = [...appended];
            let stagedTx: WriterTx | undefined;
            const pre: PreCommit = {
              appended: own,
              before: tx.state,
              tx() {
                if (stagedTx !== undefined) return stagedTx;
                const state = o.state.fold(o.state.get() as S, own);
                staged.push({ events: own, state });
                return (stagedTx = { ...tx, state: state as Readonly<unknown> });
              },
            };
            for (const hook of beforeCommit) hook(pre);
          }
          // ⚠️ 03a v1.2.30 HD-3: the hooks appended nothing → the state folded for them is the commit's; not folded again.
          // Their array goes on to the after-commit hooks, since the fold's note is kept under it (reducer.ts).
          const [folded] = staged;
          if (folded !== undefined && folded.events.length === appended.length) ({ events, state: next } = folded);
          else if (appended.length > 0) next = o.state.fold(next, appended);
          o.testHooks?.beforeCommit?.();
          return value;
        })
        .immediate();
      o.state.swap(next);
      const last = events[events.length - 1];
      if (last !== undefined) lastSeq = last.seq;
      if (events.some((event) => authEvents.has(event.event_type))) o.authGeneration.bump();
      for (const cb of onCommit) cb();
      for (const hook of afterCommit) hook(events);
      o.testHooks?.beforePublish?.();
      if (events.length > 0) o.publish(events);
      return { result, appended: events };
    },
  };
}
