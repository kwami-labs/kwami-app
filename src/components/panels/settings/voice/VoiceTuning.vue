<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useKwami } from '@/composables/useKwami';
import { useVoiceStore } from '@/stores/voice';
import { sendRawConfigUpdate } from '@/lib/agentConfigUpdate';
import { CARTESIA_EMOTIONS, TUNING_DEFAULTS, tunableBy, type VoiceTuning } from '@/lib/voiceTuning';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';
import BaseToggle from '@/components/ui/BaseToggle.vue';

const voiceStore = useVoiceStore();
const { kwami, isConnected } = useKwami();
const { t } = useI18n();

const provider = computed(() => tunableBy(voiceStore.tts));
const eleven = computed(() => ({
  ...TUNING_DEFAULTS.elevenlabs,
  ...voiceStore.tts.tuning?.elevenlabs,
}));
const cartesia = computed(() => ({
  ...TUNING_DEFAULTS.cartesia,
  ...voiceStore.tts.tuning?.cartesia,
}));
const touched = computed(() => Boolean(provider.value && voiceStore.tts.tuning?.[provider.value]));

let timer: ReturnType<typeof setTimeout> | undefined;
function save(tuning: VoiceTuning) {
  voiceStore.updateTTS({ tuning });
  // A slider moves in many steps, and ElevenLabs opens a new connection for each.
  clearTimeout(timer);
  timer = setTimeout(send, 300);
}
function send() {
  timer = undefined;
  if (isConnected.value && kwami.value)
    sendRawConfigUpdate(kwami.value, 'voice', { tts_tuning: voiceStore.tts.tuning ?? {} });
}
onBeforeUnmount(() => {
  if (!timer) return;
  clearTimeout(timer);
  send();
});

const setEleven = (patch: Partial<VoiceTuning['elevenlabs']>) =>
  save({ ...voiceStore.tts.tuning, elevenlabs: { ...eleven.value, ...patch } });
const setCartesia = (patch: Partial<VoiceTuning['cartesia']>) =>
  save({ ...voiceStore.tts.tuning, cartesia: { ...cartesia.value, ...patch } });
function reset() {
  const { [provider.value!]: _, ...others } = voiceStore.tts.tuning ?? {};
  save(others);
}

const emotions = computed(() =>
  CARTESIA_EMOTIONS.map((value) => ({ value, label: t(`voice.emotions.${value}`) })),
);
</script>

<template>
  <div v-if="provider" class="voice-tuning">
    <template v-if="provider === 'elevenlabs'">
      <BaseSlider
        v-for="key in ['stability', 'similarity_boost', 'style'] as const"
        :key="key"
        :label="t(`voice.tuning.${key}`)"
        :description="t(`voice.tuning.${key}_hint`)"
        :min="0"
        :max="1"
        :step="0.05"
        :model-value="eleven[key]"
        @update:model-value="setEleven({ [key]: $event })"
      />
      <BaseToggle
        :label="t('voice.tuning.use_speaker_boost')"
        :description="t('voice.tuning.use_speaker_boost_hint')"
        :model-value="eleven.use_speaker_boost"
        @update:model-value="setEleven({ use_speaker_boost: $event })"
      />
    </template>
    <template v-else>
      <BaseSelect
        :label="t('voice.tuning.emotion')"
        icon="ph:smiley-duotone"
        :options="emotions"
        :model-value="cartesia.emotion"
        @update:model-value="setCartesia({ emotion: $event })"
      />
      <BaseSlider
        :label="t('voice.tuning.volume')"
        :min="0.5"
        :max="2"
        :step="0.1"
        :model-value="cartesia.volume"
        @update:model-value="setCartesia({ volume: $event })"
      />
    </template>
    <BaseButton v-if="touched" size="sm" variant="secondary" @click="reset">
      {{ t('voice.tuning.reset') }}
    </BaseButton>
  </div>
</template>

<style scoped>
.voice-tuning {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
