<script setup lang="ts">
import type { SimulationTask } from '@graphforge/shared';
import type {
  CustomSeriesRenderItemAPI,
  CustomSeriesRenderItemParams,
  CustomSeriesRenderItemReturn,
} from 'echarts';
import type { EChartsCoreOption } from 'echarts/core';

/**
 * Timeline of a schedule: one row per worker, one bar per task from its start
 * to its finish. Draws the schedule it is given; it computes nothing.
 */
const props = defineProps<{
  tasks: SimulationTask[];
  /** Rows to draw (workers that could be used). */
  workerCount: number;
  makespan: number;
  color: string;
  label: string;
  /** Ids of tasks with zero slack; they are outlined and underlined. */
  critical?: readonly string[];
  /** Search text: matching tasks are emphasised, the others faded. Empty = no search. */
  query?: string;
}>();

const criticalSet = computed(() => new Set(props.critical ?? []));
const needle = computed(() => (props.query ?? '').trim().toLowerCase());
const matches = (id: string) => needle.value === '' || id.toLowerCase().includes(needle.value);

const ROW = 34;
const rows = computed(() => Math.max(1, props.workerCount));
const height = computed(() => rows.value * ROW + 64);

const option = computed<EChartsCoreOption>(() => {
  const { color } = props;
  return {
    animation: false,
    grid: { left: 44, right: 16, top: 8, bottom: 56 },
    tooltip: {
      trigger: 'item',
      backgroundColor: CHART_INK.raised,
      borderColor: CHART_INK.axis,
      textStyle: { color: CHART_INK.textStrong, fontSize: 12 },
      formatter: (params: { value: (string | number)[] }) => {
        const [worker, start, finish, id, duration, readyAt] = params.value as [
          number,
          number,
          number,
          string,
          number,
          number,
        ];
        const waited = start - readyAt;
        return [
          `<strong>${escapeHtml(id)}</strong>`,
          ...(criticalSet.value.has(String(id)) ? ['Critical task (no slack)'] : []),
          `Worker ${worker + 1}`,
          `${formatDecimal(start)} to ${formatDecimal(finish)} (duration ${formatDecimal(duration)})`,
          waited > 0
            ? `Waited ${formatDecimal(waited)} for a free worker`
            : 'Started as soon as ready',
        ].join('<br>');
      },
    },
    xAxis: {
      type: 'value',
      min: 0,
      max: props.makespan > 0 ? props.makespan : 1,
      name: 'Time',
      nameLocation: 'middle',
      nameGap: 24,
      nameTextStyle: { color: CHART_INK.text, fontSize: 11 },
      axisLine: { lineStyle: { color: CHART_INK.axis } },
      axisLabel: { color: CHART_INK.text, fontSize: 11 },
      splitLine: { lineStyle: { color: CHART_INK.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: Array.from({ length: rows.value }, (_, index) => `W${index + 1}`),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: CHART_INK.text, fontSize: 11 },
    },
    // Scroll or pinch over the chart to zoom into a busy stretch of time.
    dataZoom: [
      { type: 'inside', xAxisIndex: 0, filterMode: 'weakFilter' },
      {
        type: 'slider',
        xAxisIndex: 0,
        filterMode: 'weakFilter',
        height: 14,
        bottom: 4,
        borderColor: CHART_INK.grid,
        fillerColor: 'rgba(147,155,171,0.15)',
        handleStyle: { color: CHART_INK.axis },
        textStyle: { color: CHART_INK.text, fontSize: 10 },
        showDataShadow: false,
      },
    ],
    series: [
      {
        type: 'custom',
        clip: true,
        encode: { x: [1, 2], y: 0 },
        data: props.tasks.map((task) => [
          task.worker,
          task.start,
          task.finish,
          task.id,
          task.duration,
          task.readyAt,
        ]),
        renderItem: (
          params: CustomSeriesRenderItemParams,
          api: CustomSeriesRenderItemAPI,
        ): CustomSeriesRenderItemReturn => {
          const worker = api.value(0);
          const from = api.coord([api.value(1), worker]) as number[];
          const to = api.coord([api.value(2), worker]) as number[];
          const band = (api.size?.([0, 1]) as number[] | undefined)?.[1] ?? ROW;
          const barHeight = Math.min(22, band * 0.7);
          // A 2px gap separates neighbours; a zero-length task stays visible as a sliver.
          const width = Math.max(to[0]! - from[0]! - 2, 2);
          // Read from the task itself, not from the chart's copy of the data:
          // ECharts stores a column whose first value looks numeric as numbers,
          // which turned the id "007" into 7 and "build" into NaN.
          const id = props.tasks[params.dataIndex]?.id ?? '';
          const fits = width >= id.length * 6.6 + 10;
          const isCritical = criticalSet.value.has(id);
          const searching = needle.value !== '';
          const isMatch = matches(id);
          const opacity = searching && !isMatch ? 0.18 : 1;
          const top = from[1]! - barHeight / 2;
          return {
            type: 'group',
            children: [
              {
                type: 'rect',
                shape: { x: from[0]!, y: top, width, height: barHeight, r: Math.min(3, width / 2) },
                style: {
                  fill: color,
                  opacity,
                  stroke:
                    searching && isMatch
                      ? CHART_INK.textStrong
                      : isCritical
                        ? CHART_INK.critical
                        : undefined,
                  lineWidth: searching && isMatch ? 2.5 : isCritical ? 1.5 : 0,
                },
                emphasis: { style: { fill: color, stroke: CHART_INK.textStrong, lineWidth: 1.5 } },
              },
              // Critical tasks also carry a stripe under the bar, readable without colour.
              ...(isCritical
                ? [
                    {
                      type: 'rect' as const,
                      silent: true,
                      shape: { x: from[0]!, y: top + barHeight + 2, width, height: 3 },
                      style: { fill: CHART_INK.critical, opacity },
                    },
                  ]
                : []),
              ...(fits
                ? [
                    {
                      type: 'text' as const,
                      silent: true,
                      style: {
                        x: from[0]! + 5,
                        y: from[1]!,
                        text: id,
                        fill: CHART_INK.onFill,
                        opacity,
                        fontSize: 11,
                        fontFamily: 'ui-monospace, Consolas, monospace',
                        verticalAlign: 'middle' as const,
                      },
                    },
                  ]
                : []),
            ],
          };
        },
      },
    ],
  };
});
</script>

<template>
  <BaseChart :option="option" :height="height" :label="label" />
</template>
