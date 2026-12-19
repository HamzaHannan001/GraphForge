import type { BenchmarkReport } from '@graphforge/shared';

type Cell = string | number | boolean | null;

/**
 * Formats one value for a CSV file (RFC 4180): a field containing a comma, a
 * double quote or a line break is wrapped in double quotes, and double quotes
 * inside it are doubled. `null` becomes an empty field.
 */
export function csvCell(value: Cell): string {
  if (value === null) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Builds a CSV document with a header row. Lines end with CRLF, as the format specifies. */
export function toCsv(headers: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Every timing measurement of a report, one per line. */
export function timingsCsv(report: BenchmarkReport): string {
  return toCsv(
    [
      'algorithm',
      'expected_complexity',
      'shape',
      'nodes',
      'edges',
      'runs',
      'median_ms',
      'min_ms',
      'mean_ms',
      'max_ms',
      'stddev_ms',
      'ns_per_element',
      'retained_heap_kb',
    ],
    report.rows.map((row) => [
      row.algorithm,
      row.expected,
      row.shape,
      row.nodeCount,
      row.edgeCount,
      row.runs,
      row.medianMs,
      row.minMs,
      row.meanMs,
      row.maxMs,
      row.stddevMs,
      row.nsPerElement,
      row.retainedHeapKb,
    ]),
  );
}

/** The scheduling-strategy comparison of a report, one strategy on one graph per line. */
export function schedulingCsv(report: BenchmarkReport): string {
  return toCsv(
    [
      'shape',
      'nodes',
      'edges',
      'strategy',
      'workers',
      'makespan',
      'speedup',
      'utilization',
      'total_idle_time',
      'lower_bound',
      'gap_to_lower_bound',
    ],
    report.scheduling.map((row) => [
      row.shape,
      row.nodeCount,
      row.edgeCount,
      row.strategy,
      row.workers,
      row.makespan,
      row.speedup,
      row.utilization,
      row.totalIdleTime,
      row.lowerBound,
      row.gapToLowerBound,
    ]),
  );
}
