<script setup lang="ts">
/** 拒绝理由：自己写，或点一个常用的再改；单条和批量拒绝共用。 */
defineProps<{ id: string; disabled?: boolean }>();
const reason = defineModel<string>({ required: true });

const REASONS = ["资料不完整，请补齐后重新申请", "不是本群的班级或学院", "请写明班级和姓名后重新申请"];
</script>

<template>
  <label :for="id">拒绝理由（申请人可见；留空时自动说明原因）</label>
  <input
    :id="id"
    v-model="reason"
    type="text"
    maxlength="120"
    :disabled="disabled"
    placeholder="可自行填写，或选择下方的常用理由"
  />
  <div class="chips">
    <button
      v-for="text in REASONS"
      :key="text"
      type="button"
      class="chip pick"
      :disabled="disabled"
      @click="reason = text"
    >
      {{ text }}
    </button>
  </div>
</template>
