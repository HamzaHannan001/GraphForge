import type { BenchmarkReport } from '@graphforge/shared';
import {
  API_URL,
  CYCLIC_GRAPH,
  SPEC_GRAPH,
  expect,
  graphOf,
  paintedPixels,
  seedGraph,
  tableRows,
  test,
} from './support';

const ms = (value: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(
    value,
  );
const decimal = (value: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);

test('the benchmarks page shows the published report, figure for figure', async ({ page }) => {
  // What the API serves is the committed result file; the page must add nothing.
  const report = (
    (await (await fetch(`${API_URL}/api/benchmarks`)).json()) as { data: BenchmarkReport }
  ).data;
  const sizes = report.settings.sizes.length;

  await page.goto('/');
  await page.getByRole('link', { name: 'Benchmarks' }).click();
  await expect(page.getByRole('link', { name: 'Benchmarks' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await expect(page.getByTestId('environment')).toContainText(report.environment.cpuModel);
  await expect(page.getByTestId('environment')).toContainText(report.environment.node);

  const timings = page.getByTestId('timings-table');
  const bfs = report.rows
    .filter((row) => row.shape === 'random' && row.algorithm === 'bfs')
    .sort((a, b) => a.nodeCount - b.nodeCount);

  await test.step('traversal on the random shape', async () => {
    const rows = await tableRows(timings);
    expect(rows).toHaveLength(2 * sizes);
    expect(rows.slice(0, sizes).map((row) => row.slice(4, 7))).toEqual(
      bfs.map((row) => [ms(row.medianMs), ms(row.minMs), ms(row.maxMs)]),
    );
    await expect.poll(() => paintedPixels(page, 'median running time')).toBeGreaterThan(2000);
    await expect.poll(() => paintedPixels(page, 'divided by graph size')).toBeGreaterThan(2000);
  });

  await test.step('another group of algorithms', async () => {
    await page.getByRole('radio', { name: 'Schedulers' }).click();
    await expect.poll(async () => (await tableRows(timings)).length).toBe(3 * sizes);
  });

  await test.step('the cyclic shape: best-case warning and skipped algorithms', async () => {
    await page.getByRole('radio', { name: 'Ordering and cycles' }).click();
    await page.getByLabel('Graph shape').first().selectOption('cyclic');
    await expect(page.getByText('Best case, not growth')).toBeVisible();
    await expect(page.getByTestId('skipped')).toContainText(
      `${report.skipped.length} algorithm(s) were skipped`,
    );
    await page.getByRole('radio', { name: 'Build and analysis' }).click();
    await expect.poll(async () => (await tableRows(timings)).length).toBe(sizes);
    await expect(
      page.getByText(
        'Not measured on this shape: Critical path, Dependency depth, Incremental rebuild.',
      ),
    ).toBeVisible();
  });

  await test.step('scheduling comparison', async () => {
    const largest = Math.max(...report.settings.sizes);
    const expected = report.scheduling
      .filter((row) => row.shape === 'layered' && row.nodeCount === largest)
      .map((row) => [String(row.workers), decimal(row.makespan)]);
    const rows = await tableRows(page.getByTestId('scheduling-table'));
    expect(rows.map((row) => row.slice(1, 3))).toEqual(expected);
    // A positive gap must never be displayed as zero.
    expect(rows.map((row) => row[6])).not.toContain('+0%');
  });

  await test.step('CSV export', async () => {
    const link = page.getByRole('link', { name: 'Timings CSV' });
    await expect(link).toHaveAttribute('href', `${API_URL}/api/benchmarks/csv?table=timings`);
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    expect(download.suggestedFilename()).toBe('graphforge-benchmark-timings.csv');
    const response = await fetch(`${API_URL}/api/benchmarks/csv?table=scheduling`);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect((await response.text()).trimEnd().split('\r\n')).toHaveLength(
      1 + report.scheduling.length,
    );
  });
});

test('timing the algorithms on one stored graph', async ({ page }) => {
  const { graphId } = await seedGraph('Benchmark one', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}`);
  await page.getByRole('link', { name: 'Benchmark', exact: true }).click();
  await expect(page).toHaveURL(/\/benchmark$/);
  await page.getByRole('button', { name: 'Measure' }).click();

  const rows = await (async () => {
    await expect(page.getByTestId('graph-benchmark-table')).toBeVisible();
    return tableRows(page.getByTestId('graph-benchmark-table'));
  })();
  expect(rows).toHaveLength(13);
  expect([...new Set(rows.map((row) => row[2]))]).toEqual(['10']);
  for (const row of rows) expect(row[3]).toMatch(/^\d+\.\d{3}$/);
  await expect(page.getByRole('button', { name: 'Measure again' })).toBeVisible();
});

test('on a cyclic graph only the algorithms that accept cycles are timed', async ({ page }) => {
  const { graphId } = await seedGraph('Benchmark cyclic', CYCLIC_GRAPH);
  await page.goto(`/graphs/${graphId}/benchmark`);
  await page.getByRole('button', { name: 'Measure' }).click();
  await expect(page.getByTestId('graph-benchmark-table')).toBeVisible();
  expect(await tableRows(page.getByTestId('graph-benchmark-table'))).toHaveLength(7);
  await expect(
    page.getByText(/Not measured because they need an acyclic graph: Critical path/),
  ).toBeVisible();
});

test('a large graph is offered fewer runs, and the page says why', async ({ page }) => {
  test.setTimeout(180_000);
  // 30,000 nodes: floor(400,000 / 30,000) = 13 runs in total, 2 of them warm-up.
  const nodes: [string, number][] = Array.from({ length: 30_000 }, (_, i) => [`n${i}`, 1]);
  const { graphId } = await seedGraph('Benchmark large', graphOf(nodes, []));
  await page.goto(`/graphs/${graphId}/benchmark`);

  await expect(page.getByTestId('benchmark-limit')).toContainText('at most 13 runs in total');
  const choices = page.getByLabel('Timed runs per algorithm').locator('option');
  await expect(choices).toHaveText(['5', '10']);

  await page.getByRole('button', { name: 'Measure' }).click();
  await expect(page.getByTestId('graph-benchmark-table')).toBeVisible({ timeout: 120_000 });
  const rows = await tableRows(page.getByTestId('graph-benchmark-table'));
  expect([...new Set(rows.map((row) => row[2]))]).toEqual(['10']);
});
