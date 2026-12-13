import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATASET_SPECS, serializeGraphData } from '../generators/datasets';

// Regenerates the committed sample datasets. Output is deterministic (seeded).
const datasetsDir = resolve(import.meta.dirname, '../../datasets');
mkdirSync(datasetsDir, { recursive: true });

for (const spec of DATASET_SPECS) {
  const data = spec.generate();
  writeFileSync(resolve(datasetsDir, spec.file), serializeGraphData(data), 'utf8');
  console.log(
    `${spec.file.padEnd(12)} ${String(data.nodes.length).padStart(6)} nodes ${String(data.edges.length).padStart(6)} edges`,
  );
}
