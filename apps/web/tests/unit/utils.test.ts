import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SCHEDULING_STRATEGY_IDS } from '@graphforge/shared';
import { describe, expect, it } from 'vitest';
import { ALGORITHM_GROUPS, SHAPE_META, algorithmLabel, formatMs } from '../../app/utils/benchmarks';
import { formatCount, formatDateTime, formatDecimal, formatGap } from '../../app/utils/format';
import { STRATEGY_META, escapeHtml } from '../../app/utils/strategies';

describe('number formatting', () => {
  it('groups thousands', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(15000)).toBe('15,000');
    expect(formatCount(1234567)).toBe('1,234,567');
  });

  it('shows at most two decimals and keeps integers whole', () => {
    expect(formatDecimal(23)).toBe('23');
    expect(formatDecimal(1.2345)).toBe('1.23');
    expect(formatDecimal(1.005)).toBe('1.01');
    expect(formatDecimal(65763)).toBe('65,763');
    expect(formatDecimal(-0.5)).toBe('-0.5');
  });

  it('shows milliseconds with exactly three decimals', () => {
    expect(formatMs(0)).toBe('0.000');
    expect(formatMs(12.3456)).toBe('12.346');
    expect(formatMs(1194.339)).toBe('1,194.339');
  });

  it('formats a timestamp and returns unparseable text unchanged', () => {
    expect(formatDateTime('2026-12-19T09:02:34.666Z')).toMatch(/Dec 2026/);
    expect(formatDateTime('not a date')).toBe('not a date');
  });
});

describe('formatGap', () => {
  it('says "optimal" only for exactly zero', () => {
    expect(formatGap(0)).toBe('optimal');
  });

  it('never prints a positive gap as zero', () => {
    // 0.003% would round to "+0%", which reads as optimal.
    expect(formatGap(0.00003)).toBe('+<0.01%');
    expect(formatGap(1e-12)).toBe('+<0.01%');
  });

  it('prints larger gaps as a percentage', () => {
    expect(formatGap(0.00005)).toBe('+0.01%');
    expect(formatGap(0.0056)).toBe('+0.56%');
    expect(formatGap(0.3478)).toBe('+34.78%');
    expect(formatGap(2)).toBe('+200%');
  });
});

describe('escapeHtml', () => {
  it('neutralises markup in user-supplied node ids', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(`"quoted" & 'single'`)).toBe('&quot;quoted&quot; &amp; &#39;single&#39;');
  });

  it('escapes the ampersand first, so entities are not double-decoded', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });

  it('leaves ordinary text alone', () => {
    expect(escapeHtml('module-a_1.ts')).toBe('module-a_1.ts');
    expect(escapeHtml('')).toBe('');
  });
});

describe('strategy metadata', () => {
  it('describes every strategy the API knows, each with its own colour', () => {
    expect(Object.keys(STRATEGY_META).sort()).toEqual([...SCHEDULING_STRATEGY_IDS].sort());
    const colours = Object.values(STRATEGY_META).map((meta) => meta.color);
    expect(new Set(colours).size).toBe(colours.length);
    for (const meta of Object.values(STRATEGY_META)) {
      expect(meta.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.rule.length).toBeGreaterThan(0);
    }
  });
});

describe('benchmark chart groups', () => {
  const algorithms = ALGORITHM_GROUPS.flatMap((group) => group.algorithms);

  it('put at most four algorithms on one chart, each with its own colour', () => {
    for (const group of ALGORITHM_GROUPS) {
      expect(group.algorithms.length).toBeGreaterThan(0);
      expect(group.algorithms.length).toBeLessThanOrEqual(4);
      const colours = group.algorithms.map((entry) => entry.color);
      expect(new Set(colours).size).toBe(colours.length);
    }
  });

  it('list every algorithm once', () => {
    const ids = algorithms.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keep the scheduler colours used in the Optimization Lab', () => {
    const colourOf = (id: string) => algorithms.find((entry) => entry.id === id)!.color;
    expect(colourOf('schedule-fifo')).toBe(STRATEGY_META.fifo.color);
    expect(colourOf('schedule-critical-path-first')).toBe(
      STRATEGY_META['critical-path-first'].color,
    );
    expect(colourOf('schedule-longest-processing-time')).toBe(
      STRATEGY_META['longest-processing-time'].color,
    );
  });

  it('cover everything in the published benchmark report', () => {
    // If a measurement is added to the runner, the page must be able to show it.
    const report = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../../benchmarks/results/benchmark-results.json'),
        'utf8',
      ),
    ) as { rows: { algorithm: string; shape: string }[] };
    const known = new Set(algorithms.map((entry) => entry.id));
    const measured = [...new Set(report.rows.map((row) => row.algorithm))];
    expect(measured.filter((id) => !known.has(id))).toEqual([]);
    const shapes = [...new Set(report.rows.map((row) => row.shape))];
    expect(shapes.filter((shape) => !(shape in SHAPE_META))).toEqual([]);
  });

  it('label known algorithms and show unknown ids as they are', () => {
    expect(algorithmLabel('bfs')).toBe('BFS');
    expect(algorithmLabel('tarjan-scc')).toBe('Tarjan SCC');
    expect(algorithmLabel('something-new')).toBe('something-new');
  });
});
