import type { SchedulingStrategyId } from './optimizer';

/** Shapes of the synthetic graphs used for benchmarking. */
export type GraphShapeId = 'random' | 'layered' | 'chain' | 'fanout' | 'tree' | 'cyclic';

/** Summary of repeated timed runs, in milliseconds. */
export interface TimingStatsInfo {
  runs: number;
  minMs: number;
  /** The headline figure: not moved by an occasional slow run. */
  medianMs: number;
  meanMs: number;
  maxMs: number;
  /** Sample standard deviation. */
  stddevMs: number;
}

/** One measured algorithm on one graph. */
export interface AlgorithmTiming extends TimingStatsInfo {
  algorithm: string;
  /** Complexity claimed in the documentation. */
  expected: string;
  nodeCount: number;
  edgeCount: number;
  /** medianMs divided by (nodes + edges), in nanoseconds: roughly flat for a linear algorithm. */
  nsPerElement: number;
  /**
   * Heap still in use by the algorithm's result after the call, in kilobytes:
   * the size of its output. It is NOT the peak memory used during the call.
   * `null` when the runtime did not allow the measurement.
   */
  retainedHeapKb: number | null;
}

export interface BenchmarkRow extends AlgorithmTiming {
  shape: GraphShapeId;
}

/** Quality of one scheduling strategy on one generated graph (not a timing). */
export interface SchedulingBenchmarkRow {
  shape: GraphShapeId;
  nodeCount: number;
  edgeCount: number;
  strategy: SchedulingStrategyId;
  /** Workers available to the strategy (1 for `sequential`). */
  workers: number;
  makespan: number;
  speedup: number;
  utilization: number;
  totalIdleTime: number;
  lowerBound: number;
  gapToLowerBound: number;
}

export interface SkippedCombination {
  algorithm: string;
  shape: GraphShapeId;
  reason: string;
}

/** Where the numbers were measured. Timings from different machines are not comparable. */
export interface BenchmarkEnvironment {
  node: string;
  platform: string;
  osRelease: string;
  arch: string;
  cpuModel: string;
  logicalCores: number;
  totalMemoryGb: number;
}

/** The file written by `pnpm benchmark`. */
export interface BenchmarkReport {
  schemaVersion: 1;
  generatedAt: string;
  environment: BenchmarkEnvironment;
  settings: {
    shapes: GraphShapeId[];
    sizes: number[];
    warmupRuns: number;
    measuredRuns: number;
    seed: number;
    /** Workers used by the scheduling and incremental measurements. */
    workers: number;
    /** Whether retained-heap measurement was available. */
    memoryMeasured: boolean;
  };
  totalSeconds: number;
  rows: BenchmarkRow[];
  scheduling: SchedulingBenchmarkRow[];
  skipped: SkippedCombination[];
}

/** Result of `POST /api/graphs/:id/benchmark`: live timings for one stored graph. */
export interface GraphBenchmark {
  nodeCount: number;
  edgeCount: number;
  cyclic: boolean;
  warmupRuns: number;
  measuredRuns: number;
  environment: BenchmarkEnvironment;
  rows: AlgorithmTiming[];
  /** Algorithms not run because the graph is cyclic. */
  skipped: string[];
}
