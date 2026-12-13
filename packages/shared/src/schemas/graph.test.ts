import { describe, expect, it } from 'vitest';
import { graphInputSchema } from './graph';

// The example graph from the project specification (Module 1).
const specExample = {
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

describe('graphInputSchema', () => {
  it('accepts the example graph from the specification', () => {
    const result = graphInputSchema.safeParse(specExample);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(specExample);
  });

  it('accepts an empty graph', () => {
    expect(graphInputSchema.safeParse({ nodes: [], edges: [] }).success).toBe(true);
  });

  it('accepts optional node metadata', () => {
    const result = graphInputSchema.safeParse({
      nodes: [{ id: 'DB', duration: 5, metadata: { owner: 'platform' } }],
      edges: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a negative duration', () => {
    const result = graphInputSchema.safeParse({ nodes: [{ id: 'DB', duration: -1 }], edges: [] });
    expect(result.success).toBe(false);
  });

  it('rejects a non-numeric duration', () => {
    const result = graphInputSchema.safeParse({ nodes: [{ id: 'DB', duration: '5' }], edges: [] });
    expect(result.success).toBe(false);
  });

  it('rejects an empty or whitespace-only node id', () => {
    expect(
      graphInputSchema.safeParse({ nodes: [{ id: '', duration: 1 }], edges: [] }).success,
    ).toBe(false);
    expect(
      graphInputSchema.safeParse({ nodes: [{ id: '   ', duration: 1 }], edges: [] }).success,
    ).toBe(false);
  });

  it('rejects an edge with a missing endpoint', () => {
    const result = graphInputSchema.safeParse({
      nodes: [{ id: 'DB', duration: 5 }],
      edges: [{ from: 'DB' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a document without nodes or edges arrays', () => {
    expect(graphInputSchema.safeParse({}).success).toBe(false);
    expect(graphInputSchema.safeParse({ nodes: [] }).success).toBe(false);
  });
});
