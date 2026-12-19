import { describe, expect, it } from 'vitest';
import { useGraphDraft } from '../../app/composables/useGraphDraft';

const source = {
  nodes: [
    { id: 'A', duration: 2 },
    { id: 'B', duration: 3 },
    { id: 'C', duration: 4 },
  ],
  edges: [
    { from: 'A', to: 'B' },
    { from: 'B', to: 'C' },
  ],
};

function loaded() {
  const draft = useGraphDraft();
  draft.reset(source);
  return draft;
}

describe('useGraphDraft', () => {
  it('starts empty and clean', () => {
    const draft = useGraphDraft();
    expect(draft.graph.value).toEqual({ nodes: [], edges: [] });
    expect(draft.dirty.value).toBe(false);
  });

  it('reset copies the stored graph, so editing never changes the original', () => {
    const draft = loaded();
    expect(draft.graph.value).toEqual(source);
    expect(draft.dirty.value).toBe(false);
    draft.setDuration('A', 99);
    draft.removeNode('C');
    expect(source.nodes[0]!.duration).toBe(2);
    expect(source.nodes).toHaveLength(3);
    expect(source.edges).toHaveLength(2);
  });

  it('adds a node, trimming its id', () => {
    const draft = loaded();
    expect(draft.addNode('  D ', 5)).toBeNull();
    expect(draft.nodes.value.at(-1)).toEqual({ id: 'D', duration: 5 });
    expect(draft.dirty.value).toBe(true);
  });

  it('refuses a duplicate, empty or invalid node and stays clean', () => {
    const draft = loaded();
    expect(draft.addNode('A', 1)).toBe('A node with id "A" already exists.');
    expect(draft.addNode('   ', 1)).toBe('Node id must not be empty');
    expect(draft.addNode('D', -1)).toBe('Duration must be zero or greater');
    expect(draft.addNode('D', Number.NaN)).not.toBeNull();
    expect(draft.nodes.value).toHaveLength(3);
    expect(draft.dirty.value).toBe(false);
  });

  it('changes a duration, including to zero', () => {
    const draft = loaded();
    expect(draft.setDuration('B', 0)).toBeNull();
    expect(draft.nodes.value.find((node) => node.id === 'B')!.duration).toBe(0);
    expect(draft.setDuration('B', -2)).toBe('Duration must be a number from 0 to 1,000,000,000.');
    expect(draft.setDuration('B', Infinity)).toBe(
      'Duration must be a number from 0 to 1,000,000,000.',
    );
    expect(draft.setDuration('Z', 1)).toBe('Node "Z" does not exist.');
  });

  it('removing a node also removes every edge that touches it', () => {
    const draft = loaded();
    expect(draft.removeNode('B')).toBeNull();
    expect(draft.nodes.value.map((node) => node.id)).toEqual(['A', 'C']);
    expect(draft.edges.value).toEqual([]);
    expect(draft.removeNode('B')).toBe('Node "B" does not exist.');
  });

  it('adds an edge between existing nodes only, and only once', () => {
    const draft = loaded();
    expect(draft.addEdge(' A ', ' C ')).toBeNull();
    expect(draft.edges.value.at(-1)).toEqual({ from: 'A', to: 'C' });
    expect(draft.addEdge('A', 'C')).toBe('The edge A → C already exists.');
    expect(draft.addEdge('A', 'Z')).toBe('Node "Z" does not exist.');
    expect(draft.addEdge('Z', 'A')).toBe('Node "Z" does not exist.');
    expect(draft.edges.value).toHaveLength(3);
  });

  it('allows an edge that creates a cycle: finding cycles is the analysis job', () => {
    const draft = loaded();
    expect(draft.addEdge('C', 'A')).toBeNull();
    expect(draft.addEdge('A', 'A')).toBeNull();
  });

  it('removes an edge by direction', () => {
    const draft = loaded();
    expect(draft.removeEdge('B', 'A')).toBe('That edge does not exist.');
    expect(draft.dirty.value).toBe(false);
    expect(draft.removeEdge('A', 'B')).toBeNull();
    expect(draft.edges.value).toEqual([{ from: 'B', to: 'C' }]);
    expect(draft.dirty.value).toBe(true);
  });

  it('reset discards edits', () => {
    const draft = loaded();
    draft.addNode('D', 1);
    draft.reset(source);
    expect(draft.graph.value).toEqual(source);
    expect(draft.dirty.value).toBe(false);
  });

  it('two drafts are independent', () => {
    const first = loaded();
    const second = loaded();
    first.removeNode('A');
    expect(second.nodes.value).toHaveLength(3);
  });
});
