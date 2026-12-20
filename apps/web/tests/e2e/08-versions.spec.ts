import { API_URL, SPEC_GRAPH, expect, graphOf, seedGraph, test } from './support';

// Comparing two graph versions, and saving what-if scenarios.

/** Version 2 of the specification example: AUTH slower, REPORT replaced by EXPORT. */
const SECOND = graphOf(
  [
    ['DB', 5],
    ['AUTH', 20],
    ['DASH', 10],
    ['ANALYTICS', 12],
    ['EXPORT', 3],
  ],
  [
    ['DB', 'AUTH'],
    ['DB', 'ANALYTICS'],
    ['AUTH', 'DASH'],
    ['DASH', 'EXPORT'],
  ],
);

async function addVersion(projectId: string, graph: unknown): Promise<string> {
  const response = await fetch(`${API_URL}/api/projects/${projectId}/graphs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(graph),
  });
  return ((await response.json()) as { data: { id: string } }).data.id;
}

test('two versions are compared from the project page', async ({ page }) => {
  const { projectId } = await seedGraph('Versioned build', SPEC_GRAPH);
  await addVersion(projectId, SECOND);

  await page.goto(`/projects/${projectId}`);
  // The previous and the latest version are preselected.
  await expect(page.getByTestId('compare-before')).toHaveValue(/.+/);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page).toHaveURL(/\/compare\?with=/);
  await expect(page.getByRole('heading', { name: 'Version 1 → version 2' })).toBeVisible();

  await test.step('figures: critical path 23 -> 38, total work 41 -> 50', async () => {
    const figures = page.getByTestId('figures');
    await expect(figures.getByRole('row', { name: /Critical path length/ })).toContainText('+15');
    await expect(figures.getByRole('row', { name: /Total work/ })).toContainText('+9');
    await expect(page.getByText('DB → AUTH → DASH → EXPORT')).toBeVisible();
  });

  await test.step('changed tasks and dependencies are listed', async () => {
    const tasks = page.getByTestId('task-changes');
    await expect(tasks).toContainText('EXPORT');
    await expect(tasks).toContainText('REPORT');
    await expect(tasks.getByRole('listitem').filter({ hasText: 'AUTH' })).toHaveText(
      /AUTH\s*8 → 20/,
    );
    const edges = page.getByTestId('edge-changes');
    await expect(edges).toContainText('DASH → EXPORT');
    await expect(edges).toContainText('ANALYTICS → REPORT');
  });

  await test.step('changing the worker count recomputes the makespan', async () => {
    const makespan = page.getByTestId('figures').getByRole('row', { name: /Makespan/ });
    await page.getByRole('spinbutton').fill('1');
    // One worker: the makespan is the total work, 41 and 50.
    await expect(makespan).toContainText('41');
    await expect(makespan).toContainText('50');
  });
});

test('a what-if scenario is saved, loaded again and deleted', async ({ page }) => {
  const { graphId } = await seedGraph('Scenarios', SPEC_GRAPH);
  await page.goto(`/graphs/${graphId}/what-if`);
  await expect(page.getByText('No saved scenarios yet.')).toBeVisible();

  await test.step('save the current setup under a name', async () => {
    await page.getByTestId('scenario-workers').fill('1');
    await page.getByTestId('edit-id').fill('AUTH');
    await page.getByTestId('edit-duration').fill('2');
    await page.getByTestId('edit-add').click();
    await page.getByTestId('scenario-name').fill('One worker, fast auth');
    await page.getByRole('button', { name: 'Save current setup' }).click();
    const saved = page.getByTestId('saved-scenarios');
    await expect(saved).toContainText('One worker, fast auth');
    await expect(saved).toContainText('2 → 1 workers');
    await expect(saved).toContainText('1 duration change');
  });

  await test.step('it survives a reload and loads back into the inputs', async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Load and compare' }).click();
    await expect(page.getByTestId('scenario-workers')).toHaveValue('1');
    await expect(page.getByTestId('edits')).toContainText('AUTH');
    await expect(page.getByTestId('verdict')).toBeVisible();
  });

  await test.step('an unnamed setup is not saved', async () => {
    await page.getByRole('button', { name: 'Save current setup' }).click();
    await expect(page.getByText('Give the scenario a name.')).toBeVisible();
  });

  await test.step('delete it', async () => {
    await page.getByRole('button', { name: 'Delete scenario One worker, fast auth' }).click();
    await expect(page.getByText('No saved scenarios yet.')).toBeVisible();
  });
});
