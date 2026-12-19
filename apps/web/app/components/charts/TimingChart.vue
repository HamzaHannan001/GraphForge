<script setup lang="ts">
import type { EChartsCoreOption } from 'echarts/core';

export interface TimingSeries {
  id: string;
  label: string;
  color: string;
  /** One point per graph size: [nodes + edges, value]. */
  points: [number, number][];
}

/**
 * A measured value against graph size (nodes + edges), one line per algorithm.
 * Both axes are linear and start at zero, so a linear-time algorithm draws a
 * straight line through the origin.
 */
const props = defineProps<{
  series: TimingSeries[];
  /** Axis title for the measured value, with its unit. */
  valueLabel: string;
  /** Formats a measured value for the tooltip. */
  format: (value: number) => string;
  label: string;
}>();

const option = computed<EChartsCoreOption>(() => ({
  animation: false,
  grid: { left: 64, right: 24, top: 28, bottom: 44 },
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'line', lineStyle: { color: CHART_INK.axis } },
    backgroundColor: CHART_INK.raised,
    borderColor: CHART_INK.axis,
    textStyle: { color: CHART_INK.textStrong, fontSize: 12 },
    formatter: (items: { seriesName: string; value: [number, number]; color: string }[]) =>
      [
        `<strong>${formatCount(items[0]?.value[0] ?? 0)} nodes + edges</strong>`,
        ...items.map(
          (item) =>
            `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:6px"></span>` +
            `${escapeHtml(item.seriesName)}: ${escapeHtml(props.format(item.value[1]))}`,
        ),
      ].join('<br>'),
  },
  xAxis: {
    type: 'value',
    name: 'Graph size (nodes + edges)',
    nameLocation: 'middle',
    nameGap: 28,
    nameTextStyle: { color: CHART_INK.text, fontSize: 11 },
    min: 0,
    axisLine: { lineStyle: { color: CHART_INK.axis } },
    axisLabel: {
      color: CHART_INK.text,
      fontSize: 11,
      formatter: (value: number) => formatCount(value),
    },
    splitLine: { show: false },
  },
  yAxis: {
    type: 'value',
    name: props.valueLabel,
    nameTextStyle: { color: CHART_INK.text, fontSize: 11, align: 'left' },
    min: 0,
    axisLabel: { color: CHART_INK.text, fontSize: 11 },
    splitLine: { lineStyle: { color: CHART_INK.grid } },
  },
  series: props.series.map((entry) => ({
    type: 'line',
    name: entry.label,
    data: entry.points,
    lineStyle: { width: 2, color: entry.color },
    itemStyle: { color: entry.color, borderColor: CHART_INK.surface, borderWidth: 2 },
    symbol: 'circle',
    symbolSize: 8,
  })),
}));
</script>

<template>
  <div>
    <ul class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Legend">
      <li v-for="entry in series" :key="entry.id" class="flex items-center gap-1.5">
        <span
          class="size-2 rounded-full"
          :style="{ backgroundColor: entry.color }"
          aria-hidden="true"
        />
        {{ entry.label }}
      </li>
    </ul>
    <BaseChart :option="option" :height="280" :label="label" />
  </div>
</template>
