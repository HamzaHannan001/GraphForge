import {
  CYCLIC_GRAPH,
  HIDDEN_CHAIN,
  SPEC_GRAPH,
  expect,
  paintedPixels,
  seedGraph,
  tableRows,
  test,
} from './support';

test('strategies are compared for the chosen number of workers', async ({ page }) => {
  const { graphId } = await seedGraph('Lab', HIDDEN_CHAIN);
  let scalingRequests = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/scaling')) scalingRequests += 1;
  });
  await page.goto(`/graphs/${graphId}`);
  await page.getByRole('link', { name: 'Optimization Lab' }).click();
  await expect(page).toHaveURL(/\/optimize$/);
  await expect(page.getByText('Makespan by scheduling strategy')).toBeVisible();

  const table = page.getByRole('table', { name: 'Metrics of each scheduling strategy' });
  /** Column 1 is the worker count, column 2 the makespan. */
  const column = async (index: number) => (await tableRows(table)).map((row) => row[index]);

  // Two workers: only "critical path first" starts X early enough to finish at 11.
  await page.getByLabel('Workers').fill('2');
  await expect.poll(() => column(2)).toEqual(['15', '13', '11', '13']);
  expect(await column(1)).toEqual(['1', '2', '2', '2']);
  await expect(page.getByText('shortest', { exact: true })).toHaveCount(1);

  // One worker: every strategy needs the total work.
  await page.getByLabel('Workers').fill('1');
  await expect.poll(() => column(2)).toEqual(['15', '15', '15', '15']);

  await test.step('an invalid worker count is explained and nothing is requested', async () => {
    await page.getByLabel('Workers').fill('0');
    await expect(page.getByText('Enter a whole number from 1 to 64.')).toBeVisible();
    await page.getByLabel('Workers').fill('2');
    await expect.poll(() => column(2)).toEqual(['15', '13', '11', '13']);
  });

  await test.step('the timeline and the scaling chart are painted', async () => {
    await expect.poll(() => paintedPixels(page, 'Timeline of the')).toBeGreaterThan(1000);
    await expect
      .poll(() => paintedPixels(page, 'makespan for each worker count'))
      .toBeGreaterThan(1000);
    // The chart covers every worker count, so changing the count must not recompute it.
    expect(scalingRequests).toBe(1);
  });

  await test.step('the chart range can be widened to 32 workers', async () => {
    await page.getByLabel('Largest worker count on the chart').selectOption('32');
    await expect(page.getByText('1 to 32 workers.')).toBeVisible();
    expect(scalingRequests).toBe(2);
    await page.getByText('Show as a table').click();
    const rows = page.locator('details table tbody tr');
    await expect(rows).toHaveCount(32);
  });
});

test('the timeline marks critical tasks and finds a task by name', async ({ page }) => {
  const { graphId } = await seedGraph('Lab timeline', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}/optimize`);
  await expect(page.getByText('Makespan by scheduling strategy')).toBeVisible();

  // Both chains of the specification example take 23 (DB-AUTH-DASH and
  // DB-ANALYTICS-REPORT), so all five tasks have zero slack.
  await expect(page.getByText('5 critical task(s), no slack')).toBeVisible();

  const search = page.getByRole('searchbox');
  await search.fill('a');
  await expect(page.getByText('3 match(es):')).toBeVisible();
  await search.fill('ANALY');
  await expect(page.getByText('1 match(es):')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'ANALYTICS on W' })).toBeVisible();
  await search.fill('nothing-like-this');
  await expect(page.getByText('No task matches “nothing-like-this”.')).toBeVisible();
  await expect.poll(() => paintedPixels(page, 'Timeline of the')).toBeGreaterThan(1000);
});

test('incremental rebuild: only what depends on the change runs again', async ({ page }) => {
  const { graphId } = await seedGraph('Incremental', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}/optimize`);
  await expect(page.getByText('Incremental rebuild')).toBeVisible();
  await page.getByLabel('Workers').fill('2');

  const card = page.locator('section', { hasText: 'Incremental rebuild' }).last();
  await card.locator('input').fill('GHOST');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('"GHOST" is not a node of this graph.')).toBeVisible();

  await card.locator('input').fill('AUTH');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove AUTH' })).toBeVisible();
  await page.getByRole('button', { name: 'Analyse rebuild' }).click();

  // AUTH (8) and DASH (10) run again: 18 instead of the full 23.
  await expect(page.getByText('2 of 5')).toBeVisible();
  await expect(page.getByText('3 reused')).toBeVisible();
  await expect(page.getByText('Full build: 23')).toBeVisible();
  await expect(page.getByText('21.74%')).toBeVisible();
  await expect.poll(() => paintedPixels(page, 'incremental rebuild')).toBeGreaterThan(500);
});

test('a cyclic graph cannot be scheduled, and the page says why', async ({ page }) => {
  const { graphId } = await seedGraph('Lab cyclic', CYCLIC_GRAPH);
  await page.goto(`/graphs/${graphId}/optimize`);
  await expect(page.getByText('This graph cannot be scheduled')).toBeVisible();
  await expect(page.getByLabel('Workers')).toHaveCount(0);
});
