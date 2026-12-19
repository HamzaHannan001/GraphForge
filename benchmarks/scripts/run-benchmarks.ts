import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { GRAPH_SHAPES, type GraphShape } from '../generators/shapes';
import { BENCHMARK_CASES, BENCHMARK_WORKERS } from '../runners/cases';
import { schedulingCsv, timingsCsv } from '../runners/csv';
import { buildReport, collectEnvironment } from '../runners/report';
import { runBenchmarks } from '../runners/runner';

// Runs the algorithm benchmarks and writes the measurements to a JSON file.
//
//   pnpm benchmark                 full run -> benchmarks/results/benchmark-results.json
//   pnpm benchmark --quick         small sizes, few runs, prints only (a smoke test)
//   pnpm benchmark --sizes 1000,5000 --shapes random,chain --runs 20 --out my.json

const { values } = parseArgs({
  options: {
    quick: { type: 'boolean', default: false },
    sizes: { type: 'string' },
    shapes: { type: 'string' },
    algorithms: { type: 'string' },
    runs: { type: 'string' },
    warmup: { type: 'string' },
    seed: { type: 'string' },
    out: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    [
      'Options:',
      '  --quick             small sizes and few runs; prints only unless --out is given',
      '  --sizes a,b,c       node counts (default 100,1000,5000,10000,25000,50000)',
      `  --shapes a,b        any of: ${GRAPH_SHAPES.join(', ')}`,
      `  --algorithms a,b    any of: ${BENCHMARK_CASES.map((c) => c.id).join(', ')}`,
      '  --runs n            timed runs per measurement (default 15)',
      '  --warmup n          untimed runs before measuring (default 5)',
      '  --seed n            seed for the graph generators (default 42)',
      '  --out file          output file (default benchmarks/results/benchmark-results.json)',
    ].join('\n'),
  );
  process.exit(0);
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function integer(
  name: string,
  text: string | undefined,
  fallback: number,
  minimum: number,
): number {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < minimum) {
    fail(`--${name} must be an integer of at least ${minimum}`);
  }
  return value;
}

const list = (text: string | undefined) =>
  text
    ?.split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');

const shapes = (list(values.shapes) ?? [...GRAPH_SHAPES]) as GraphShape[];
for (const shape of shapes) {
  if (!GRAPH_SHAPES.includes(shape)) fail(`unknown shape "${shape}"`);
}

const sizes =
  list(values.sizes)?.map((text) => integer('sizes', text, 0, 20)) ??
  (values.quick ? [200, 1000] : [100, 1000, 5000, 10_000, 25_000, 50_000]);
// The cyclic shape plants three cycles and needs room for them.
if (sizes.some((size) => size < 20)) fail('every size must be at least 20');

const settings = {
  shapes,
  sizes,
  warmupRuns: integer('warmup', values.warmup, values.quick ? 1 : 5, 0),
  measuredRuns: integer('runs', values.runs, values.quick ? 3 : 15, 1),
  seed: integer('seed', values.seed, 42, 0),
  workers: BENCHMARK_WORKERS,
  memoryMeasured: typeof globalThis.gc === 'function',
};

const started = performance.now();
let lastGroup = '';
let outcome;
try {
  outcome = runBenchmarks({
    ...settings,
    algorithms: list(values.algorithms),
    gc: globalThis.gc,
    onRow: (row) => {
      const group = `${row.shape}  ${row.nodeCount} nodes  ${row.edgeCount} edges`;
      if (group !== lastGroup) {
        console.log(`\n${group}`);
        lastGroup = group;
      }
      console.log(
        `  ${row.algorithm.padEnd(34)} median ${row.medianMs.toFixed(3).padStart(10)} ms` +
          `   min ${row.minMs.toFixed(3).padStart(10)}   max ${row.maxMs.toFixed(3).padStart(10)}`,
      );
    },
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const totalSeconds = (performance.now() - started) / 1000;

const report = buildReport(settings, outcome, {
  environment: collectEnvironment(),
  generatedAt: new Date(),
  totalSeconds,
});

console.log(
  `\n${report.rows.length} measurements in ${report.totalSeconds} s on ${report.environment.cpuModel} (Node ${report.environment.node}).`,
);
if (!settings.memoryMeasured) {
  console.log('Retained heap was not measured: run with --expose-gc (pnpm benchmark does).');
}
for (const skip of report.skipped) {
  console.log(`Skipped ${skip.algorithm} on ${skip.shape}: ${skip.reason}.`);
}

const outPath =
  values.out !== undefined
    ? resolve(process.cwd(), values.out)
    : values.quick
      ? null
      : resolve(import.meta.dirname, '../results/benchmark-results.json');

if (outPath === null) {
  console.log('Quick run: nothing written. Pass --out <file> to keep these numbers.');
} else {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  // The same measurements as CSV, next to the JSON file.
  const base = outPath.replace(/\.json$/i, '');
  writeFileSync(`${base}-timings.csv`, timingsCsv(report), 'utf8');
  writeFileSync(`${base}-scheduling.csv`, schedulingCsv(report), 'utf8');
  console.log(`Results written to ${outPath} (plus -timings.csv and -scheduling.csv)`);
}
