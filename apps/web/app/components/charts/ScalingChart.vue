<script setup lang="ts">
import type { ScalingSeries } from '@graphforge/shared';
import type { EChartsCoreOption } from 'echarts/core';

/**
 * Makespan against worker count, one line per strategy, with the critical
 * path length as the floor no schedule can go below.
 */
const props = defineProps<{
  series: ScalingSeries[];
  criticalPathLength: number;
}>();

const option = computed<EChartsCoreOption>(() => {
  const pointCount = props.series[0]?.makespans.length ?? 0;
  return {
    animation: false,
    grid: { left: 56, right: 24, top: 16, bottom: 40 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: CHART_INK.axis } },
      backgroundColor: CHART_INK.raised,
      borderColor: CHART_INK.axis,
      textStyle: { color: CHART_INK.textStrong, fontSize: 12 },
      formatter: (
        items: { axisValue: string; seriesName: string; value: number; color: string }[],
      ) =>
        [
          `<strong>${escapeHtml(String(items[0]?.axisValue))} worker(s)</strong>`,
          ...items.map(
            (item) =>
              `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:6px"></span>` +
              `${escapeHtml(item.seriesName)}: ${formatDecimal(item.value)}`,
          ),
        ].join('<br>'),
    },
    xAxis: {
      type: 'category',
      name: 'Workers',
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: CHART_INK.text, fontSize: 12 },
      data: Array.from({ length: pointCount }, (_, index) => String(index + 1)),
      boundaryGap: false,
      axisLine: { lineStyle: { color: CHART_INK.axis } },
      axisLabel: { color: CHART_INK.text, fontSize: 12 },
    },
    yAxis: {
      type: 'value',
      name: 'Makespan',
      nameTextStyle: { color: CHART_INK.text, fontSize: 12, align: 'right' },
      min: 0,
      axisLabel: { color: CHART_INK.text, fontSize: 12 },
      splitLine: { lineStyle: { color: CHART_INK.grid } },
    },
    series: props.series.map((entry, index) => ({
      type: 'line',
      name: STRATEGY_META[entry.strategy].label,
      data: entry.makespans,
      lineStyle: { width: 2, color: STRATEGY_META[entry.strategy].color },
      itemStyle: {
        color: STRATEGY_META[entry.strategy].color,
        borderColor: CHART_INK.surface,
        borderWidth: 2,
      },
      symbol: 'circle',
      symbolSize: 8,
      // The floor is drawn once, on the first line.
      markLine:
        index === 0
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { color: CHART_INK.critical, type: 'dashed', width: 1.5 },
              label: {
                formatter: `Critical path ${formatDecimal(props.criticalPathLength)}`,
                position: 'insideEndTop',
                color: CHART_INK.critical,
                fontSize: 12,
              },
              data: [{ yAxis: props.criticalPathLength }],
            }
          : undefined,
    })),
  };
});
</script>

<template>
  <div>
    <ul class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted" aria-label="Legend">
      <li v-for="entry in series" :key="entry.strategy" class="flex items-center gap-1.5">
        <span
          class="size-2 rounded-full"
          :style="{ backgroundColor: STRATEGY_META[entry.strategy].color }"
          aria-hidden="true"
        />
        {{ STRATEGY_META[entry.strategy].label }}
      </li>
    </ul>
    <BaseChart
      :option="option"
      :height="280"
      label="Line chart of makespan for each worker count, one line per strategy"
    />
  </div>
</template>
