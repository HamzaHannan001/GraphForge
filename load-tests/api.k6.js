/* global __ENV -- provided by the k6 runtime */
// Load test of the GraphForge API, for k6 (https://k6.io).
//
//   k6 run load-tests/api.k6.js                         (API on http://localhost:4000)
//   k6 run -e API_BASE=http://127.0.0.1:4011 load-tests/api.k6.js
//
// It creates one project with two graphs (the 5-node example of the
// specification and a 1,000-node layered DAG), then 20 virtual users call the
// analysis endpoints for 30 seconds. Every response is checked for the right
// answer, not only for status 200. The data it creates is left in the database.
import { check, group } from 'k6';
import http from 'k6/http';

const API_BASE = __ENV.API_BASE || 'http://localhost:4000';
const JSON_HEADERS = { headers: { 'Content-Type': 'application/json' } };

export const options = {
  scenarios: {
    analysis: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '5s', target: 20 },
        { duration: '20s', target: 20 },
        { duration: '5s', target: 0 },
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{graph:small}': ['p(95)<500'],
    'http_req_duration{graph:medium}': ['p(95)<2000'],
  },
};

const SMALL = {
  nodes: [
    { id: 'DB', duration: 5 },
    { id: 'AUTH', duration: 8 },
    { id: 'DASH', duration: 10 },
    { id: 'ANALYTICS', duration: 12 },
    { id: 'REPORT', duration: 6 },
  ],
  edges: [
    { from: 'DB', to: 'AUTH' },
    { from: 'DB', to: 'ANALYTICS' },
    { from: 'AUTH', to: 'DASH' },
    { from: 'ANALYTICS', to: 'REPORT' },
  ],
};

// 50 layers of 20 nodes; every node waits for two nodes of the layer before.
// All durations are 1, so the critical path is exactly 50.
function layered(layers, width) {
  const nodes = [];
  const edges = [];
  for (let layer = 0; layer < layers; layer += 1) {
    for (let i = 0; i < width; i += 1) {
      nodes.push({ id: `L${layer}-${i}`, duration: 1 });
      if (layer > 0) {
        edges.push({ from: `L${layer - 1}-${i}`, to: `L${layer}-${i}` });
        edges.push({ from: `L${layer - 1}-${(i + 1) % width}`, to: `L${layer}-${i}` });
      }
    }
  }
  return { nodes, edges };
}

function post(path, body, tags) {
  return http.post(`${API_BASE}${path}`, JSON.stringify(body), { ...JSON_HEADERS, tags });
}

export function setup() {
  const project = post('/api/projects', { name: `k6 load test ${Date.now()}` }, {});
  if (project.status !== 201) throw new Error(`Could not create a project: ${project.body}`);
  const projectId = project.json('data.id');
  const small = post(`/api/projects/${projectId}/graphs`, SMALL, {});
  const medium = post(`/api/projects/${projectId}/graphs`, layered(50, 20), {});
  if (small.status !== 201 || medium.status !== 201) throw new Error('Could not import graphs');
  return { projectId, smallId: small.json('data.id'), mediumId: medium.json('data.id') };
}

export default function (data) {
  group('small graph', () => {
    const tags = { graph: 'small' };
    const base = `/api/graphs/${data.smallId}`;
    check(http.get(`${API_BASE}${base}`, { tags }), {
      'get: 200 with 5 nodes': (r) => r.status === 200 && r.json('data.graph.nodes').length === 5,
    });
    check(post(`${base}/critical-path`, {}, tags), {
      'critical path: duration 23': (r) =>
        r.status === 200 && r.json('data.projectDuration') === 23,
    });
    check(post(`${base}/topological-sort`, {}, tags), {
      'topological sort: 5 nodes, DB first': (r) =>
        r.status === 200 && r.json('data.order').length === 5 && r.json('data.order.0') === 'DB',
    });
    check(post(`${base}/simulate`, { workers: 2 }, tags), {
      'simulate: 4 strategies': (r) => r.status === 200 && r.json('data.results').length === 4,
    });
    // A deliberate client error: it must not count as a failed request.
    const unknown = http.post(
      `${API_BASE}${base}/traverse`,
      JSON.stringify({ algorithm: 'dfs', start: 'GHOST' }),
      { ...JSON_HEADERS, tags, responseCallback: http.expectedStatuses(404) },
    );
    check(unknown, {
      'unknown start node: 404': (r) => r.status === 404,
    });
  });

  group('medium graph', () => {
    const tags = { graph: 'medium' };
    const base = `/api/graphs/${data.mediumId}`;
    check(post(`${base}/critical-path`, {}, tags), {
      'critical path: duration 50': (r) =>
        r.status === 200 && r.json('data.projectDuration') === 50,
    });
    check(post(`${base}/cycles`, {}, tags), {
      'cycles: none': (r) => r.status === 200 && r.json('data.hasCycle') === false,
    });
    check(post(`${base}/simulate`, { workers: 8, strategies: ['critical-path-first'] }, tags), {
      'simulate: makespan at least 125 (1,000 units of work on 8 workers)': (r) =>
        r.status === 200 && r.json('data.results.0.metrics.makespan') >= 125,
    });
  });

  check(http.get(`${API_BASE}/api/health`), { 'health: 200': (r) => r.status === 200 });
}

// Removes the project created in setup(), so repeated runs leave nothing behind.
export function teardown(data) {
  const response = http.del(`${API_BASE}/api/projects/${data.projectId}`, null, {
    tags: { name: 'teardown' },
  });
  if (response.status !== 204)
    console.warn(`Could not delete the test project: ${response.status}`);
}
