import { beforeEach, describe, expect, it, vi } from 'vitest';

// tests/setup.ts replaces the whole package with `Kwami`. Eleven's palettes are real data from
// the SDK, so keep its exports and stub only the runtime class.
vi.mock('kwami', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { Kwami } = await import('../mocks/kwami');
  return { ...actual, Kwami };
});
import { createPinia, setActivePinia } from 'pinia';
import { elevenPalettePresets } from 'kwami';
import { getElevenPresets } from '@/presets/avatar/avatar-presets';
import { useAvatarStore } from '@/stores/avatar';
import { ELEVEN_PALETTES, useElevenStore } from '@/stores/avatar.eleven';
import { randomizeAvatarPanel } from '@/composables/avatar/randomizeAvatarPanel';

const HEX = /^#[0-9a-f]{6}$/i;

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
});

describe('Eleven, the ElevenLabs orb', () => {
  it('offers one preset per SDK palette, each bringing its colours', () => {
    const presets = getElevenPresets();
    expect(presets.map((p) => p.eleven?.palettePreset)).toEqual(ELEVEN_PALETTES);
    const sunset = presets.find((p) => p.id === 'eleven-sunset')!;
    expect(useAvatarStore().applyPreset(sunset.id)).toBe(true);
    expect(useAvatarStore().rendererType).toBe('eleven');
    expect(useElevenStore().state.colors).toEqual(elevenPalettePresets.sunset);
  });

  it('keeps only valid colours and a sane size from a saved look', () => {
    const eleven = useElevenStore();
    eleven.importState({ colors: ['#123456', 'red'] as never, fill: 9 });
    expect(eleven.state.colors).toEqual(elevenPalettePresets.eleven);
    expect(eleven.state.fill).toBe(1);
    eleven.importState({ palettePreset: 'nope' as never, colors: ['#112233', '#445566'] });
    expect(eleven.state.palettePreset).toBe('eleven');
    expect(eleven.state.colors).toEqual(['#112233', '#445566']);
  });

  it('is saved and restored with the avatar', () => {
    const avatar = useAvatarStore();
    avatar.setRendererType('eleven');
    useElevenStore().applyPalettePreset('mint');
    avatar.saveSettings();

    setActivePinia(createPinia());
    useAvatarStore().loadSettings();
    expect(useAvatarStore().rendererType).toBe('eleven');
    expect(useElevenStore().state.colors).toEqual(elevenPalettePresets.mint);
  });

  it('randomizes into colours the shader can parse', () => {
    useAvatarStore().setRendererType('eleven');
    const applyEleven = vi.fn();
    for (let i = 0; i < 10; i++) {
      randomizeAvatarPanel({
        applyBlob: () => {},
        applyBlackHole: () => {},
        applyParticles: () => {},
        applyEyeIris: () => {},
        applyEleven,
      });
      for (const color of useElevenStore().state.colors) expect(color).toMatch(HEX);
    }
    expect(applyEleven).toHaveBeenCalledTimes(10);
  });
});
