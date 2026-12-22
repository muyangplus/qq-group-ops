<script setup lang="ts">
/**
 * 表格行尾的「详情」折叠区：完整官方长码、内部 id、原文只放在这里（正文只出展示名）。
 * 内容写成 `<dt>` / `<dd>`，排版见 `styles.css` 的 `.detail-list`。
 */
</script>

<template>
  <details>
    <summary>详情</summary>
    <dl class="detail-list">
      <slot />
    </dl>
  </details>
</template>
