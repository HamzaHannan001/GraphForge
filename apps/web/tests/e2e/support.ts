import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { API_URL } from '../../playwright.config';

export { API_URL, expect };

type Node = [id: string, duration: number];
type Edge = [from: string, to: string];

export const graphOf = (nodes: Node[], edges: Edge[]) => ({
  nodes: nodes.map(([id, duration]) => ({ id, duration })),
  edges: edges.map(([from, to]) => ({ from, to })),
});

/** The example of the project specification: two chains of length 23 from DB. */
export const SPEC_GRAPH = graphOf(
  [
    ['DB', 5],
    ['AUTH', 8],
    ['DASH', 10],
    ['ANALYTICS', 12],
    ['REPORT', 6],
  ],
  [
    ['DB', 'AUTH'],
    ['DB', 'ANALYTICS'],
    ['AUTH', 'DASH'],
    ['ANALYTICS', 'REPORT'],
  ],
);

/** A -> B -> C -> A, and D waiting for C. */
export const CYCLIC_GRAPH = graphOf(
  [
    ['A', 1],
    ['B', 1],
    ['C', 1],
    ['D', 1],
  ],
  [
    ['A', 'B'],
    ['B', 'C'],
    ['C', 'A'],
    ['C', 'D'],
  ],
);

/** S1 and S2 are independent; X is short but unlocks the long task Y. */
export const HIDDEN_CHAIN = graphOf(
  [
    ['S1', 2],
    ['S2', 2],
    ['X', 1],
    ['Y', 10],
  ],
  [['X', 'Y']],
);

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(API_URL + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as { success: boolean; data: T; error?: unknown };
  if (!payload.success) throw new Error(`POST ${path} failed: ${JSON.stringify(payload.error)}`);
  return payload.data;
}

/** Creates a project with one graph version through the API (test set-up, not the thing under test). */
export async function seedGraph(name: string, graph: unknown) {
  const project = await post<{ id: string }>('/api/projects', { name });
  const version = await post<{ id: string }>(`/api/projects/${project.id}/graphs`, graph);
  return { projectId: project.id, graphId: version.id };
}

export async function getStoredGraph(graphId: string): Promise<unknown> {
  const response = await fetch(`${API_URL}/api/graphs/${graphId}`);
  return ((await response.json()) as { data: { graph: unknown } }).data.graph;
}

/** Text of each cell of each body row of a table. */
export async function tableRows(table: Locator): Promise<string[][]> {
  return table
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll('td')].map((cell) =>
          (cell as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
        ),
      ),
    );
}

/** Number of painted pixels on the canvases of the chart with this accessible name. */
export async function paintedPixels(page: Page, labelPart: string): Promise<number> {
  return page.evaluate((part) => {
    const box = [...document.querySelectorAll('[role=img]')].find((element) =>
      (element.getAttribute('aria-label') ?? '').includes(part),
    );
    if (!box) return -1;
    let painted = 0;
    for (const canvas of box.querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted += 1;
    }
    return painted;
  }, labelPart);
}

/**
 * Evaluates `read` in the page with `cy` bound to the Cytoscape instance behind
 * the graph canvas, so tests can check what is actually drawn.
 * Example: `canvas(page, 'cy.nodes().length')`.
 */
export async function canvas<T>(page: Page, read: string): Promise<T> {
  return page.evaluate<T>(`(() => {
    const cy = document.querySelector('[aria-label="Dependency graph"]')?._cyreg?.cy;
    if (!cy) throw new Error('The graph canvas is not ready');
    return (${read});
  })()`);
}
export async function waitForCanvas(page: Page, nodeCount: number) {
  await expect
    .poll(async () => {
      try {
        return await canvas<number>(page, 'cy.nodes().length');
      } catch {
        return -1;
      }
    })
    .toBe(nodeCount);
}

/**
 * `test` whose pages fail the test if the browser logs an error or warning,
 * or a script throws. A page that looks right but reports errors is not right.
 *
 * "Failed to load resource" is left out: the browser prints it for every
 * 4xx response, and several tests request those on purpose (an unknown
 * graph, a cyclic graph) to check how the page explains them.
 */
export const test = base.extend<{ consoleProblems: string[] }>({
  consoleProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
      page.on('console', (message) => {
        const text = message.text();
        if (text.startsWith('Failed to load resource')) return;
        if (message.type() === 'error' || message.type() === 'warning') {
          problems.push(`console.${message.type()}: ${text}`);
        }
      });
      await use(problems);
      expect(problems, 'the browser console must stay clean').toEqual([]);
    },
    { auto: true },
  ],
});
