import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { deserializeError, type SerializedError } from './errors';
import { executeAnalysis, type AnalysisTask } from './tasks';

/** Runs analysis tasks; the routes do not know whether that is inline or on a thread. */
export interface AnalysisRunner {
  run<T>(task: AnalysisTask): Promise<T>;
  close(): Promise<void>;
}

/** Runs on the calling thread. Used by unit tests and when no pool is configured. */
export const inlineRunner: AnalysisRunner = {
  async run<T>(task: AnalysisTask) {
    return executeAnalysis(task) as T;
  },
  async close() {},
};

type Reply =
  { id: number; ok: true; value: unknown } | { id: number; ok: false; error: SerializedError };

interface Job {
  id: number;
  task: AnalysisTask;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface Slot {
  worker: Worker;
  job: Job | null;
}

/** Default pool size: leave one core for the event loop and the database driver. */
export function defaultPoolSize(): number {
  return Math.max(1, Math.min(4, availableParallelism() - 1));
}

/**
 * A fixed pool of worker threads. Analyses are CPU-bound and synchronous: on
 * the main thread, scheduling a 25,000-node graph blocked every other request
 * (health checks included) for seconds. In the pool they run in parallel with
 * request handling, up to `size` at a time; further tasks wait in a queue.
 *
 * A worker that crashes (e.g. out of memory) fails only its own task and is
 * replaced.
 */
export class WorkerPool implements AnalysisRunner {
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private nextId = 0;
  private closed = false;

  constructor(readonly size = defaultPoolSize()) {
    for (let index = 0; index < size; index++) this.slots.push(this.spawn());
  }

  run<T>(task: AnalysisTask): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The analysis pool is closed'));
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        id: this.nextId++,
        task,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.dispatch();
    });
  }

  /** Tasks waiting for a free worker (for tests and diagnostics). */
  get waiting(): number {
    return this.queue.length;
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.queue.splice(0)) job.reject(new Error('The analysis pool is closed'));
    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
  }

  private spawn(): Slot {
    // The entry registers the TypeScript loader in the thread (see worker-entry.mjs).
    const worker = new Worker(new URL('./worker-entry.mjs', import.meta.url));
    const slot: Slot = { worker, job: null };
    worker.on('message', (reply: Reply) => {
      const job = slot.job;
      if (job === null || job.id !== reply.id) return;
      slot.job = null;
      if (reply.ok) job.resolve(reply.value);
      else job.reject(deserializeError(reply.error));
      this.dispatch();
    });
    // 'exit' always follows 'error', so the clean-up happens once, here.
    let crash: Error | null = null;
    worker.on('error', (error) => {
      crash = error;
    });
    worker.on('exit', (code) => {
      if (this.closed) return;
      const job = slot.job;
      slot.job = null;
      job?.reject(crash ?? new Error(`Analysis worker exited with code ${code}`));
      // Replace the dead worker and keep serving the queue.
      const index = this.slots.indexOf(slot);
      if (index !== -1) this.slots[index] = this.spawn();
      this.dispatch();
    });
    return slot;
  }

  private dispatch(): void {
    for (const slot of this.slots) {
      if (this.queue.length === 0) return;
      if (slot.job !== null) continue;
      const job = this.queue.shift()!;
      slot.job = job;
      slot.worker.postMessage({ id: job.id, task: job.task });
    }
  }
}
