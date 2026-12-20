import type { GraphInput } from '@graphforge/shared';

/**
 * Layered drawing of a dependency graph (the "Sugiyama" approach), given the
 * dependency levels the API computed (`levels[d]` = tasks whose longest chain
 * of prerequisites has d edges, so every edge points to a lower row).
 *
 * The API decides the levels; this only makes drawing decisions:
 *
 * 1. Crossing reduction: the order of the tasks within each level is improved
 *    by barycentre sweeps. Going down, each task moves to the average position
 *    of its prerequisites; going up, to the average position of its
 *    dependants. Alternating sweeps remove most avoidable edge crossings.
 *    Cost: O(sweeps * (V + E + V log V)).
 * 2. Wrapping: a level wider than `maxRowNodes` is drawn on several sub-rows.
 *    Tasks are dealt to the sub-rows in turn (1st to row 1, 2nd to row 2, ...),
 *    so each sub-row covers the whole width and a task keeps roughly the
 *    horizontal place the sweeps gave it. Without this one level of thousands
 *    of tasks becomes a line too long to read.
 */
export interface LayeredOptions {
  /** Width of each task's box. */
  boxWidth: (id: string) => number;
  rowGap: number;
  columnGap: number;
  /** Vertical distance between the sub-rows of one wrapped level. */
  subRowGap?: number;
  maxRowNodes?: number;
  sweeps?: number;
}

export type Positions = Map<string, { x: number; y: number }>;

export const DEFAULT_MAX_ROW_NODES = 40;
export const DEFAULT_SWEEPS = 4;

/** Orders each level to reduce edge crossings. Returns new arrays; `levels` is unchanged. */
export function orderLevels(
  graph: GraphInput,
  levels: readonly (readonly string[])[],
  sweeps = DEFAULT_SWEEPS,
): string[][] {
  const order = levels.map((level) => [...level]);
  const prerequisites = new Map<string, string[]>();
  const dependants = new Map<string, string[]>();
  for (const edge of graph.edges) {
    (prerequisites.get(edge.to) ?? prerequisites.set(edge.to, []).get(edge.to)!).push(edge.from);
    (dependants.get(edge.from) ?? dependants.set(edge.from, []).get(edge.from)!).push(edge.to);
  }

  // Position of a task within its level, scaled to 0..1 so that levels of
  // different widths can be compared.
  const rank = new Map<string, number>();
  const assignRanks = (level: string[]) =>
    level.forEach((id, index) =>
      rank.set(id, level.length === 1 ? 0.5 : index / (level.length - 1)),
    );
  order.forEach(assignRanks);

  for (let sweep = 0; sweep < sweeps; sweep++) {
    const down = sweep % 2 === 0;
    const neighbours = down ? prerequisites : dependants;
    const rows = order.map((_, index) => index);
    if (!down) rows.reverse();
    for (const row of rows) {
      const level = order[row]!;
      const barycentre = new Map<string, number>();
      for (const id of level) {
        const ranks = (neighbours.get(id) ?? []).map((other) => rank.get(other)!);
        // A task without neighbours on that side keeps its place.
        barycentre.set(
          id,
          ranks.length === 0 ? rank.get(id)! : ranks.reduce((sum, r) => sum + r, 0) / ranks.length,
        );
      }
      // Stable sort: ties keep their current order, so the result is deterministic.
      level.sort((a, b) => barycentre.get(a)! - barycentre.get(b)!);
      assignRanks(level);
    }
  }
  return order;
}

/** Positions of every task: one band per level, wrapped levels on several sub-rows. */
export function layeredPositions(
  graph: GraphInput,
  levels: readonly (readonly string[])[],
  options: LayeredOptions,
): Positions {
  const maxRowNodes = options.maxRowNodes ?? DEFAULT_MAX_ROW_NODES;
  const subRowGap = options.subRowGap ?? options.rowGap * 0.6;
  const ordered = orderLevels(graph, levels, options.sweeps ?? DEFAULT_SWEEPS);

  const positions: Positions = new Map();
  let y = 0;
  for (const level of ordered) {
    const subRows = Math.max(1, Math.ceil(level.length / maxRowNodes));
    const rows: string[][] = Array.from({ length: subRows }, () => []);
    level.forEach((id, index) => rows[index % subRows]!.push(id));
    rows.forEach((row, subRow) => {
      const width =
        row.reduce((sum, id) => sum + options.boxWidth(id), 0) +
        options.columnGap * (row.length - 1);
      let x = -width / 2;
      for (const id of row) {
        const box = options.boxWidth(id);
        positions.set(id, { x: x + box / 2, y: y + subRow * subRowGap });
        x += box + options.columnGap;
      }
    });
    y += (subRows - 1) * subRowGap + options.rowGap;
  }
  return positions;
}

/** Number of pairs of edges that cross between adjacent levels, for a given order. */
export function countCrossings(graph: GraphInput, order: readonly (readonly string[])[]): number {
  const row = new Map<string, number>();
  const column = new Map<string, number>();
  order.forEach((level, r) =>
    level.forEach((id, c) => {
      row.set(id, r);
      column.set(id, c);
    }),
  );
  let crossings = 0;
  for (let r = 0; r + 1 < order.length; r++) {
    // Edges between level r and r + 1, as (column above, column below).
    const between = graph.edges
      .filter((edge) => row.get(edge.from) === r && row.get(edge.to) === r + 1)
      .map((edge) => [column.get(edge.from)!, column.get(edge.to)!] as const);
    for (let i = 0; i < between.length; i++) {
      for (let j = i + 1; j < between.length; j++) {
        const [a1, b1] = between[i]!;
        const [a2, b2] = between[j]!;
        if ((a1 - a2) * (b1 - b2) < 0) crossings += 1;
      }
    }
  }
  return crossings;
}
