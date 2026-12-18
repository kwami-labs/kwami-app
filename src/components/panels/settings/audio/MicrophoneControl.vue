<script setup lang="ts">
import { onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAvatarMic } from '@/composables/avatar/useAvatarMic';
import PanelSection from '@/components/ui/PanelSection.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const { t } = useI18n();
const { micActive, micRefused, startMic, stopMic } = useAvatarMic();
// A test started here ends with the panel. One a click on the avatar started does not.
let startedHere = false;

async function toggleMic() {
  if (micActive.value) {
    startedHere = false;
    stopMic();
    return;
  }
  startedHere = true;
  await startMic();
  // Closed while the browser was still asking.
  if (!startedHere) stopMic();
  else startedHere = micActive.value;
}

onUnmounted(() => {
  if (startedHere) stopMic();
  startedHere = false;
});
</script>

<template>
  <PanelSection :title="t('audioPanel.microphone')">
    <div class="mic-controls">
      <BaseButton
        :variant="micActive ? 'primary' : 'secondary'"
        :icon="micActive ? 'ph:microphone-slash-duotone' : 'ph:microphone-duotone'"
        @click="toggleMic"
      >
        {{ micActive ? t('audioPanel.stopMic') : t('audioPanel.startMic') }}
      </BaseButton>
      <div class="mic-status">
        <span class="status-indicator" :class="{ active: micActive }"></span>
        <span class="status-text">{{
          micActive ? t('audioPanel.active') : t('audioPanel.inactive')
        }}</span>
      </div>
    </div>
    <p v-if="micRefused" class="mic-error" role="alert">{{ t('audioPanel.micRefused') }}</p>
  </PanelSection>
</template>

<style scoped>
.mic-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}

.mic-controls :deep(.base-btn) {
  flex: 1;
}

.mic-status {
  display: flex;
  align-items: center;
  gap: 6px;
}

.mic-error {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--error);
}

.status-indicator {
  width: 8px;
  height: 8px;
  background: var(--text-muted);
  border-radius: 50%;
  transition: all 0.3s ease;
}

.status-indicator.active {
  background: var(--success);
  box-shadow: 0 0 12px var(--success);
  animation: pulse 1.5s infinite;
}

.status-text {
  font-size: 11px;
  color: var(--text-muted);
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
}
</style>
