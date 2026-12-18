<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useVoiceStore } from '@/stores/voice';
import { useKwami } from '@/composables/useKwami';
import { storeToRefs } from 'pinia';
import type { STTConfig as LibSTTConfig } from 'kwami';
import BasePanel from '@/components/ui/BasePanel.vue';
import PanelSection from '@/components/ui/PanelSection.vue';
import { panelIcons } from '@/constants/panel-icons';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';
import ModelVoicePicker from '../models/ModelVoicePicker.vue';
import VoicePersonas from './VoicePersonas.vue';
import VoiceThinking from './VoiceThinking.vue';
import VoiceTuning from './VoiceTuning.vue';
import { voiceLock } from '@/lib/voicePersonas';
import { speedRange } from '@/lib/voiceCatalog';
import { useLanguagesApi } from '@/composables/useLanguagesApi';
import { LOCALE_ENDONYMS } from '@/i18n';

const voiceStore = useVoiceStore();
const { t, locale } = useI18n();
const { pipelineMode, stt, tts, realtime } = storeToRefs(voiceStore);

/** Set while a character voice is in use: the agent then keeps to it. */
const lock = computed(() => voiceLock(pipelineMode.value, realtime.value, tts.value));
const { kwami, isConnected } = useKwami();
const panelIcon = panelIcons.voice ?? 'mdi:account-voice';

// -- the language spoken -------------------------------------------------------------

const { fetchSTTLanguagesByProvider, fetchAllLanguages } = useLanguagesApi();
/** The codes the engine that listens takes; what the app itself speaks if unknown. */
const languages = ref<string[]>([]);
watch(
  () => stt.value.provider,
  async (provider) => {
    const own = (await fetchSTTLanguagesByProvider(provider))?.languages ?? [];
    // "multi" (it detects the language) only where that engine says it can.
    const listed = own.length
      ? own
      : ((await fetchAllLanguages())?.languages ?? []).filter((l) => l.code !== 'multi');
    if (provider !== stt.value.provider) return;
    languages.value = listed.length ? listed.map((l) => l.code) : Object.keys(LOCALE_ENDONYMS);
  },
  { immediate: true },
);
function languageName(code: string): string {
  if (code === 'multi') return t('voice.languageAuto');
  try {
    return new Intl.DisplayNames([locale.value], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
const languageOptions = computed(() =>
  // The one in use always shows, even if this engine does not list it.
  [...new Set([...languages.value, stt.value.language])]
    .map((value) => ({ value, label: languageName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label)),
);
const language = computed({
  get: () => stt.value.language,
  set: (value) => {
    voiceStore.updateSTT({ language: value });
    if (isConnected.value) kwami.value?.agent.updateSttLive({ ...stt.value } as LibSTTConfig);
  },
});

// -- speed ---------------------------------------------------------------------------

/** The speeds this voice takes, or null when there is none to set. */
const speeds = computed(() => (pipelineMode.value === 'realtime' ? null : speedRange(tts.value)));
const speed = computed({
  get: () => {
    const [low, high] = speeds.value ?? [1, 1];
    return Math.min(Math.max(tts.value.speed, low), high);
  },
  set: (value) => voiceStore.updateTTS({ speed: value }),
});

// Watch TTS speed changes for live updates
watch(
  () => tts.value.speed,
  (newSpeed) => {
    if (isConnected.value && kwami.value && pipelineMode.value !== 'realtime') {
      const agent = kwami.value.agent;
      if (agent && 'updateTtsLive' in agent && typeof agent.updateTtsLive === 'function') {
        agent.updateTtsLive({
          voice: tts.value.voice,
          speed: newSpeed,
        });
      }
    }
  },
);
</script>

<template>
  <BasePanel :icon="panelIcon" :title="t('voice.title')">
    <!-- Who hears, who thinks, who speaks -->
    <PanelSection :title="t('mind.callTitle')" icon="ph:flow-arrow-duotone">
      <VoiceThinking />
    </PanelSection>

    <!-- Live hears any language by itself: there is none to set. -->
    <PanelSection v-if="pipelineMode !== 'realtime'">
      <div class="settings-form">
        <BaseSelect
          v-model="language"
          :label="t('voice.spokenLanguage')"
          icon="ph:translate-duotone"
          :options="languageOptions"
        />
        <p class="setting-hint">{{ t('voice.spokenLanguageHint') }}</p>
      </div>
    </PanelSection>

    <!-- Character voices: Jarvis and Friday -->
    <PanelSection :title="t('voicePersonas.title')" icon="ph:mask-happy-duotone" collapsible>
      <VoicePersonas />
    </PanelSection>

    <!-- Every voice of the model that speaks, whatever the character says. -->
    <PanelSection>
      <div v-if="lock" class="locked-note">
        <iconify-icon icon="ph:lock-simple-duotone"></iconify-icon>
        <p>
          {{
            t('voicePersonas.locked', { name: lock.persona?.name ?? t('voicePersonas.yourVoice') })
          }}
        </p>
      </div>
      <ModelVoicePicker :kind="pipelineMode === 'realtime' ? 'realtime' : 'tts'" />
    </PanelSection>

    <!-- Only for a voice that takes a speed -->
    <PanelSection v-if="speeds" :title="t('voice.voiceSettings')" icon="ph:sliders-duotone">
      <div class="settings-form">
        <BaseSlider
          :label="t('voice.speed')"
          :min="speeds[0]"
          :max="speeds[1]"
          :step="0.1"
          v-model="speed"
        />
        <p class="setting-hint">
          {{ t('voice.speedHint', { min: speeds[0], max: speeds[1] }) }}
        </p>
        <VoiceTuning />
      </div>
    </PanelSection>
  </BasePanel>
</template>

<style scoped>
.locked-note {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  border: 1px solid var(--surface-2);
}
.locked-note iconify-icon {
  font-size: 18px;
  color: var(--accent-primary);
  flex-shrink: 0;
}
.locked-note p {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-secondary);
}
.settings-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.setting-hint {
  margin: 0;
  font-size: 11px;
  color: var(--text-tertiary);
  line-height: 1.4;
}
</style>
