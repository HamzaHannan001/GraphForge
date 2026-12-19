import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderMarkdownReport } from '../runners/markdown';
import { isBenchmarkReport } from '../runners/report';

// Turns the benchmark result file into docs/benchmark-results.md, so the
// figures in the documentation are copied by a program, never typed.
//
//   pnpm benchmark:report [results.json] [output.md]

const input = resolve(
  process.argv[2] ?? resolve(import.meta.dirname, '../results/benchmark-results.json'),
);
const output = resolve(
  process.argv[3] ?? resolve(import.meta.dirname, '../../docs/benchmark-results.md'),
);

let parsed: unknown;
try {
  parsed = JSON.parse(readFileSync(input, 'utf8'));
} catch {
  console.error(`Error: cannot read ${input}. Run \`pnpm benchmark\` first.`);
  process.exit(1);
}
if (!isBenchmarkReport(parsed)) {
  console.error(`Error: ${input} is not a benchmark report this version understands.`);
  process.exit(1);
}

writeFileSync(output, renderMarkdownReport(parsed), 'utf8');
console.log(`Report written to ${output}`);
