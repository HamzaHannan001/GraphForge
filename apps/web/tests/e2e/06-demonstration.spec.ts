import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { canvas, expect, paintedPixels, tableRows, test, waitForCanvas } from './support';

// The demonstration of the project specification (Part 20), step by step, on
// `datasets/demo.json`: the build of a 41-module shop platform. If this test
// passes, the live demonstration works.
//
// Figures checked by hand: total work 309; the longest chain is
// config 2, logger 2, db-client 6, db-migrations 8, orm-models 7,
// catalog-service 10, pricing-service 6, cart-service 8, order-service 12,
// api-gateway 7, e2e-tests 18, release 2 = 88.

const demo = readFileSync(resolve(import.meta.dirname, '../../../../datasets/demo.json'), 'utf8');

// DEMO_SCREENSHOTS=<folder> also saves the screenshots used in the README.
const screenshots = process.env.DEMO_SCREENSHOTS;
async function shot(page: Page, name: string) {
  if (screenshots === undefined) return;
  await page.waitForTimeout(800); // let chart and layout animations finish
  await page.screenshot({ path: resolve(screenshots, name + '.png') });
}

test('the full demonstration scenario', async ({ page }) => {
  test.setTimeout(120_000);

  await test.step('1-3: dashboard, new project, import the graph', async () => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill('Shop platform build');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByRole('heading', { name: 'Shop platform build' })).toBeVisible();
    await page.getByLabel('Graph JSON document').fill(demo);
    await page.getByRole('button', { name: 'Import as new version' }).click();
    await expect(page.getByRole('heading', { name: 'Graph version 1' })).toBeVisible();
  });

  await test.step('4: the graph is drawn', async () => {
    await waitForCanvas(page, 41);
    expect(await canvas(page, 'cy.edges().length')).toBe(89);
    // Laid out in dependency levels: every edge points down the screen, and
    // the labels are large enough to read without zooming.
    expect(
      await canvas(
        page,
        'cy.edges().filter((e) => e.source().position().y >= e.target().position().y).length',
      ),
    ).toBe(0);
    expect(await canvas<number>(page, 'cy.zoom() * 11')).toBeGreaterThanOrEqual(6);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('acyclic', { exact: true })).toBeVisible();
  });

  await test.step('5: introduce a circular dependency (release -> config)', async () => {
    await page.getByRole('tab', { name: /edit/i }).click();
    await page.getByLabel('Edge source node id').fill('release');
    await page.getByLabel('Edge target node id').fill('config');
    await page.getByRole('button', { name: 'Add edge' }).click();
    await page.getByRole('button', { name: 'Save as new version' }).click();
    await expect(page.getByRole('heading', { name: 'Graph version 2' })).toBeVisible();
    await waitForCanvas(page, 41);
    await expect(page.getByText('contains cycles')).toBeVisible();
  });

  await test.step('6-7: cycle detection highlights the nodes involved', async () => {
    await page.getByRole('button', { name: 'Find cycles' }).click();
    await expect(page.getByText(/circular dependency/).first()).toBeVisible();
    // The page already mentions the circular dependency before the cycle search
    // answers, so wait for the highlight itself rather than for that text.
    const highlighted = () =>
      canvas<string[]>(page, `cy.$('node.hl-bad').map((n) => n.data('key'))`);
    await expect.poll(highlighted).toContain('release');
    const bad = await highlighted();
    expect(bad).toContain('release');
    expect(bad).toContain('config');
    // Modules that nothing on the cycle depends on are not part of it.
    expect(bad).not.toContain('design-tokens');
    await shot(page, 'cycle-detection');
    await page.getByRole('button', { name: 'Topological sort' }).click();
    await expect(page.getByText(/No complete order exists/)).toBeVisible();
  });

  await test.step('8: correct the graph by removing that edge', async () => {
    await page.getByRole('tab', { name: /edit/i }).click();
    await canvas(
      page,
      `(cy.edges().filter((e) => e.source().data('key') === 'release' && e.target().data('key') === 'config').emit('tap'), true)`,
    );
    await page.getByRole('button', { name: 'Remove release → config' }).click();
    await page.getByRole('button', { name: 'Save as new version' }).click();
    await expect(page.getByRole('heading', { name: 'Graph version 3' })).toBeVisible();
    await waitForCanvas(page, 41);
    await expect(page.getByText('acyclic', { exact: true })).toBeVisible();
  });

  await test.step('9: topological execution order', async () => {
    await page.getByRole('button', { name: 'Topological sort' }).click();
    await expect(page.getByText('A valid execution order exists.')).toBeVisible();
  });

  await test.step('10: critical path', async () => {
    await page.getByRole('button', { name: 'Critical path' }).click();
    await expect(page.getByText('Minimum completion time:').locator('..')).toContainText('88');
    expect(await canvas(page, `cy.$('node.hl-accent').map((n) => n.data('key')).sort()`)).toEqual(
      [
        'config',
        'logger',
        'db-client',
        'db-migrations',
        'orm-models',
        'catalog-service',
        'pricing-service',
        'cart-service',
        'order-service',
        'api-gateway',
        'e2e-tests',
        'release',
      ].sort(),
    );
    await shot(page, 'critical-path');
  });

  await test.step('11-16: Optimization Lab', async () => {
    await page.getByRole('link', { name: 'Optimization Lab' }).click();
    const table = page.getByRole('table', { name: 'Metrics of each scheduling strategy' });
    const makespans = async () => (await tableRows(table)).map((row) => Number(row[2]));

    // One worker: every strategy needs the total work.
    await page.getByLabel('Workers').fill('1');
    await expect.poll(makespans).toEqual([309, 309, 309, 309]);

    // Four workers: sequential is unchanged; parallel strategies are between
    // the critical path (88) and the total work.
    await page.getByLabel('Workers').fill('4');
    await expect.poll(async () => (await makespans())[1]).toBeLessThan(309);
    const four = await makespans();
    // The figures quoted in docs/user-guide.md.
    expect(four).toEqual([309, 101, 92, 96]);
    for (const value of four.slice(1)) {
      expect(value).toBeGreaterThanOrEqual(88);
      expect(value).toBeLessThan(309 / 2);
    }

    // Enough workers: nothing can beat the critical path.
    await page.getByLabel('Workers').fill('64');
    await expect.poll(makespans).toEqual([309, 88, 88, 88]);

    await expect.poll(() => paintedPixels(page, 'Timeline of the')).toBeGreaterThan(1000);
    await expect
      .poll(() => paintedPixels(page, 'makespan for each worker count'))
      .toBeGreaterThan(1000);
    await expect(page.getByText(/% busy/).first()).toBeVisible();
    await page.getByLabel('Workers').fill('4');
    await expect.poll(async () => (await makespans())[1]).toBeGreaterThan(88);
    await shot(page, 'optimization-lab');
  });

  await test.step('17-18: a module changes; incremental rebuild plan', async () => {
    await page.getByLabel('Workers').fill('4');
    const card = page.locator('section', { hasText: 'Incremental rebuild' }).last();
    await card.locator('input').fill('ui-components');
    await card.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Analyse rebuild' }).click();
    // ui-components and the 8 modules that depend on it, directly or not.
    await expect(page.getByText('9 of 41')).toBeVisible();
    await expect(page.getByText('32 reused')).toBeVisible();
  });

  await test.step('19-20: benchmark dashboard', async () => {
    await page.getByRole('link', { name: 'Benchmarks' }).click();
    await expect(page.getByTestId('timings-table')).toBeVisible();
    await expect.poll(() => paintedPixels(page, 'median running time')).toBeGreaterThan(2000);
    await shot(page, 'benchmarks');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByText('Shop platform build').first()).toBeVisible();
    await shot(page, 'dashboard');
  });
});
