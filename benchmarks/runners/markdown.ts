import type { BenchmarkReport, BenchmarkRow } from '@graphforge/shared';

/** A measurement is called noisy when its standard deviation exceeds this share of its median. */
export const NOISE_THRESHOLD = 0.2;

const count = new Intl.NumberFormat('en-US');
const ms = (value: number) => value.toFixed(3);
const ratio = (value: number) => `${value.toFixed(2)}x`;

function table(headers: string[], rows: string[][]): string {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map((_, index) => (index === 0 ? '---' : '---:')).join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

/**
 * The size that growth is measured from: the smallest size of at least 1,000
 * nodes, because below that a measurement is mostly timer and engine noise.
 * Falls back to the smallest size.
 */
export function referenceSize(sizes: readonly number[]): number {
  const sorted = [...sizes].sort((a, b) => a - b);
  const largest = sorted[sorted.length - 1]!;
  return sorted.find((size) => size >= 1000 && size < largest) ?? sorted[0]!;
}

/**
 * How much faster than the graph the running time grew, between the reference
 * size and the largest size: time per element at the largest size divided by
 * time per element at the reference size. 1 means exactly linear.
 * `null` when either measurement is missing or zero.
 */
export function growthFactor(rows: readonly BenchmarkRow[], reference: number): number | null {
  const largest = Math.max(...rows.map((row) => row.nodeCount));
  const from = rows.find((row) => row.nodeCount === reference);
  const to = rows.find((row) => row.nodeCount === largest);
  if (!from || !to || from === to || from.nsPerElement <= 0) return null;
  return to.nsPerElement / from.nsPerElement;
}

export function isNoisy(row: BenchmarkRow): boolean {
  return row.medianMs > 0 && row.stddevMs / row.medianMs > NOISE_THRESHOLD;
}

/**
 * Renders a benchmark report as a Markdown document. Every figure in the
 * output is read or derived from `report`; the surrounding text describes how
 * to read the tables and never states a result.
 */
export function renderMarkdownReport(report: BenchmarkReport): string {
  const { environment: env, settings } = report;
  const sizes = [...settings.sizes].sort((a, b) => a - b);
  const largest = sizes[sizes.length - 1] ?? 0;
  const reference = sizes.length > 0 ? referenceSize(sizes) : 0;
  const noisy = report.rows.filter(isNoisy).length;
  const lines: string[] = [];

  lines.push(
    '# Benchmark results',
    '',
    '> **Generated file.** Written by `pnpm benchmark:report` from',
    '> `benchmarks/results/benchmark-results.json`. Do not edit it by hand: run `pnpm benchmark`',
    '> and then `pnpm benchmark:report` instead. How the numbers are measured, and the limits that',
    '> apply to them, are described in `benchmark-methodology.md`.',
    '',
    '## Run',
    '',
    table(
      ['', 'Value'],
      [
        ['Measured', report.generatedAt],
        ['Processor', `${env.cpuModel} (${env.logicalCores} logical cores)`],
        ['Memory', `${env.totalMemoryGb} GB`],
        ['System', `${env.platform} ${env.osRelease} ${env.arch}`],
        ['Node.js', env.node],
        [
          'Timed runs per measurement',
          `${settings.measuredRuns} (after ${settings.warmupRuns} warm-up runs)`,
        ],
        ['Generator seed', String(settings.seed)],
        ['Workers (scheduling cases)', String(settings.workers)],
        ['Measurements', count.format(report.rows.length)],
        ['Duration of the run', `${report.totalSeconds} s`],
      ],
    ),
    '',
    '## How to read the tables',
    '',
    '- Cells are the **median** running time in milliseconds.',
    `- **Growth** compares the largest graph with the ${count.format(reference)}-node graph: time per`,
    '  node-or-edge at the largest size divided by time per node-or-edge at the smaller one.',
    '  `1.00x` means the time grew exactly in proportion to the graph. A larger value means it grew',
    '  faster. An `O(V log V + E)` algorithm is expected to be somewhat above 1.',
    '- Growth above 1 for an `O(V + E)` algorithm does not contradict the analysis, which counts',
    '  operations. Wall-clock time per operation rises once the graph no longer fits in the',
    "  processor's caches, and garbage collection runs more often. These measurements cannot",
    '  separate those effects from the algorithm.',
    `- A measurement is **noisy** when its standard deviation is more than ${NOISE_THRESHOLD * 100}% of its median.`,
    `  In this run ${count.format(noisy)} of ${count.format(report.rows.length)} measurements are noisy; they are marked with \`~\`.`,
    '  Treat small differences between noisy cells as no difference.',
    '',
  );

  for (const shape of settings.shapes) {
    const ofShape = report.rows.filter((row) => row.shape === shape);
    if (ofShape.length === 0) continue;
    const algorithms = [...new Set(ofShape.map((row) => row.algorithm))];
    const edgesOf = (size: number) => ofShape.find((row) => row.nodeCount === size)?.edgeCount;

    lines.push(
      `## Shape: ${shape}`,
      '',
      `Edges: ${sizes.map((size) => `${count.format(edgesOf(size) ?? 0)} at ${count.format(size)} nodes`).join(', ')}.`,
      '',
      table(
        ['Algorithm', 'Claimed', ...sizes.map((size) => count.format(size)), 'Growth'],
        algorithms.map((algorithm) => {
          const rows = ofShape.filter((row) => row.algorithm === algorithm);
          const growth = growthFactor(rows, reference);
          return [
            `\`${algorithm}\``,
            rows[0]!.expected,
            ...sizes.map((size) => {
              const row = rows.find((entry) => entry.nodeCount === size);
              return row === undefined ? '-' : `${isNoisy(row) ? '~' : ''}${ms(row.medianMs)}`;
            }),
            growth === null ? '-' : ratio(growth),
          ];
        }),
      ),
      '',
    );
  }

  if (report.skipped.length > 0) {
    lines.push('## Not measured', '');
    for (const skip of report.skipped) {
      lines.push(`- \`${skip.algorithm}\` on \`${skip.shape}\`: ${skip.reason}.`);
    }
    lines.push('');
  }

  const memoryShape = settings.shapes[0];
  if (settings.memoryMeasured && memoryShape !== undefined) {
    const ofShape = report.rows.filter((row) => row.shape === memoryShape);
    lines.push(
      '## Size of the results',
      '',
      `Heap still held by each algorithm's result after the call, in kilobytes, on the \`${memoryShape}\``,
      'shape. This is the size of the output, not the peak memory used during the call, which was',
      'not measured. Values of a few kilobytes are below the precision of the method.',
      '',
      table(
        ['Algorithm', ...sizes.map((size) => count.format(size))],
        [...new Set(ofShape.map((row) => row.algorithm))].map((algorithm) => [
          `\`${algorithm}\``,
          ...sizes.map((size) => {
            const row = ofShape.find(
              (entry) => entry.algorithm === algorithm && entry.nodeCount === size,
            );
            return row === undefined || row.retainedHeapKb === null
              ? '-'
              : count.format(Math.round(row.retainedHeapKb));
          }),
        ]),
      ),
      '',
    );
  }

  const scheduling = report.scheduling.filter((row) => row.nodeCount === largest);
  if (scheduling.length > 0) {
    lines.push(
      '## Scheduling strategies',
      '',
      `Schedule quality on the ${count.format(largest)}-node graph of each acyclic shape. These are exact`,
      'results of the scheduler, not timings: they are the same on every machine. "Above bound" is',
      'how far the makespan is above `max(critical path, total work / workers)`, which no schedule',
      'can beat; `0.00%` is provably optimal.',
      '',
      table(
        [
          'Shape',
          'Strategy',
          'Workers',
          'Makespan',
          'Speed-up',
          'Utilisation',
          'Idle time',
          'Above bound',
        ],
        scheduling.map((row) => [
          row.shape,
          row.strategy,
          String(row.workers),
          count.format(row.makespan),
          `${row.speedup.toFixed(2)}x`,
          `${(row.utilization * 100).toFixed(1)}%`,
          count.format(row.totalIdleTime),
          `${(row.gapToLowerBound * 100).toFixed(2)}%`,
        ]),
      ),
      '',
    );
  }

  return lines.join('\n');
}
