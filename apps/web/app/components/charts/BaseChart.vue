<script setup lang="ts">
import type { EChartsCoreOption, EChartsType } from 'echarts/core';

/**
 * Thin wrapper around Apache ECharts: creates the chart in the browser,
 * applies `option` whenever it changes and keeps the chart sized to its box.
 */
const props = defineProps<{
  option: EChartsCoreOption;
  /** Height in pixels. Set explicitly: chart libraries restyle their container. */
  height: number;
  /** Text alternative announced by screen readers. */
  label: string;
}>();

const element = ref<HTMLDivElement | null>(null);
const failed = ref<string | null>(null);
let chart: EChartsType | null = null;

/** Every chart speaks the interface's typeface unless an option says otherwise. */
function withFont(option: EChartsCoreOption): EChartsCoreOption {
  const textStyle = (option.textStyle ?? {}) as Record<string, unknown>;
  return { ...option, textStyle: { fontFamily: CHART_INK.font, ...textStyle } };
}
let observer: ResizeObserver | null = null;

onMounted(async () => {
  try {
    // Loaded here so the library is only evaluated in the browser, and only
    // the parts that are used end up in the bundle.
    const [core, charts, components, renderers] = await Promise.all([
      import('echarts/core'),
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers'),
    ]);
    core.use([
      charts.LineChart,
      charts.CustomChart,
      components.GridComponent,
      components.TooltipComponent,
      components.MarkLineComponent,
      components.DataZoomComponent,
      renderers.CanvasRenderer,
    ]);
    if (element.value === null) return;
    chart = core.init(element.value);
    chart.setOption(withFont(props.option), true);
    observer = new ResizeObserver(() => chart?.resize());
    observer.observe(element.value);
  } catch (cause) {
    failed.value = cause instanceof Error ? cause.message : 'The chart failed to start.';
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  chart?.dispose();
  chart = null;
});

watch(
  () => props.option,
  (option) => chart?.setOption(withFont(option), true),
);
watch(
  () => props.height,
  () => nextTick(() => chart?.resize()),
);
</script>

<template>
  <div>
    <div
      ref="element"
      role="img"
      :aria-label="label"
      :style="{ height: `${height}px`, width: '100%' }"
    />
    <p v-if="failed" class="text-sm text-bad" role="alert">{{ failed }}</p>
  </div>
</template>
