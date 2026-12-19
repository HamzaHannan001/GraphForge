import {
  CYCLIC_GRAPH,
  HIDDEN_CHAIN,
  SPEC_GRAPH,
  expect,
  getStoredGraph,
  paintedPixels,
  seedGraph,
  tableRows,
  test,
} from './support';

test('a slower task: the build takes longer and the critical path moves', async ({ page }) => {
  const { graphId } = await seedGraph('What-if', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}`);
  await page.getByRole('link', { name: 'What-if' }).click();
  await expect(page).toHaveURL(/\/what-if$/);

  await page.getByTestId('baseline-workers').fill('2');
  await page.getByTestId('scenario-workers').fill('2');
  await page.getByTestId('baseline-strategy').selectOption('critical-path-first');
  await page.getByTestId('scenario-strategy').selectOption('critical-path-first');

  await test.step('a task that is not in the graph is refused', async () => {
    await page.getByTestId('edit-id').fill('GHOST');
    await page.getByTestId('edit-duration').fill('3');
    await page.getByTestId('edit-add').click();
    await expect(page.getByText('"GHOST" is not a task of this graph.')).toBeVisible();
  });

  await page.getByTestId('edit-id').fill('ANALYTICS');
  await page.getByTestId('edit-duration').fill('20');
  await page.getByTestId('edit-add').click();
  await expect(page.getByTestId('edits')).toContainText('ANALYTICS');
  await expect(page.getByTestId('edits')).toContainText('12 → 20');

  await page.getByTestId('compare').click();
  await expect(page.getByTestId('verdict')).toContainText(
    'The scenario finishes 8 time units (34.78%) later',
  );

  // Baseline: DB 0-5, AUTH 5-13 and ANALYTICS 5-17, DASH 13-23, REPORT 17-23.
  // Scenario: ANALYTICS 5-25, REPORT 25-31.
  const metrics = await tableRows(page.getByTestId('metrics-table'));
  expect(metrics.slice(0, 3)).toEqual([
    ['Makespan', '23', '31', '+8'],
    ['Total work', '41', '49', '+8'],
    ['Critical path length', '23', '31', '+8'],
  ]);
  await expect(page.getByText('changed', { exact: true })).toBeVisible();
  const paths = await page
    .getByTestId('critical-path')
    .locator('> div')
    .evaluateAll((rows) =>
      rows.map((row) => (row as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
    );
  expect(paths).toEqual(['Baseline DB AUTH DASH', 'Scenario DB ANALYTICS REPORT']);

  const differences = await tableRows(page.getByTestId('differences-table'));
  expect(
    differences
      .slice(0, 2)
      .map((row) => row[0])
      .sort(),
  ).toEqual(['ANALYTICS', 'REPORT']);
  expect(differences.slice(0, 2).map((row) => row[5])).toEqual(['+8', '+8']);
  // An unchanged value is shown once, not as "5 → 5".
  expect(differences.find((row) => row[0] === 'ANALYTICS')!.slice(1, 4)).toEqual([
    '12 → 20',
    '5',
    '17 → 25',
  ]);

  await expect.poll(() => paintedPixels(page, 'baseline schedule')).toBeGreaterThan(1000);
  await expect.poll(() => paintedPixels(page, 'scenario schedule')).toBeGreaterThan(1000);

  await test.step('the stored graph was not changed', async () => {
    expect(await getStoredGraph(graphId)).toEqual(SPEC_GRAPH);
  });

  await test.step('a result is dropped as soon as an input changes', async () => {
    await page.getByTestId('scenario-workers').fill('3');
    await expect(page.getByTestId('verdict')).toHaveCount(0);
    await page.getByTestId('scenario-workers').fill('0');
    await expect(page.getByTestId('compare')).toBeDisabled();
  });
});

test('changing only the strategy: critical path first finishes sooner than FIFO', async ({
  page,
}) => {
  const { graphId } = await seedGraph('What-if strategy', HIDDEN_CHAIN);
  await page.goto(`/graphs/${graphId}/what-if`);
  await page.getByTestId('baseline-workers').fill('2');
  await page.getByTestId('scenario-workers').fill('2');
  await page.getByTestId('scenario-strategy').selectOption('critical-path-first');
  await page.getByTestId('compare').click();
  await expect(page.getByTestId('verdict')).toContainText('2 time units (15.38%) sooner');
  expect((await tableRows(page.getByTestId('metrics-table')))[0]).toEqual([
    'Makespan',
    '13',
    '11',
    '−2',
  ]);
});

test('identical configurations report no difference', async ({ page }) => {
  const { graphId } = await seedGraph('What-if same', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}/what-if`);
  await page.getByTestId('scenario-workers').fill('2');
  await page.getByTestId('compare').click();
  await expect(page.getByTestId('verdict')).toContainText('finishes at the same time');
  await expect(page.getByTestId('verdict')).toContainText('0 of 5 tasks');
  await expect(page.getByTestId('differences-table')).toHaveCount(0);
});

test('a cyclic graph cannot be compared', async ({ page }) => {
  const { graphId } = await seedGraph('What-if cyclic', CYCLIC_GRAPH);
  await page.goto(`/graphs/${graphId}/what-if`);
  await expect(page.getByText('This graph cannot be scheduled')).toBeVisible();
  await expect(page.getByTestId('compare')).toHaveCount(0);
});

test('an answer for inputs that have since changed is not shown', async ({ page }) => {
  const { graphId } = await seedGraph('What-if slow', SPEC_GRAPH);
  await page.route('**/what-if', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(`/graphs/${graphId}/what-if`);
  await page.getByTestId('scenario-workers').fill('2');
  await page.getByTestId('compare').click();
  // The input changes while the answer for 2 workers is still on its way.
  await page.getByTestId('scenario-workers').fill('3');
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('verdict')).toHaveCount(0);
  await expect(page.getByTestId('compare')).toBeEnabled();

  await test.step('a duration above the limit is explained in the form', async () => {
    await page.getByTestId('edit-id').fill('DB');
    await page.getByTestId('edit-duration').fill('2000000000');
    await page.getByTestId('edit-add').click();
    await expect(page.getByText('Enter a duration from 0 to 1,000,000,000.')).toBeVisible();
  });
});
