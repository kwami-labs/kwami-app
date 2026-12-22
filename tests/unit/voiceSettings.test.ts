/**
 * The Models, Voice and Enhancements panels: what they keep is what the agent gets.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import type { Kwami } from 'kwami';
import { i18n, setLocale } from '@/i18n';
import { useVoiceStore } from '@/stores/voice';
import { pushPipeline } from '@/lib/agentConfigUpdate';
import {
  MONTHLY_CAP_USD,
  normalizeBrain,
  parseBrainStatus,
  voiceProviderHasKey,
  withConnectedKeys,
} from '@/lib/brain';
import { speedRange } from '@/lib/voiceCatalog';
import { FAST_STT } from '@/lib/voicePersonas';
import BaseInput from '@/components/ui/BaseInput.vue';
import BaseSelect from '@/components/ui/BaseSelect.vue';
import BaseSlider from '@/components/ui/BaseSlider.vue';
import CatalogEmpty from '@/components/panels/settings/models/CatalogEmpty.vue';

beforeEach(() => {
  setLocale('en');
  setActivePinia(createPinia());
});
afterEach(() => setLocale('en'));

describe('the language you speak', () => {
  it("is the app's until one is picked, and then stays", () => {
    const store = useVoiceStore();
    expect(store.stt.language).toBe('en');
    setLocale('es');
    expect(store.stt.language).toBe('es');
    store.updateSTT({ language: 'fr' });
    setLocale('en');
    expect(store.stt.language).toBe('fr');
  });

  it('is the one of a character that has its own', () => {
    const store = useVoiceStore();
    store.soulConfig.language = 'fr-FR';
    expect(store.stt.language).toBe('fr');
  });

  it('survives a change of engine', () => {
    const store = useVoiceStore();
    store.updateSTT({ language: 'fr' });
    store.updateSTT(FAST_STT);
    expect(store.stt.language).toBe('fr');
    expect(store.voiceConfig.stt?.language).toBe('fr');
  });

  it('keeps a saved choice, and moves off the old fixed Spanish', () => {
    const store = useVoiceStore();
    store.applySnapshot({ stt: { ...store.stt, language: 'es' } });
    expect(store.stt.language).toBe('en');
    store.applySnapshot({ stt: { ...store.stt, language: 'de' } });
    expect(store.stt.language).toBe('de');
    store.applySnapshot({
      stt: { ...store.stt, language: 'es' },
      voiceUI: { languageChosen: true },
    });
    expect(store.stt.language).toBe('es');
    const again = store.getSnapshot();
    setActivePinia(createPinia());
    const next = useVoiceStore();
    next.applySnapshot(again);
    expect(next.stt.language).toBe('es');
  });
});

describe('how it listens', () => {
  it('goes with the first message of a call', () => {
    const store = useVoiceStore();
    store.enhancementsState.vad.threshold = 0.7;
    store.enhancementsState.interruptions.enabled = false;
    store.enhancementsState.performance.thinkingSound = true;
    store.enhancementsState.vocabulary = ['Nexow'];
    expect(store.voiceConfig).toMatchObject({
      enhancements: {
        turnDetection: { mode: 'model', allowInterruptions: false },
        noiseCancellation: { enabled: true, mode: 'bvc' },
        thinkingSound: true,
        vocabulary: ['Nexow'],
      },
      vad: { threshold: 0.7, minSpeechDuration: 0.1, minSilenceDuration: 0.3 },
    });
    expect(store.voiceConfig).toMatchObject(store.listeningConfig);
  });
});

describe('pushPipeline', () => {
  function fakeKwami() {
    const sendConfigUpdate = vi.fn();
    const updateConfig = vi.fn();
    const agent = {
      getConfig: () => ({ livekit: { url: 'wss://lk' } }),
      getPipeline: () => ({ sendConfigUpdate }),
      updateConfig,
    };
    return { kwami: { agent } as unknown as Kwami, sendConfigUpdate, updateConfig };
  }

  it('tells a running call who thinks, and keeps it for the next one', () => {
    const store = useVoiceStore();
    store.updateLLM({ provider: 'anthropic', model: 'claude-haiku-4-5' });
    const { kwami, sendConfigUpdate, updateConfig } = fakeKwami();
    pushPipeline(kwami, true, store);
    expect(updateConfig).toHaveBeenCalledWith({
      livekit: { url: 'wss://lk', voice: store.voiceConfig },
    });
    expect(sendConfigUpdate).toHaveBeenCalledWith(
      'pipeline',
      expect.objectContaining({
        pipelineType: store.pipelineMode,
        llm_provider: 'anthropic',
        llm_model: 'claude-haiku-4-5',
        stt_language: 'en',
      }),
    );
  });

  it('sends nothing without a call', () => {
    const { kwami, sendConfigUpdate, updateConfig } = fakeKwami();
    pushPipeline(kwami, false, useVoiceStore());
    expect(updateConfig).toHaveBeenCalled();
    expect(sendConfigUpdate).not.toHaveBeenCalled();
    expect(() => pushPipeline(null, true, useVoiceStore())).not.toThrow();
  });
});

describe('a key connected since the last call', () => {
  it('counts as there, and only for its own provider', () => {
    const status = parseBrainStatus({
      type: 'brain_status',
      voiceProviders: {
        llm: { openai: false, groq: false },
        tts: { openai: false, cartesia: false },
      },
    })!;
    expect(voiceProviderHasKey(status, 'llm', 'openai')).toBe(false);
    const after = withConnectedKeys(status, ['openai']);
    expect(voiceProviderHasKey(after, 'llm', 'openai')).toBe(true);
    expect(voiceProviderHasKey(after, 'tts', 'openai')).toBe(true);
    expect(voiceProviderHasKey(after, 'llm', 'groq')).toBe(false);
    expect(voiceProviderHasKey(after, 'tts', 'cartesia')).toBe(false);
  });
});

describe('limits', () => {
  it('never keeps a budget over the hard cap', () => {
    const kept = (monthlyBudgetUsd: number) =>
      normalizeBrain({ monthlyBudgetUsd }).monthlyBudgetUsd;
    expect(kept(900)).toBe(MONTHLY_CAP_USD);
    expect(kept(40)).toBe(40);
  });

  it('offers a speed only where the voice has one', () => {
    expect(speedRange({ provider: 'cartesia', model: 'sonic-3', voice: 'x' })).toEqual([0.6, 2]);
    expect(speedRange({ provider: 'deepgram', model: 'a', voice: 'aura-2-thalia-en' })).toEqual([
      0.7, 1.5,
    ]);
    expect(speedRange({ provider: 'deepgram', model: 'a', voice: 'aura-asteria-en' })).toBeNull();
    expect(speedRange({ provider: 'gemini', model: 'x', voice: 'Charon' })).toBeNull();
  });
});

describe('controls', () => {
  it('hold a typed slider value to the ends of the track', async () => {
    const wrapper = mount(BaseSlider, {
      props: { modelValue: 1, label: 'Speed', min: 0.5, max: 2, step: 0.1 },
    });
    const type = async (value: string) => {
      await wrapper.find('.slider-value').trigger('click');
      await wrapper.find('.slider-value-input').setValue(value);
      await wrapper.find('.slider-value-input').trigger('keydown', { key: 'Enter' });
      return wrapper.emitted('update:modelValue')!.at(-1);
    };
    expect(await type('9')).toEqual([2]);
    expect(await type('-3')).toEqual([0.5]);
    expect(await type('1.5')).toEqual([1.5]);
  });

  it('are named by their labels', () => {
    const slider = mount(BaseSlider, { props: { modelValue: 1, label: 'Speed' } });
    expect(slider.find('label').attributes('for')).toBe(
      slider.find('input[type="range"]').attributes('id'),
    );
    const input = mount(BaseInput, { props: { modelValue: '', label: 'Name' } });
    expect(input.find('label').attributes('for')).toBe(input.find('input').attributes('id'));
    const bare = mount(BaseInput, { props: { modelValue: '', ariaLabel: 'Search' } });
    expect(bare.find('input').attributes('aria-label')).toBe('Search');
  });

  it('say in a select what it is and what is chosen', () => {
    const wrapper = mount(BaseSelect, {
      props: { modelValue: 'es', label: 'Language', options: [{ value: 'es', label: 'Spanish' }] },
      global: { plugins: [i18n] },
      attachTo: document.body,
    });
    const trigger = wrapper.find('[aria-haspopup="listbox"]');
    const named = trigger
      .attributes('aria-labelledby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim());
    expect(named.join(' ')).toContain('Language');
    expect(named.join(' ')).toContain('Spanish');
    wrapper.unmount();
  });

  it('offer a retry only when the models could not be loaded', async () => {
    const render = (failed: boolean) =>
      mount(CatalogEmpty, {
        props: { icon: 'x', text: 'Nothing', failed },
        global: { plugins: [i18n] },
      });
    expect(render(false).find('button').exists()).toBe(false);
    const failed = render(true);
    expect(failed.attributes('role')).toBe('alert');
    await failed.find('button').trigger('click');
    expect(failed.emitted('retry')).toHaveLength(1);
  });
});
