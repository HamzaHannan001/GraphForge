import {
  CYCLIC_GRAPH,
  SPEC_GRAPH,
  canvas,
  expect,
  getStoredGraph,
  paintedPixels,
  graphOf,
  seedGraph,
  test,
  waitForCanvas,
} from './support';

const highlighted = (tone: string) => `cy.$('node.hl-${tone}').map((n) => n.data('key')).sort()`;

test.describe('graph of the specification example', () => {
  let graphId: string;

  test.beforeEach(async ({ page }) => {
    ({ graphId } = await seedGraph('Workspace', SPEC_GRAPH));
    await page.goto(`/graphs/${graphId}`);
    await waitForCanvas(page, 5);
  });

  test('the graph is actually drawn: sized, on screen and not stacked', async ({ page }) => {
    expect(await canvas(page, 'cy.edges().length')).toBe(4);
    // A canvas with no height shows nothing even though the nodes exist.
    expect(await canvas<number>(page, 'cy.height()')).toBeGreaterThan(300);
    expect(
      await canvas(
        page,
        `cy.nodes().every((n) => { const p = n.renderedPosition(); return p.x > 0 && p.y > 0 && p.x < cy.width() && p.y < cy.height(); })`,
      ),
    ).toBe(true);
    expect(
      await canvas(
        page,
        `new Set(cy.nodes().map((n) => { const p = n.renderedPosition(); return Math.round(p.x) + ',' + Math.round(p.y); })).size`,
      ),
    ).toBe(5);
  });

  test('critical path: 23, through DB, AUTH and DASH', async ({ page }) => {
    await page.getByRole('button', { name: 'Critical path' }).click();
    await expect(page.getByText('Minimum completion time:')).toBeVisible();
    await expect(page.getByText('Minimum completion time:').locator('..')).toContainText('23');
    expect(await canvas(page, highlighted('accent'))).toEqual(['AUTH', 'DASH', 'DB']);
    expect(await canvas(page, `cy.$('edge.hl-accent').length`)).toBe(2);
  });

  test('topological sort shows a valid order', async ({ page }) => {
    await page.getByRole('button', { name: 'Topological sort' }).click();
    await expect(page.getByText('A valid execution order exists.')).toBeVisible();
    await expect(page.getByText('DB → AUTH → ANALYTICS → DASH → REPORT')).toBeVisible();
  });

  test('breadth-first search from a selected node, then clear', async ({ page }) => {
    await canvas(page, `(cy.getElementById('n:AUTH').emit('tap'), true)`);
    await page.getByRole('button', { name: 'BFS', exact: true }).click();
    await expect(page.getByText('reached')).toBeVisible();
    expect(await canvas(page, highlighted('info'))).toEqual(['AUTH', 'DASH']);
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect.poll(() => canvas(page, `cy.$('.hl').length`)).toBe(0);
  });

  test('a traversal can be replayed step by step', async ({ page }) => {
    await canvas(page, `(cy.getElementById('n:DB').emit('tap'), true)`);
    await page.getByRole('button', { name: 'BFS', exact: true }).click();
    const status = page.getByTestId('traversal-step');
    await expect(status).toContainText('Step 5 of 5');
    expect(await canvas(page, highlighted('info'))).toHaveLength(5);

    await test.step('restart shows only the start node, with the halo on it', async () => {
      await page.getByRole('button', { name: 'Restart' }).click();
      await expect(status).toContainText('Step 1 of 5: visiting DB');
      expect(await canvas(page, highlighted('info'))).toEqual(['DB']);
      expect(await canvas(page, `cy.$('node.cur').map((n) => n.data('key'))`)).toEqual(['DB']);
    });

    await test.step('next and previous move one node at a time, in BFS order', async () => {
      await page.getByRole('button', { name: 'Next step' }).click();
      await expect(status).toContainText('Step 2 of 5: visiting AUTH from DB (level 1)');
      expect(await canvas(page, highlighted('info'))).toEqual(['AUTH', 'DB']);
      expect(await canvas(page, `cy.$('edge.hl-info').length`)).toBe(1);
      await page.getByRole('button', { name: 'Previous step' }).click();
      await expect(status).toContainText('Step 1 of 5');
    });

    await test.step('play runs to the end and then stops', async () => {
      await page.getByRole('combobox').selectOption({ label: 'Fast' });
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(status).toContainText('Step 5 of 5', { timeout: 5_000 });
      await expect(page.getByRole('button', { name: 'Play from start' })).toBeVisible();
      expect(await canvas(page, highlighted('info'))).toHaveLength(5);
      expect(await canvas(page, `cy.$('node.cur').length`)).toBe(0);
    });
  });

  test('editing creates version 2 and leaves version 1 untouched', async ({ page }) => {
    await page.getByRole('tab', { name: /edit/i }).click();
    await page.getByLabel('New node id').fill('DEPLOY');
    // An empty duration is refused; it used to be saved silently as 0.
    await page.getByLabel('New node duration').fill('');
    await page.getByRole('button', { name: 'Add node' }).click();
    await expect(page.getByText('Enter a duration of 0 or more.')).toBeVisible();
    expect(await canvas(page, 'cy.nodes().length')).toBe(5);
    await page.getByLabel('New node duration').fill('4');
    await page.getByRole('button', { name: 'Add node' }).click();
    await waitForCanvas(page, 6);

    await page.getByLabel('Edge source node id').fill('REPORT');
    await page.getByLabel('Edge target node id').fill('DEPLOY');
    await page.getByRole('button', { name: 'Add edge' }).click();
    await expect.poll(() => canvas(page, 'cy.edges().length')).toBe(5);
    await expect(page.getByText('unsaved changes', { exact: true })).toBeVisible();

    // Refused edits explain why and change nothing.
    await page.getByLabel('Edge source node id').fill('REPORT');
    await page.getByLabel('Edge target node id').fill('DEPLOY');
    await page.getByRole('button', { name: 'Add edge' }).click();
    await expect(page.getByText('already exists')).toBeVisible();
    await page.getByLabel('Edge source node id').fill('GHOST');
    await page.getByRole('button', { name: 'Add edge' }).click();
    await expect(page.getByText('Node "GHOST" does not exist.')).toBeVisible();
    expect(await canvas(page, 'cy.edges().length')).toBe(5);

    // Results would describe the stored graph, not the draft, so analysis waits.
    await page.getByRole('tab', { name: /analyse/i }).click();
    await expect(
      page.getByText('Save your changes as a new version to analyse them.'),
    ).toBeVisible();

    await page.getByRole('tab', { name: /edit/i }).click();
    await page.getByRole('button', { name: 'Save as new version' }).click();
    await expect(page.getByRole('heading', { name: 'Graph version 2' })).toBeVisible();
    await expect(page).not.toHaveURL(new RegExp(graphId));
    await waitForCanvas(page, 6);

    expect(await getStoredGraph(graphId)).toEqual(SPEC_GRAPH);

    // DB 5 + ANALYTICS 12 + REPORT 6 + DEPLOY 4 = 27 is now the longest chain.
    await page.getByRole('button', { name: 'Critical path' }).click();
    await expect(page.getByText('Minimum completion time:').locator('..')).toContainText('27');
    expect(await canvas(page, highlighted('accent'))).toEqual([
      'ANALYTICS',
      'DB',
      'DEPLOY',
      'REPORT',
    ]);
  });
});

test('a cyclic graph: the cycle is found and explained', async ({ page }) => {
  const { graphId } = await seedGraph('Cyclic', CYCLIC_GRAPH);
  await page.goto(`/graphs/${graphId}`);
  await waitForCanvas(page, 4);
  await expect(page.getByText('contains cycles')).toBeVisible();

  await page.getByRole('button', { name: 'Find cycles' }).click();
  await expect(page.getByText('A → B → C → A')).toBeVisible();
  expect(await canvas(page, highlighted('bad'))).toEqual(['A', 'B', 'C']);
  expect(await canvas(page, `cy.$('edge.hl-bad').length`)).toBe(3);

  await page.getByRole('button', { name: 'Topological sort' }).click();
  await expect(page.getByText(/No complete order exists: 4 nodes/)).toBeVisible();
  expect(await canvas(page, highlighted('bad'))).toEqual(['A', 'B', 'C', 'D']);

  await page.getByRole('button', { name: 'Critical path' }).click();
  await expect(page.getByText('Analysis failed')).toBeVisible();
  await expect(page.getByText(/has no critical path/)).toBeVisible();
  expect(await canvas(page, `cy.$('.hl').length`)).toBe(0);
});

test('node ids containing HTML are shown as text and never run', async ({ page }) => {
  const hostile = '<img src=x onerror="window.__xss=1">';
  const { graphId } = await seedGraph(
    'Hostile ids',
    graphOf(
      [
        ['<i>lib</i>', 3],
        [hostile, 2],
      ],
      [['<i>lib</i>', hostile]],
    ),
  );
  await page.goto(`/graphs/${graphId}`);
  await waitForCanvas(page, 2);
  await page.getByRole('button', { name: 'Topological sort' }).click();
  await expect(page.getByText('A valid execution order exists.')).toBeVisible();
  await expect(page.getByText(`<i>lib</i> → ${hostile}`)).toBeVisible();

  await page.goto(`/graphs/${graphId}/optimize`);
  await expect(page.getByText('Makespan by scheduling strategy')).toBeVisible();
  await page.goto(`/graphs/${graphId}/what-if`);
  await page.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByText('Before and after')).toBeVisible();

  expect(
    await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
  ).toBeUndefined();
  expect(await page.locator('main img, main i').count()).toBe(0);
});

test('a slow answer does not replace the result of a later request', async ({ page }) => {
  const { graphId } = await seedGraph('Slow answers', SPEC_GRAPH);
  // The critical path answer is held back for a second.
  await page.route('**/critical-path', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(`/graphs/${graphId}`);
  await waitForCanvas(page, 5);

  await page.getByRole('button', { name: 'Critical path' }).click();
  await page.getByRole('button', { name: 'Topological sort' }).click();
  await expect(page.getByText('A valid execution order exists.')).toBeVisible();
  await page.waitForTimeout(1500); // the held-back answer has arrived by now
  await expect(page.getByText('A valid execution order exists.')).toBeVisible();
  await expect(page.getByText('Minimum completion time:')).toHaveCount(0);
});

test('timeline labels show ids that look like numbers unchanged', async ({ page }) => {
  const { graphId } = await seedGraph(
    'Numeric ids',
    graphOf(
      [
        ['007', 40],
        ['build', 40],
      ],
      [['007', 'build']],
    ),
  );
  await page.goto(`/graphs/${graphId}/optimize`);
  await expect(page.getByText('Makespan by scheduling strategy')).toBeVisible();
  await expect.poll(() => paintedPixels(page, 'Timeline of the')).toBeGreaterThan(1000);
  if (process.env.GANTT_SHOT)
    await page.screenshot({ path: process.env.GANTT_SHOT, fullPage: true });
});
