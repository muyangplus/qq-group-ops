<script lang="ts">
/** 导航与按钮用的线条图标（24×24，描边）；只收用得到的几个，不引图标库。 */
const ICONS = {
  home: "M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-6h4v6",
  join: "M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21c0-4 3-7 7-7 1.4 0 2.7.4 3.8 1M15.5 18.5l2 2 4-4.5",
  appeal: "M4 5h16v11H11l-4 4v-4H4ZM12 8v3.5M12 13.6v.1",
  punish: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.8 5.8l12.4 12.4",
  blacklist: "M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 21c0-4 3-7 7-7 1.3 0 2.4.3 3.5.8M16 16l5 5M21 16l-5 5",
  activity: "M4 6h16v14H4ZM4 10.5h16M8.5 3.5V8M15.5 3.5V8M9 15l2 2 4-4",
  announce: "M4 10v5h3l8 4V6l-8 4ZM18.5 10a4 4 0 0 1 0 5",
  rules: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  reports: "M4 20h16M7 20v-7M12 20V5M17 20v-10",
  audit: "M6 3h9l4 4v14H6ZM14 3v5h5M9 13h7M9 17h5",
  status: "M3 12h4l3-7 4 14 3-7h4",
  notify: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4ZM10 21h4",
  deliveries: "M21 4 3 11l7 3 3 7ZM10 14l5-5",
  settings: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1",
  aliases: "M4 4h8l8 8-8 8-8-8ZM8.5 8.5h.1",
  permissions: "M8 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12h9v4M17 12v3",
  identities: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6 6 18",
  more: "M6 12h.1M12 12h.1M18 12h.1",
  chevron: "M9 6l6 6-6 6",
} as const;

export type IconName = keyof typeof ICONS;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path :d="ICONS[name]" />
  </svg>
</template>
