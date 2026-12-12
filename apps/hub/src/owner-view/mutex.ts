// 07 v0.9.3 §6.2, §7.2 (N-3, N-8): the one FIFO mutex the worker's push step and the reset route share. A queue, not a
// shared promise: each caller runs its own work in arrival order. A caller that waits past its bound leaves the queue
// and never runs (the reset route answers 503 and changes nothing).

export type MutexResult<T> = { timed_out: true } | { timed_out: false; value: T };

export interface FifoMutex {
  /** Waits at most `waitMs` for the mutex, then runs `work` holding it. A throw from `work` releases it and rethrows. */
  run<T>(waitMs: number, work: () => Promise<T>): Promise<MutexResult<T>>;
}

interface Waiter {
  grant: () => void;
  gone: boolean;
}

export function createFifoMutex(): FifoMutex {
  const queue: Waiter[] = [];
  let held = false;

  function next(): void {
    while (queue.length > 0) {
      const w = queue.shift()!;
      if (w.gone) continue;
      held = true;
      w.grant();
      return;
    }
    held = false;
  }

  function acquire(waitMs: number): Promise<boolean> {
    if (!held) {
      held = true;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const w: Waiter = { gone: false, grant: () => {} };
      const timer = setTimeout(() => {
        w.gone = true;
        resolve(false);
      }, waitMs);
      w.grant = () => {
        clearTimeout(timer);
        resolve(true);
      };
      queue.push(w);
    });
  }

  return {
    async run(waitMs, work) {
      if (!(await acquire(waitMs))) return { timed_out: true };
      try {
        return { timed_out: false, value: await work() };
      } finally {
        next();
      }
    },
  };
}
