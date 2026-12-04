<script setup lang="ts">
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { ELEVEN_PALETTES, useElevenStore, type ElevenPalettePreset } from '@/stores/avatar.eleven';
import PanelSection from '@/components/ui/PanelSection.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import BaseColorPicker from '@/components/ui/BaseColorPicker.vue';

const { t } = useI18n();
const elevenStore = useElevenStore();
const { state } = storeToRefs(elevenStore);

const paletteOptions = computed(() =>
  ELEVEN_PALETTES.map((value) => ({ label: t(`elevenAvatar.palettes.${value}`), value })),
);
</script>

<template>
  <PanelSection :title="t('elevenAvatar.look')" icon="ph:swatches-duotone" collapsible>
    <p class="section-desc">{{ t('elevenAvatar.lookDesc') }}</p>
    <BaseSelect
      :label="t('elevenAvatar.palette')"
      :options="paletteOptions"
      :model-value="state.palettePreset"
      @update:model-value="elevenStore.applyPalettePreset($event as ElevenPalettePreset)"
    />
    <div class="color-grid">
      <BaseColorPicker :label="t('elevenAvatar.darker')" v-model="state.colors[0]" />
      <BaseColorPicker :label="t('elevenAvatar.lighter')" v-model="state.colors[1]" />
    </div>
    <BaseSlider
      :label="t('elevenAvatar.fill')"
      :min="0.2"
      :max="1"
      :step="0.01"
      v-model="state.fill"
    />
  </PanelSection>
</template>

<style scoped>
@import '@/styles/avatar-settings.css';

.section-desc {
  font-size: 11px;
  color: var(--text-muted);
  margin: 0 0 12px 0;
  line-height: 1.4;
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin: 10px 0;
}
</style>
