import { SPEC_GRAPH, expect, test } from './support';

// Runs first, against an empty database: a new user's path through the app.

test('a new user creates a project, imports a graph and opens it', async ({ page }) => {
  await test.step('the dashboard explains what to do when there is nothing yet', async () => {
    await page.goto('/');
    await expect(page.getByText('No graphs yet.')).toBeVisible();
    await page.getByRole('link', { name: 'Create a project' }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByText('No projects yet.')).toBeVisible();
  });

  await test.step('an empty name is refused without calling the API', async () => {
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page.getByText('Project name must not be empty')).toBeVisible();
    await expect(page).toHaveURL(/\/projects$/);
  });

  await test.step('creating a project opens it', async () => {
    await page.getByLabel('Name', { exact: true }).fill('Checkout service');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: 'Checkout service' })).toBeVisible();
  });

  const document = page.getByLabel('Graph JSON document');

  await test.step('text that is not JSON is refused', async () => {
    await document.fill('{ not json');
    await page.getByRole('button', { name: 'Import as new version' }).click();
    await expect(page.getByText('This is not valid JSON.')).toBeVisible();
  });

  await test.step('a document of the wrong shape is refused', async () => {
    await document.fill('{ "nodes": "none" }');
    await page.getByRole('button', { name: 'Import as new version' }).click();
    await expect(page.getByText('The document does not match the graph format.')).toBeVisible();
  });

  await test.step('structural problems are listed, each with its location', async () => {
    await document.fill(
      JSON.stringify({
        nodes: [
          { id: 'A', duration: 1 },
          { id: 'A', duration: 2 },
        ],
        edges: [{ from: 'A', to: 'GHOST' }],
      }),
    );
    await page.getByRole('button', { name: 'Import as new version' }).click();
    await expect(page.getByText('Node id "A" is used more than once')).toBeVisible();
    await expect(page.getByText('Edge target "GHOST" is not a node in this graph')).toBeVisible();
    await expect(page).toHaveURL(/\/projects\//);
  });

  await test.step('a valid document becomes version 1 and opens in the graph view', async () => {
    await document.fill(JSON.stringify(SPEC_GRAPH));
    await page.getByRole('button', { name: 'Import as new version' }).click();
    await expect(page).toHaveURL(/\/graphs\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: 'Graph version 1' })).toBeVisible();
    await expect(page.getByText('acyclic', { exact: true })).toBeVisible();
  });

  await test.step('the dashboard and project list now show it', async () => {
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByText('Checkout service').first()).toBeVisible();
    await expect(page.getByText('No graphs yet.')).toHaveCount(0);
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await expect(page.getByText('5 nodes · 4 edges')).toBeVisible();
  });
});

test('an unknown address shows a clear message instead of a blank page', async ({ page }) => {
  await page.goto('/graphs/00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('Graph not found')).toBeVisible();
  await page.goto('/projects/00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('Project not found')).toBeVisible();
});
