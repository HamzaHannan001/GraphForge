# Benchmark results

Files in this folder are **written by the benchmark runner**, never by hand.

```bash
pnpm benchmark
```

writes `benchmark-results.json` here. See `docs/benchmark-methodology.md` for how the numbers
are measured and for the limits that apply to them.

Timings depend on the machine. A result file records the machine it came from in its
`environment` section; do not compare figures from different files as if they were one run.
