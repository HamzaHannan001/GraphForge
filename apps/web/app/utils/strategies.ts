import type { SchedulingStrategyId } from '@graphforge/shared';

export interface StrategyMeta {
  label: string;
  /** One line on how the strategy picks the next task. */
  rule: string;
  /**
   * Chart colour. Each strategy keeps its colour in every chart, whichever
   * strategies are shown. The four values were checked as a set against the
   * dark surface for colour-blind separation and contrast. None is yellow:
   * yellow means the critical path everywhere.
   */
  color: string;
}

export const STRATEGY_META: Record<SchedulingStrategyId, StrategyMeta> = {
  sequential: {
    label: 'Sequential',
    rule: 'One worker, tasks in dependency order. The baseline.',
    color: '#a3abb0',
  },
  fifo: {
    label: 'FIFO',
    rule: 'The task that became ready first runs first.',
    color: '#4d9be6',
  },
  'critical-path-first': {
    label: 'Critical path first',
    rule: 'The task with the longest chain of work depending on it runs first.',
    color: '#2fb89a',
  },
  'longest-processing-time': {
    label: 'Longest task first',
    rule: 'The task with the largest duration runs first.',
    color: '#ec7a45',
  },
};

/** Colours for chart furniture drawn on a canvas, mirroring assets/css/main.css. */
export const CHART_INK = {
  text: '#b6b8b2',
  textStrong: '#f2f1ec',
  grid: '#2a2f33',
  axis: '#4a5156',
  /** Fill of an ordinary (non-critical) bar in a timeline. */
  bar: '#3b4348',
  surface: '#1b1e20',
  raised: '#24282b',
  onFill: '#0d0f10',
  /** Marks critical (zero-slack) tasks; mirrors --color-route. */
  critical: '#f2c230',
  font: "'Public Sans', system-ui, sans-serif",
};

/** Escapes text before it is placed in chart tooltip HTML. Node ids are user input. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
