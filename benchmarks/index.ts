// Entry point for other workspace packages (the API serves and produces benchmark data).
export { GRAPH_SHAPES, CYCLIC_SHAPES, generateShape, type GraphShape } from './generators/shapes';
export { BENCHMARK_CASES, BENCHMARK_WORKERS, type BenchmarkInput } from './runners/cases';
export { csvCell, schedulingCsv, timingsCsv, toCsv } from './runners/csv';
export { buildReport, collectEnvironment, isBenchmarkReport } from './runners/report';
export { measureGraph, runBenchmarks, type MeasureSettings } from './runners/runner';
export { measure, summarise, type TimingStats } from './runners/timing';
