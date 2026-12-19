/** Summary of a set of timing samples, all in milliseconds. */
export interface TimingStats {
  runs: number;
  minMs: number;
  /** The headline figure: the median is not moved by an occasional slow run. */
  medianMs: number;
  meanMs: number;
  maxMs: number;
  /** Sample standard deviation (n - 1 in the denominator); 0 for a single run. */
  stddevMs: number;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of an empty list is undefined');
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('mean of an empty list is undefined');
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function sampleStandardDeviation(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('deviation of an empty list is undefined');
  if (values.length === 1) return 0;
  const average = mean(values);
  const squares = values.reduce((sum, value) => sum + (value - average) ** 2, 0);
  return Math.sqrt(squares / (values.length - 1));
}

export function summarise(samples: readonly number[]): TimingStats {
  return {
    runs: samples.length,
    minMs: Math.min(...samples),
    medianMs: median(samples),
    meanMs: mean(samples),
    maxMs: Math.max(...samples),
    stddevMs: sampleStandardDeviation(samples),
  };
}

export interface MeasureOptions {
  /** Untimed runs first, so the JavaScript engine has compiled the code being measured. */
  warmupRuns: number;
  /** Timed runs. */
  measuredRuns: number;
  /** Clock in milliseconds. Defaults to `performance.now`; tests pass a fake one. */
  now?: () => number;
}

export interface Measurement<T> {
  samples: number[];
  stats: TimingStats;
  /** The value returned by the last timed run, so callers can check it is correct. */
  lastResult: T;
}

/**
 * Times `task` by running it repeatedly.
 *
 * What is and is not controlled:
 *  - warm-up runs reduce the effect of just-in-time compilation;
 *  - the result of every run is kept until the next one, so the engine cannot
 *    discard the work as unused;
 *  - garbage collection and other processes are NOT controlled. They show up
 *    as occasional slow runs, which is why the median is reported rather than
 *    the mean, with min, max and deviation alongside.
 */
export function measure<T>(task: () => T, options: MeasureOptions): Measurement<T> {
  const { warmupRuns, measuredRuns } = options;
  if (!Number.isInteger(warmupRuns) || warmupRuns < 0) {
    throw new RangeError('warmupRuns must be a non-negative integer');
  }
  if (!Number.isInteger(measuredRuns) || measuredRuns < 1) {
    throw new RangeError('measuredRuns must be an integer of at least 1');
  }
  const now = options.now ?? (() => performance.now());

  let result!: T;
  for (let i = 0; i < warmupRuns; i++) {
    result = task();
  }
  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i++) {
    const start = now();
    result = task();
    samples.push(now() - start);
  }
  return { samples, stats: summarise(samples), lastResult: result };
}

/** Holds the result during the second collection so that it is counted. */
const holder: { result: unknown } = { result: undefined };

/**
 * Heap still in use by `task`'s result after it returns, in kilobytes.
 *
 * Method: collect garbage, read the heap size, run the task and keep its
 * result, collect again, read the heap size again. Everything the task
 * allocated temporarily has been collected by then, so the difference is the
 * memory held by the result.
 *
 * This is the size of the algorithm's OUTPUT, not the peak memory during the
 * call, which JavaScript gives no reliable way to read. Small values are
 * imprecise: the heap is measured in whole allocation units.
 *
 * Returns `null` when no `gc` function is supplied.
 */
export function measureRetainedHeap<T>(task: () => T, gc: (() => void) | undefined): number | null {
  if (gc === undefined) return null;
  holder.result = undefined;
  gc();
  const before = process.memoryUsage().heapUsed;
  holder.result = task();
  gc();
  const after = process.memoryUsage().heapUsed;
  holder.result = undefined;
  return Math.max(0, after - before) / 1024;
}
