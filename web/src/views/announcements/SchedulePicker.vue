<script setup lang="ts">
import { ref, watch } from "vue";

import SegmentTabs from "@/components/SegmentTabs.vue";
import {
  parseSchedule,
  scheduleToCron,
  WEEKDAYS,
  type Schedule,
  type ScheduleKind,
} from "@/views/announcements/schedule";

/** 什么时候发：每天、每周、每月点选，其余的自己写 cron。`v-model` 是 5 段 cron。 */
const cron = defineModel<string>({ required: true });

const KINDS: ReadonlyArray<{ value: ScheduleKind; label: string }> = [
  { value: "daily", label: "每天" },
  { value: "weekly", label: "每周" },
  { value: "monthly", label: "每月" },
  { value: "custom", label: "自己写" },
];

const schedule = ref<Schedule>(parseSchedule(cron.value));
/** 自己刚写出去的值：不用再读回来（没填完时是空串，读回来会把已选的清掉）。 */
let written = cron.value;

watch(cron, (value) => {
  if (value !== written) {
    written = value;
    schedule.value = parseSchedule(value);
  }
});

function write(): void {
  if (schedule.value.kind !== "custom") {
    cron.value = written = scheduleToCron(schedule.value);
  }
}

/** 「自己写」：写到一半恰好是「每天」之类的写法，也不从这一项跳走。 */
function writeRaw(event: Event): void {
  cron.value = written = (event.target as HTMLInputElement).value;
}

function toggleDay(value: number): void {
  const { weekdays } = schedule.value;
  schedule.value.weekdays = weekdays.includes(value)
    ? weekdays.filter((day) => day !== value)
    : [...weekdays, value];
  write();
}
</script>

<template>
  <div class="schedule">
    <SegmentTabs v-model="schedule.kind" :options="KINDS" label="多久发一次" @change="write" />
    <div v-if="schedule.kind === 'weekly'" class="days" role="group" aria-label="星期几">
      <button
        v-for="day in WEEKDAYS"
        :key="day.value"
        type="button"
        class="link square"
        :class="{ on: schedule.weekdays.includes(day.value) }"
        :aria-pressed="schedule.weekdays.includes(day.value)"
        :aria-label="`周${day.label}`"
        @click="toggleDay(day.value)"
      >
        {{ day.label }}
      </button>
    </div>
    <label v-if="schedule.kind === 'monthly'" class="inline">
      每月
      <select v-model.number="schedule.day" aria-label="几号" @change="write">
        <option v-for="day in 31" :key="day" :value="day">{{ day }}</option>
      </select>
      号
    </label>
    <input
      v-if="schedule.kind !== 'custom'"
      id="announcement-time"
      v-model="schedule.time"
      type="time"
      aria-label="几点"
      @input="write"
    />
    <input
      v-else
      id="announcement-cron"
      :value="cron"
      aria-label="时间表（分 时 日 月 周）"
      placeholder="0 9 * * *"
      @input="writeRaw"
    />
  </div>
  <span v-if="schedule.kind === 'custom'" class="muted-text">
    5 段：分 时 日 月 周。<code>0 8,20 * * *</code> 是每天 8 点和 20 点
  </span>
  <span v-else-if="schedule.kind === 'monthly' && schedule.day > 28" class="muted-text">
    没有 {{ schedule.day }} 号的月份不发。
  </span>
</template>

<style scoped>
.schedule {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.days {
  display: flex;
  gap: 4px;
}

.days .on {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--brand);
}

.inline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
