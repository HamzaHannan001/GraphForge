<script setup lang="ts">
import type { CriticalPathAnalysis } from '@graphforge/shared';

/**
 * The critical path drawn as a transit strip map: one line, each task a
 * station placed at its start time, so the gaps between stations are the
 * task durations to scale. Stations are buttons: choosing one selects that
 * task in the graph.
 */
const props = defineProps<{
  analysis: CriticalPathAnalysis | null;
  state: 'loading' | 'ready' | 'cycle' | 'error' | 'empty';
  error?: string | null;
  selected?: string | null;
  /** Shown when the figures describe the saved version, not an unsaved draft. */
  note?: string | null;
}>();

const emit = defineEmits<{ select: [id: string]; retry: [] }>();

const box = ref<HTMLElement | null>(null);
const width = ref(0);
let observer: ResizeObserver | undefined;

onMounted(() => {
  if (!box.value) return;
  width.value = box.value.clientWidth;
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = entry.contentRect.width;
  });
  observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());

const PAD = 14;
const GAP = 10;
/** Approximate width of one character of a 13px semibold label. */
const CHAR = 7.4;
/**
 * Narrowest the line is drawn. On a phone the strip scrolls sideways rather
 * than squeezing stations together until their names no longer fit.
 */
const MIN_DRAW = 720;
/** On a phone, a time unit is never narrower than this, so close stations separate. */
const PHONE_UNIT = 20;
const drawWidth = computed(() =>
  width.value >= MIN_DRAW ? width.value : Math.max(MIN_DRAW, total.value * PHONE_UNIT + PAD * 2),
);

interface Station {
  id: string;
  start: number;
  finish: number;
  x: number;
  label: { left: number; width: number; row: 0 | 1 } | null;
}

const total = computed(() => props.analysis?.projectDuration ?? 0);

const stations = computed<Station[]>(() => {
  const analysis = props.analysis;
  if (analysis === null || width.value === 0) return [];
  const timing = new Map(analysis.tasks.map((task) => [task.id, task]));
  const span = Math.max(drawWidth.value - PAD * 2, 1);
  const scale = (t: number) => PAD + (total.value > 0 ? (t / total.value) * span : 0);

  // Labels go above or below the line, whichever row has room; a label that
  // fits in neither is left off (the station still names itself on focus).
  const rowEnd: [number, number] = [-Infinity, -Infinity];
  return analysis.criticalPath.map((id) => {
    const task = timing.get(id);
    const start = task?.earliestStart ?? 0;
    const finish = task?.earliestFinish ?? start;
    const x = scale(start);
    const labelWidth = Math.max(id.length, 3) * CHAR + 8;
    const left = Math.min(Math.max(x - 6, 0), drawWidth.value - labelWidth);
    let label: Station['label'] = null;
    for (const row of [0, 1] as const) {
      if (left >= rowEnd[row] + GAP) {
        rowEnd[row] = left + labelWidth;
        label = { left, width: labelWidth, row };
        break;
      }
    }
    return { id, start, finish, x, label };
  });
});

const unlabelled = computed(
  () => stations.value.filter((station) => station.label === null).length,
);
const finishX = computed(() => Math.max(drawWidth.value - PAD, PAD));
</script>

<template>
  <section
    class="-mx-5 -mt-8 border-b border-line bg-signage px-5 pt-5 pb-4 md:-mx-10 md:px-10"
    aria-labelledby="route-title"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 id="route-title" class="text-base font-semibold text-ink">
        <span
          class="mr-2 inline-block size-3 rounded-full bg-route align-[-1px]"
          aria-hidden="true"
        />
        Critical path
      </h2>
      <p v-if="state === 'ready' && analysis" class="tabular text-sm text-ink-muted">
        {{ formatCount(analysis.criticalPath.length) }} tasks ·
        <span class="font-semibold text-ink">{{ formatDecimal(analysis.projectDuration) }}</span>
        time units · stations placed at their start time, to scale
      </p>
    </div>
    <p v-if="note" class="mt-1 text-xs text-ink-faint">{{ note }}</p>

    <div ref="box" class="relative mt-3 overflow-x-auto">
      <div v-if="state === 'loading'" class="h-24" role="status">
        <div class="mt-11 h-2.5 animate-pulse rounded-full bg-raised" />
        <p class="mt-4 text-xs text-ink-faint">Tracing the critical path…</p>
      </div>

      <p v-else-if="state === 'cycle'" class="flex items-center gap-2 py-4 text-sm text-ink-muted">
        <UiIcon name="warn" :size="18" class="text-bad" />
        There is no critical path while the graph has a circular dependency. Run “Find cycles” to
        see which tasks form it.
      </p>

      <p v-else-if="state === 'empty'" class="py-4 text-sm text-ink-muted">
        The graph has no tasks, so there is no path to draw.
      </p>

      <div v-else-if="state === 'error'" class="flex flex-wrap items-center gap-3 py-3 text-sm">
        <UiIcon name="bad" :size="18" class="text-bad" />
        <span class="text-ink-muted">The critical path could not be loaded: {{ error }}</span>
        <UiButton size="sm" variant="ghost" @click="emit('retry')">Try again</UiButton>
      </div>

      <div v-else class="relative h-[6.5rem]" :style="{ width: `${drawWidth}px` }">
        <div
          class="absolute top-[2.75rem] h-2.5 rounded-full bg-route"
          :style="{ left: `${PAD}px`, width: `${Math.max(finishX - PAD, 0)}px` }"
        />
        <span
          class="absolute top-[2.4rem] h-[1.15rem] w-1 rounded-full bg-ink"
          :style="{ left: `${finishX - 2}px` }"
          aria-hidden="true"
        />
        <ol class="contents">
          <li v-for="station in stations" :key="station.id" class="contents">
            <button
              type="button"
              class="group absolute top-[2.35rem] grid size-6 -translate-x-1/2 place-items-center rounded-full outline-offset-2"
              :style="{ left: `${station.x}px` }"
              :title="`${station.id}: starts at ${formatDecimal(station.start)}, finishes at ${formatDecimal(station.finish)}`"
              :aria-label="`${station.id}, starts at ${formatDecimal(station.start)}, finishes at ${formatDecimal(station.finish)}`"
              :aria-pressed="selected === station.id"
              @click="emit('select', station.id)"
            >
              <span
                class="size-[1.15rem] rounded-full border-[3px] border-signage transition-transform duration-150 ease-(--ease-out) group-hover:scale-125"
                :class="selected === station.id ? 'bg-route ring-2 ring-ink' : 'bg-ink'"
              />
            </button>
            <span
              v-if="station.label"
              class="pointer-events-none absolute text-xs leading-4 whitespace-nowrap"
              :class="station.label.row === 0 ? 'top-0' : 'top-[4.1rem]'"
              :style="{ left: `${station.label.left}px` }"
              aria-hidden="true"
            >
              <span
                class="block font-semibold"
                :class="selected === station.id ? 'text-route' : 'text-ink'"
              >
                {{ station.id }}
              </span>
              <span class="tabular block text-ink-faint">{{ formatDecimal(station.start) }}</span>
            </span>
          </li>
        </ol>
      </div>
    </div>
    <p v-if="state === 'ready' && unlabelled > 0" class="text-xs text-ink-faint">
      {{
        unlabelled === 1
          ? '1 station is too close to its neighbours to label; hover or focus it to read it.'
          : `${formatCount(unlabelled)} stations are too close to label; hover or focus one to read it.`
      }}
    </p>
  </section>
</template>
