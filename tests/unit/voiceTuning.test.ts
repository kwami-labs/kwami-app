/** A voice's fine settings: kept per provider, sent to a call, and taken away again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import { i18n, setLocale } from '@/i18n';
import { engineSwitchFields } from '@/lib/agentConfigUpdate';
import { tunableBy } from '@/lib/voiceTuning';
import { useVoiceStore } from '@/stores/voice';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';

const sendConfigUpdate = vi.hoisted(() => vi.fn());
vi.mock('@/composables/useKwami', () => ({
  useKwami: () => ({
    kwami: ref({ agent: { getPipeline: () => ({ sendConfigUpdate }) } }),
    isConnected: ref(true),
  }),
}));
import VoiceTuning from '@/components/panels/settings/voice/VoiceTuning.vue';

beforeEach(() => {
  vi.useFakeTimers();
  sendConfigUpdate.mockClear();
  setLocale('en');
  setActivePinia(createPinia());
});
afterEach(() => vi.useRealTimers());

const panel = () => mount(VoiceTuning, { global: { plugins: [i18n] } });

describe('fine voice settings', () => {
  it('are offered only where the voice takes them', () => {
    expect(tunableBy({ provider: 'elevenlabs', model: 'eleven_flash_v2_5' })).toBe('elevenlabs');
    expect(tunableBy({ provider: 'cartesia', model: 'sonic-3.5' })).toBe('cartesia');
    expect(tunableBy({ provider: 'cartesia', model: 'sonic-2' })).toBeNull();
    expect(tunableBy({ provider: 'gemini', model: 'x' })).toBeNull();
  });

  it('reach the call once the slider rests, and go back to the voice its own way', async () => {
    const store = useVoiceStore();
    store.updateTTS({ provider: 'cartesia', model: 'sonic-3' });
    const view = panel();
    expect(view.find('button.btn, .base-button').exists()).toBe(false);

    view.findComponent(BaseSelect).vm.$emit('update:modelValue', 'calm');
    view.findComponent(BaseSlider).vm.$emit('update:modelValue', 1.2);
    view.findComponent(BaseSlider).vm.$emit('update:modelValue', 1.4);
    expect(sendConfigUpdate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    const tuning = { cartesia: { emotion: 'calm', volume: 1.4 } };
    expect(sendConfigUpdate.mock.calls).toEqual([['voice', { tts_tuning: tuning }]]);
    expect(engineSwitchFields(store)).toMatchObject({ tts_tuning: tuning });

    await view.vm.$nextTick();
    await view.findAll('button').at(-1)!.trigger('click');
    // Closed before the wait is over: it still goes.
    view.unmount();
    expect(sendConfigUpdate).toHaveBeenLastCalledWith('voice', { tts_tuning: {} });
    vi.advanceTimersByTime(300);
    expect(sendConfigUpdate).toHaveBeenCalledTimes(2);
  });

  it("keep each provider's own, through a save as well", () => {
    const store = useVoiceStore();
    store.updateTTS({ provider: 'elevenlabs', model: 'eleven_flash_v2_5' });
    panel().findAllComponents(BaseSlider)[0].vm.$emit('update:modelValue', 0.3);
    store.updateTTS({ provider: 'cartesia', model: 'sonic-3' });
    panel().findComponent(BaseSelect).vm.$emit('update:modelValue', 'happy');

    const saved = JSON.parse(JSON.stringify(store.getSnapshot()));
    setActivePinia(createPinia());
    useVoiceStore().applySnapshot(saved);
    expect(useVoiceStore().tts.tuning).toEqual({
      elevenlabs: { stability: 0.3, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
      cartesia: { emotion: 'happy', volume: 1 },
    });
  });
});
