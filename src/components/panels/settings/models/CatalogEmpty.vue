<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import BaseButton from '@/components/ui/BaseButton.vue';

/**
 * A catalogue with nothing to show: because there is nothing, or because it could not
 * be loaded, which used to look the same and gave no way to try again.
 */
defineProps<{ icon: string; text: string; failed: boolean }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <div class="empty-state" :role="failed ? 'alert' : undefined">
    <iconify-icon :icon="failed ? 'ph:cloud-slash-duotone' : icon"></iconify-icon>
    <span>{{ text }}</span>
    <BaseButton v-if="failed" size="sm" @click="emit('retry')">
      {{ t('modelTabs.retry') }}
    </BaseButton>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 40px 20px;
  color: var(--text-muted);
  font-size: 13px;
}
.empty-state iconify-icon {
  font-size: 32px;
}
</style>
