import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { elevenPalettePresets, randomElevenColors } from 'kwami';
import type { ElevenColors, ElevenPalettePreset } from 'kwami';

export type { ElevenColors, ElevenPalettePreset };

export const ELEVEN_PALETTES = Object.keys(elevenPalettePresets) as ElevenPalettePreset[];

/** Eleven, the ElevenLabs orb: a pair of colours and how much of the view it fills. */
export interface ElevenState {
  palettePreset: ElevenPalettePreset;
  colors: ElevenColors;
  fill: number;
}

export function getDefaultElevenState(): ElevenState {
  return { palettePreset: 'eleven', colors: [...elevenPalettePresets.eleven], fill: 0.66 };
}

export const useElevenStore = defineStore('eleven', () => {
  const state = reactive<ElevenState>(getDefaultElevenState());

  function resetAll() {
    Object.assign(state, getDefaultElevenState());
  }

  function exportState(): ElevenState {
    return JSON.parse(JSON.stringify(state)) as ElevenState;
  }

  function importState(next: Partial<ElevenState>) {
    if (!next || typeof next !== 'object') return;
    if (next.palettePreset && next.palettePreset in elevenPalettePresets) {
      state.palettePreset = next.palettePreset;
    }
    const colors = next.colors;
    if (
      Array.isArray(colors) &&
      colors.length === 2 &&
      colors.every((c) => /^#[0-9a-f]{6}$/i.test(c))
    ) {
      state.colors = [colors[0], colors[1]];
    }
    if (typeof next.fill === 'number' && Number.isFinite(next.fill)) {
      state.fill = Math.min(1, Math.max(0.2, next.fill));
    }
  }

  function applyPalettePreset(preset: ElevenPalettePreset) {
    state.palettePreset = preset;
    state.colors = [...elevenPalettePresets[preset]];
  }

  /** Half the time another template, half a pair of its own. */
  function randomizeAll() {
    if (Math.random() < 0.5) {
      const others = ELEVEN_PALETTES.filter((p) => p !== state.palettePreset);
      applyPalettePreset(others[Math.floor(Math.random() * others.length)] ?? 'eleven');
    } else {
      state.colors = randomElevenColors();
    }
  }

  function syncFromKwami(renderer: { getConfig: () => Partial<ElevenState> }) {
    importState(renderer.getConfig());
  }

  return {
    state,
    resetAll,
    exportState,
    importState,
    applyPalettePreset,
    randomizeAll,
    syncFromKwami,
  };
});
