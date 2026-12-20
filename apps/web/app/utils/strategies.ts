import type { SchedulingStrategyId } from '@graphforge/shared';

export interface StrategyMeta {
  label: string;
  /** One line on how the strategy picks the next task. */
  rule: string;
  /**
   * Chart colour. Each strategy keeps its colour in every chart, whichever
   * strategies are shown. The four values were checked as a set against the
   * dark surface for colour-blind separation and contrast.
   */
  color: string;
}

export const STRATEGY_META: Record<SchedulingStrategyId, StrategyMeta> = {
  sequential: {
    label: 'Sequential',
    rule: 'One worker, tasks in dependency order. The baseline.',
    color: '#338ced',
  },
  fifo: {
    label: 'FIFO',
    rule: 'The task that became ready first runs first.',
    color: '#e76624',
  },
  'critical-path-first': {
    label: 'Critical path first',
    rule: 'The task with the longest chain of work depending on it runs first.',
    color: '#00a888',
  },
  'longest-processing-time': {
    label: 'Longest task first',
    rule: 'The task with the largest duration runs first.',
    color: '#d28e05',
  },
};

/** Colours for chart furniture drawn on a canvas, mirroring assets/css/main.css. */
export const CHART_INK = {
  text: '#939bab',
  textStrong: '#e7e9ee',
  grid: '#232832',
  axis: '#343b48',
  surface: '#11141a',
  raised: '#171b22',
  onFill: '#0a0c0f',
  /** Marks critical (zero-slack) tasks; mirrors --color-ink. */
  critical: '#e7e9ee',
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
