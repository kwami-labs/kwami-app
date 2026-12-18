import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { currentModel, currentTts } from '@/lib/retiredModels';
import { useVoiceStore } from '@/stores/voice';

describe('models a provider withdrew', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('become their successor, dated or not; the rest are left alone', () => {
    expect(currentModel('openai', 'gpt-4o-2024-08-06')).toBe('gpt-6-luna');
    expect(currentModel('anthropic', 'claude-3-5-sonnet-latest')).toBe('claude-sonnet-5-5');
    expect(currentModel('gemini', 'gemini-3.1-flash-tts-preview')).toBe('gemini-3.8-flash-tts');
    expect(currentModel('anthropic', 'claude-haiku-4-5-20251001')).toBe(
      'claude-haiku-4-5-20251001',
    );
    expect(currentModel('rime', 'arcana')).toBe('arcana');
  });

  it('an OpenAI voice becomes a Cartesia one in the same register', () => {
    const voice = (id: string) =>
      currentTts({ provider: 'openai', model: 'tts-1', voice: id, speed: 1.1 });
    expect(voice('nova')).toMatchObject({ provider: 'cartesia', model: 'sonic-3', speed: 1.1 });
    expect(voice('nova').voice).not.toBe(voice('onyx').voice);
  });

  it('are replaced when a saved kwami loads, so the panel shows what answers', () => {
    const store = useVoiceStore();
    store.applySnapshot({
      stt: { provider: 'openai', model: 'whisper-1', language: 'es' },
      llm: { provider: 'openai', model: 'gpt-4o-mini' },
      tts: { provider: 'openai', model: 'tts-1', voice: 'nova' },
      realtime: { provider: 'openai', model: 'gpt-4o-realtime-preview', voice: 'alloy' },
    });
    expect(store.stt.model).toBe('gpt-transcribe');
    expect(store.llm.model).toBe('gpt-6-luna');
    expect(store.tts.provider).toBe('cartesia');
    expect(store.realtime.model).toBe('gpt-realtime-2.1');
  });
});
