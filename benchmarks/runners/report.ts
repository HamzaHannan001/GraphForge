import { arch, cpus, platform, release, totalmem } from 'node:os';
import type { BenchmarkEnvironment, BenchmarkReport } from '@graphforge/shared';
import type { BenchmarkOutcome } from './runner';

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
    scheduling: outcome.scheduling,
    skipped: outcome.skipped,
  };
}

/** True when `value` looks like a report this version can read. */
export function isBenchmarkReport(value: unknown): value is BenchmarkReport {
  const candidate = value as Partial<BenchmarkReport> | null;
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    candidate.schemaVersion === 1 &&
    Array.isArray(candidate.rows) &&
    Array.isArray(candidate.scheduling) &&
    Array.isArray(candidate.skipped) &&
    // typeof null is 'object', so null is excluded explicitly.
    typeof candidate.environment === 'object' &&
    candidate.environment !== null &&
    typeof candidate.settings === 'object' &&
    candidate.settings !== null &&
    Array.isArray(candidate.settings.sizes) &&
    Array.isArray(candidate.settings.shapes)
  );
}
