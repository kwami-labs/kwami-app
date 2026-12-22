/**
 * The Enhancements panel's defaults are what the agent listens with.
 *
 * The agent used to ignore the panel and run its own Spanish tuning; now it
 * applies whatever the app sends on every connect, so a default here that
 * differs from that tuning silently replaces it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useVoiceStore } from '@/stores/voice';

describe('listening defaults', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('match the agent tuning for Spanish conversation', () => {
    const e = useVoiceStore().enhancementsState;
    expect(e.turnDetection).toMatchObject({
      enabled: true,
      mode: 'model',
      minEndpointingDelay: 0.5,
      maxEndpointingDelay: 2.5,
    });
    expect(e.interruptions).toMatchObject({ enabled: true, minDuration: 0.4, minWords: 0 });
    expect(e.noiseCancellation).toMatchObject({ enabled: true, mode: 'bvc' });
    expect(e.vad).toMatchObject({ threshold: 0.5, minSpeech: 0.1, minSilence: 0.3 });
    expect(e.performance.preemptiveGeneration).toBe(true);
    // The agent's thinking sound is opt-in.
    expect(e.performance.thinkingSound).toBe(false);
  });

  it('keeps a thinking sound the user switched on with the saved settings', () => {
    const store = useVoiceStore();
    store.applySnapshot({ enhancementsState: { performance: { thinkingSound: true } } });
    expect(store.enhancementsState.performance.thinkingSound).toBe(true);
    expect(store.enhancementsState.performance.preemptiveGeneration).toBe(true);
    const saved = store.getSnapshot().enhancementsState as {
      performance: { thinkingSound: boolean };
    };
    expect(saved.performance.thinkingSound).toBe(true);
  });

  it('turn a saved manual turn mode into the model detector', () => {
    const store = useVoiceStore();
    store.applySnapshot({ enhancementsState: { turnDetection: { mode: 'manual' } } });
    expect(store.enhancementsState.turnDetection.mode).toBe('model');
  });

  it('keep the other saved turn modes', () => {
    const store = useVoiceStore();
    store.applySnapshot({ enhancementsState: { turnDetection: { mode: 'stt' } } });
    expect(store.enhancementsState.turnDetection.mode).toBe('stt');
  });

  it('moves saved waits to the defaults that replaced them, once', () => {
    const store = useVoiceStore();
    const load = (min: number, max: number, listeningVersion?: number) => {
      store.applySnapshot({
        enhancementsState: {
          turnDetection: { minEndpointingDelay: min, maxEndpointingDelay: max },
          listeningVersion,
        },
      });
      const turn = store.enhancementsState.turnDetection;
      return [turn.minEndpointingDelay, turn.maxEndpointingDelay];
    };
    // The last defaults come down; the ones before, which cut people off, go up.
    expect(load(0.8, 4, 2)).toEqual([0.5, 2.5]);
    expect(load(0.4, 2)).toEqual([0.5, 2.5]);
    // What the user chose stays.
    expect(load(0.3, 3, 2)).toEqual([0.3, 3]);
    const { listeningVersion } = store.getSnapshot().enhancementsState as {
      listeningVersion: number;
    };
    expect(load(0.8, 4, listeningVersion)).toEqual([0.8, 4]);
  });

  it('keeps the vocabulary with the saved settings', () => {
    const store = useVoiceStore();
    store.applySnapshot({ enhancementsState: { vocabulary: ['Nexow', 3] } });
    expect(store.enhancementsState.vocabulary).toEqual(['Nexow']);
    expect((store.getSnapshot().enhancementsState as { vocabulary: string[] }).vocabulary).toEqual([
      'Nexow',
    ]);
  });
});
