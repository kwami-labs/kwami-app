<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { panelIcons } from '@/constants/panel-icons';
import { useKwami } from '@/composables/useKwami';
import { useVoiceStore } from '@/stores/voice';
import { usesLiveModel } from '@/lib/voiceEngines';
import { storeToRefs } from 'pinia';
import PanelSection from '@/components/ui/PanelSection.vue';
import BaseToggle from '@/components/ui/BaseToggle.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import PanelHeaderControls from '@/components/ui/PanelHeaderControls.vue';

const { kwami, isConnected } = useKwami();
const { t } = useI18n();
const voiceStore = useVoiceStore();
const { enhancementsState, pipelineMode } = storeToRefs(voiceStore);

// Reactive references backed by store (persist across panel switches)
const turnDetection = enhancementsState.value.turnDetection;
const interruptions = enhancementsState.value.interruptions;
const noiseCancellation = enhancementsState.value.noiseCancellation;
const vad = enhancementsState.value.vad;
const audioProcessing = enhancementsState.value.audioProcessing;
const performance = enhancementsState.value.performance;

// Restore from kwami agent config on first mount
onMounted(() => {
  if (enhancementsState.value.initialized || !kwami.value) return;

  try {
    const livekitVoice = kwami.value.agent.getConfig().livekit?.voice;
    if (livekitVoice?.enhancements) {
      // thinkingSound is read by the agent but not yet typed in the SDK.
      const e = livekitVoice.enhancements as typeof livekitVoice.enhancements & {
        thinkingSound?: boolean;
      };
      if (e.turnDetection) {
        turnDetection.enabled = e.turnDetection.enabled ?? turnDetection.enabled;
        // "manual" is no longer offered: nothing commits the user's turns.
        const savedMode = e.turnDetection.mode as string | undefined;
        turnDetection.mode =
          savedMode && savedMode !== 'manual'
            ? (savedMode as typeof turnDetection.mode)
            : turnDetection.mode;
        turnDetection.minEndpointingDelay =
          e.turnDetection.minEndpointingDelay ?? turnDetection.minEndpointingDelay;
        turnDetection.maxEndpointingDelay =
          e.turnDetection.maxEndpointingDelay ?? turnDetection.maxEndpointingDelay;
        interruptions.enabled = e.turnDetection.allowInterruptions ?? interruptions.enabled;
        interruptions.minDuration =
          e.turnDetection.minInterruptionDuration ?? interruptions.minDuration;
        interruptions.minWords = e.turnDetection.minInterruptionWords ?? interruptions.minWords;
      }
      if (e.noiseCancellation) {
        noiseCancellation.enabled = e.noiseCancellation.enabled ?? noiseCancellation.enabled;
        noiseCancellation.mode =
          (e.noiseCancellation.mode as typeof noiseCancellation.mode) ?? noiseCancellation.mode;
      }
      if (e.echoCancellation !== undefined) audioProcessing.echoCancellation = e.echoCancellation;
      if (e.autoGainControl !== undefined) audioProcessing.autoGainControl = e.autoGainControl;
      if (e.preemptiveGeneration !== undefined)
        performance.preemptiveGeneration = e.preemptiveGeneration;
      if (e.thinkingSound !== undefined) performance.thinkingSound = e.thinkingSound;
    }
    if (livekitVoice?.vad) {
      const v = livekitVoice.vad;
      vad.provider = v.provider ?? vad.provider;
      vad.threshold = v.threshold ?? vad.threshold;
      vad.minSpeech = v.minSpeechDuration ?? vad.minSpeech;
      vad.minSilence = v.minSilenceDuration ?? vad.minSilence;
    }
  } catch (e) {
    console.warn('Failed to restore enhancements from kwami:', e);
  }

  enhancementsState.value.initialized = true;
});

const vocabularyText = computed(() => enhancementsState.value.vocabulary.join(', '));
function setVocabulary(text: string) {
  const words = text
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);
  enhancementsState.value.vocabulary = [...new Set(words)];
}

function applySettings() {
  if (!kwami.value) return;
  const agent = kwami.value.agent;
  const config = voiceStore.listeningConfig;

  // The SDK's copy, then a running call at once.
  agent.updateConfig({
    livekit: {
      ...agent.getConfig().livekit,
      voice: { ...agent.getConfig().livekit?.voice, ...config },
    },
  });
  if (isConnected.value) agent.syncConfigToBackend('voice', config);
}

// =============================================================================
// Live Update Watchers - Apply settings automatically when values change
// =============================================================================

// Debounce helper to avoid too many updates
let applyTimeout: ReturnType<typeof setTimeout> | null = null;
function debouncedApply() {
  if (applyTimeout) clearTimeout(applyTimeout);
  applyTimeout = setTimeout(() => {
    applySettings();
  }, 300);
}

// Watch all enhancement settings for changes
watch(() => turnDetection.enabled, debouncedApply);
watch(() => turnDetection.mode, debouncedApply);
watch(() => turnDetection.minEndpointingDelay, debouncedApply);
watch(() => turnDetection.maxEndpointingDelay, debouncedApply);
watch(() => enhancementsState.value.vocabulary, debouncedApply);

watch(() => interruptions.enabled, debouncedApply);
watch(() => interruptions.minDuration, debouncedApply);
watch(() => interruptions.minWords, debouncedApply);

watch(() => noiseCancellation.enabled, debouncedApply);
watch(() => noiseCancellation.mode, debouncedApply);

watch(() => vad.provider, debouncedApply);
watch(() => vad.threshold, debouncedApply);
watch(() => vad.minSpeech, debouncedApply);
watch(() => vad.minSilence, debouncedApply);

watch(() => audioProcessing.echoCancellation, debouncedApply);
watch(() => audioProcessing.autoGainControl, debouncedApply);

watch(() => performance.preemptiveGeneration, debouncedApply);
watch(() => performance.thinkingSound, debouncedApply);
</script>

<template>
  <div class="panel-inner">
    <div class="panel-header">
      <iconify-icon :icon="panelIcons.enhancements" class="panel-icon"></iconify-icon>
      <h2>{{ t('enhancements.title') }}</h2>
      <PanelHeaderControls />
    </div>

    <div class="panel-body">
      <!-- Turn Detection -->
      <PanelSection :title="t('enhancements.turnDetection')" icon="ph:chat-circle-dots-duotone">
        <p v-if="usesLiveModel(pipelineMode)" class="note" role="note">
          {{ t('enhancements.liveHint') }}
        </p>
        <div class="row">
          <BaseToggle
            v-model="turnDetection.enabled"
            :label="t('enhancements.enableTurnDetection')"
            :description="t('enhancements.enableTurnDetectionDesc')"
          />
        </div>

        <div class="config-form" v-if="turnDetection.enabled">
          <BaseSelect
            :label="t('enhancements.detectionMode')"
            v-model="turnDetection.mode"
            :options="[
              { label: t('enhancements.modeModel'), value: 'model' },
              { label: t('enhancements.modeVad'), value: 'vad' },
              { label: t('enhancements.modeStt'), value: 'stt' },
            ]"
          />

          <BaseSlider
            :label="t('enhancements.minEndpointDelay')"
            :min="0"
            :max="2"
            :step="0.1"
            v-model="turnDetection.minEndpointingDelay"
          />
          <BaseSlider
            :label="t('enhancements.maxEndpointDelay')"
            :min="1"
            :max="5"
            :step="0.5"
            v-model="turnDetection.maxEndpointingDelay"
          />
        </div>
        <div class="config-form">
          <label class="vocabulary">
            <span class="label">{{ t('mind.vocabulary') }}</span>
            <span class="desc">{{ t('mind.vocabularyHint') }}</span>
            <input
              class="vocabulary-input"
              :value="vocabularyText"
              :placeholder="t('mind.vocabularyPlaceholder')"
              spellcheck="false"
              @change="setVocabulary(($event.target as HTMLInputElement).value)"
            />
          </label>
        </div>
      </PanelSection>

      <!-- Interruptions -->
      <PanelSection :title="t('enhancements.interruptions')" icon="ph:hand-palm-duotone">
        <div class="row">
          <BaseToggle
            v-model="interruptions.enabled"
            :label="t('enhancements.allowInterruptions')"
            :description="t('enhancements.allowInterruptionsDesc')"
          />
        </div>
        <div class="config-form" v-if="interruptions.enabled">
          <BaseSlider
            :label="t('enhancements.minInterruptionDuration')"
            :min="0.1"
            :max="1.5"
            :step="0.1"
            v-model="interruptions.minDuration"
          />
          <BaseSlider
            :label="t('enhancements.minInterruptionWords')"
            :min="0"
            :max="5"
            :step="1"
            v-model="interruptions.minWords"
          />
        </div>
      </PanelSection>

      <!-- Noise Cancellation -->
      <PanelSection :title="t('enhancements.noiseCancellation')" icon="ph:speaker-x-duotone">
        <div class="row">
          <BaseToggle
            v-model="noiseCancellation.enabled"
            :label="t('enhancements.enableNoiseCancellation')"
            :description="t('enhancements.enableNoiseCancellationDesc')"
          />
        </div>
        <div class="config-form" v-if="noiseCancellation.enabled">
          <BaseSelect
            :label="t('enhancements.mode')"
            v-model="noiseCancellation.mode"
            :options="[
              { label: t('enhancements.modeBvc'), value: 'bvc' },
              { label: t('enhancements.modeKrisp'), value: 'krisp' },
              { label: t('enhancements.modeDefault'), value: 'default' },
            ]"
          />
        </div>
        <p class="note">{{ t('enhancements.nextCall') }}</p>
      </PanelSection>

      <!-- VAD Settings -->
      <PanelSection :title="t('enhancements.vad')" icon="ph:waveform-duotone">
        <div class="config-form">
          <BaseSelect
            :label="t('enhancements.provider')"
            v-model="vad.provider"
            :options="[{ label: 'Silero', value: 'silero' }]"
          />
          <BaseSlider
            :label="t('enhancements.speechThreshold')"
            :min="0"
            :max="1"
            :step="0.05"
            v-model="vad.threshold"
          />
          <BaseSlider
            :label="t('enhancements.minSpeechDuration')"
            :min="0"
            :max="0.5"
            :step="0.05"
            v-model="vad.minSpeech"
          />
          <BaseSlider
            :label="t('enhancements.minSilenceDuration')"
            :min="0.1"
            :max="1"
            :step="0.1"
            v-model="vad.minSilence"
          />
        </div>
      </PanelSection>

      <!-- Audio Enhancements -->
      <PanelSection :title="t('enhancements.audioProcessing')" icon="ph:speaker-high-duotone">
        <div class="row">
          <BaseToggle
            v-model="audioProcessing.echoCancellation"
            :label="t('enhancements.echoCancellation')"
            :description="t('enhancements.echoCancellationDesc')"
          />
        </div>
        <div class="row">
          <BaseToggle
            v-model="audioProcessing.autoGainControl"
            :label="t('enhancements.autoGainControl')"
            :description="t('enhancements.autoGainControlDesc')"
          />
        </div>
        <p class="note">{{ t('enhancements.nextCall') }}</p>
      </PanelSection>

      <!-- Performance -->
      <PanelSection :title="t('enhancements.performance')" icon="ph:lightning-duotone">
        <div class="row">
          <BaseToggle
            v-model="performance.preemptiveGeneration"
            :label="t('enhancements.preemptiveGeneration')"
            :description="t('enhancements.preemptiveGenerationDesc')"
          />
        </div>
        <div class="row">
          <BaseToggle
            v-model="performance.thinkingSound"
            :label="t('enhancements.thinkingSound')"
            :description="t('enhancements.thinkingSoundDesc')"
          />
        </div>
      </PanelSection>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px;
  background: var(--surface-1);
  border-radius: 10px;
  margin-bottom: 12px;
}
.note {
  margin: 0 0 12px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-tertiary);
}
.label {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}
.desc {
  font-size: 11px;
  color: var(--text-tertiary);
}
.config-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
  background: var(--surface-0);
  padding: 12px;
  border-radius: 8px;
}

.vocabulary {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.vocabulary-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  font-size: 12px;
  color: var(--text-primary);
  background: var(--surface-2);
  border: 1px solid var(--surface-2);
  border-radius: 6px;
}
</style>
