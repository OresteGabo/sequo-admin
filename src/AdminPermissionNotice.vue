<script setup lang="ts">
import AdminIcon from './AdminIcon.vue'
</script>

<template>
  <p class="permission-notice" role="status">
    <AdminIcon name="lock" :size="16" />
    <span><slot /></span>
  </p>
</template>

<style scoped>
.permission-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-block: 12px;
  padding: 9px 12px;
  border: 1px solid var(--dispatch-line, var(--line-strong));
  border-radius: 6px;
  background: var(--amber-soft);
  color: var(--ink);
  font-size: 13px;
  line-height: 1.5;
}
.permission-notice .admin-icon { margin-block-start: 2px; color: var(--amber); }
</style>
