import { API_URL, SPEC_GRAPH, expect, seedGraph, test } from './support';

// Renaming and deleting a project from its page.

test('a project can be renamed, and the new name appears in the graph breadcrumb', async ({
  page,
}) => {
  const { projectId, graphId } = await seedGraph('Rename me', SPEC_GRAPH);
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole('heading', { name: 'Rename me' })).toBeVisible();

  await test.step('an empty name is refused', async () => {
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Name', { exact: true }).fill('   ');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Project name must not be empty')).toBeVisible();
  });

  await test.step('saving updates the heading and description', async () => {
    await page.getByLabel('Name', { exact: true }).fill('Payments platform');
    await page
      .getByRole('textbox', { name: 'Description (optional)' })
      .fill('Card and wallet services');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: 'Payments platform' })).toBeVisible();
    await expect(page.getByText('Card and wallet services')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  });

  await test.step('the graph view names the project instead of "Project"', async () => {
    await page.goto(`/graphs/${graphId}`);
    await expect(page.getByRole('link', { name: 'Payments platform' })).toBeVisible();
    await page.goto(`/graphs/${graphId}/optimize`);
    await expect(page.getByRole('link', { name: 'Payments platform' })).toBeVisible();
  });
});

test('a project can be deleted after confirming, with all of its versions', async ({ page }) => {
  const { projectId, graphId } = await seedGraph('Delete me', SPEC_GRAPH);
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByRole('heading', { name: 'Delete me' })).toBeVisible();

  await test.step('cancelling keeps the project', async () => {
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('This removes the project and all 1 graph version.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0);
  });

  await test.step('confirming deletes it and returns to the project list', async () => {
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Delete project' }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByText('Delete me')).toHaveCount(0);
  });

  await test.step('its project and graph are gone from the API', async () => {
    expect((await fetch(`${API_URL}/api/projects/${projectId}`)).status).toBe(404);
    expect((await fetch(`${API_URL}/api/graphs/${graphId}`)).status).toBe(404);
  });
});
