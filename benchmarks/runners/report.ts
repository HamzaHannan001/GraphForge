import { arch, cpus, platform, release, totalmem } from 'node:os';
import type { GraphShape } from '../generators/shapes';
import type { BenchmarkOutcome, BenchmarkRow, SkippedCombination } from './runner';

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

export interface BenchmarkReport {
  /** Format version of this file. */
  schemaVersion: 1;
  /** ISO timestamp of when the run finished. */
  generatedAt: string;
  environment: BenchmarkEnvironment;
  settings: {
    shapes: readonly GraphShape[];
    sizes: readonly number[];
    warmupRuns: number;
    measuredRuns: number;
    seed: number;
    /** Workers used by the scheduling and incremental cases. */
    workers: number;
  };
  /** Wall-clock time of the whole run, in seconds. */
  totalSeconds: number;
  rows: BenchmarkRow[];
  skipped: SkippedCombination[];
}

/** Describes the machine. Deliberately excludes the host name and user name. */
export function collectEnvironment(): BenchmarkEnvironment {
  const processors = cpus();
  return {
    node: process.version,
    platform: platform(),
    osRelease: release(),
    arch: arch(),
    cpuModel: processors[0]?.model.trim() ?? 'unknown',
    logicalCores: processors.length,
    totalMemoryGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
  };
}

export function buildReport(
  settings: BenchmarkReport['settings'],
  outcome: BenchmarkOutcome,
  details: { environment: BenchmarkEnvironment; generatedAt: Date; totalSeconds: number },
): BenchmarkReport {
  return {
    schemaVersion: 1,
    generatedAt: details.generatedAt.toISOString(),
    environment: details.environment,
    settings,
    totalSeconds: Math.round(details.totalSeconds * 100) / 100,
    rows: outcome.rows,
    skipped: outcome.skipped,
  };
}
