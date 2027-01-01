<script setup lang="ts">
/** 产品图标：戴帽子的气泡。气泡跟随文字颜色，眼睛是镂空的；改图形时 `index.html` 和 `public/` 里的几份一起改。 */
withDefaults(defineProps<{ size?: number }>(), { size: 26 });
</script>

<template>
  <svg class="brand-glyph" viewBox="72 77 368 368" :width="size" :height="size" aria-hidden="true">
    <path fill="#ffc24b" d="M124 190C124 124 172 88 256 88S388 124 388 190V176H410A18 18 0 0 1 410 212H102A18 18 0 0 1 102 176H124Z" />
    <path
      fill="currentColor"
      fill-rule="evenodd"
      d="M104 232H408V288A84 84 0 0 1 324 372H262L196 430A15 15 0 0 1 171 419V372A84 84 0 0 1 104 288ZM176 284A22 22 0 0 1 220 284V308A22 22 0 0 1 176 308ZM292 284A22 22 0 0 1 336 284V308A22 22 0 0 1 292 308Z"
    />
  </svg>
</template>
