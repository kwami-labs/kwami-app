/**
 * Models their provider withdrew, or is about to, and what took their place
 * (read on 2026-12-18). Mirrors `RETIRED_MODELS` in the agent
 * (agent/src/domain/models.py), which swaps them anyway: without this copy the
 * panels would show one model while another one answers.
 */

const RETIRED_MODELS: Record<string, Record<string, string>> = {
  anthropic: {
    'claude-3-haiku': 'claude-haiku-5-5',
    'claude-3-5-haiku': 'claude-haiku-5-5',
    'claude-3-sonnet': 'claude-sonnet-5-5',
    'claude-3-5-sonnet': 'claude-sonnet-5-5',
    'claude-3-7-sonnet': 'claude-sonnet-5-5',
    'claude-sonnet-4': 'claude-sonnet-5-5',
    'claude-sonnet-4-5': 'claude-sonnet-5-5',
    'claude-3-opus': 'claude-opus-5-5',
    'claude-opus-4': 'claude-opus-5-5',
    'claude-opus-4-1': 'claude-opus-5-5',
    'claude-opus-4-5': 'claude-opus-5-5',
  },
  deepseek: {
    'deepseek-chat': 'deepseek-flash',
    'deepseek-reasoner': 'deepseek-v4-pro',
  },
  google: {
    'gemini-1.5-flash': 'gemini-3.5-flash-lite',
    'gemini-1.5-flash-8b': 'gemini-3.5-flash-lite',
    'gemini-1.5-pro': 'gemini-3.6-flash',
    'gemini-2.0-flash': 'gemini-3.5-flash-lite',
    'gemini-2.0-flash-lite': 'gemini-3.1-flash-lite',
    'gemini-2.5-flash': 'gemini-3.5-flash-lite',
    'gemini-3.5-flash': 'gemini-3.6-flash',
    'gemini-3-pro-preview': 'gemini-3.1-pro-preview',
    'gemini-3.1-flash-tts-preview': 'gemini-3.8-flash-tts',
  },
  groq: {
    'llama-3.1-8b-instant': 'openai/gpt-oss-20b',
    'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  },
  openai: {
    'gpt-3.5-turbo': 'gpt-6-luna',
    'gpt-4': 'gpt-5.2',
    'gpt-4-turbo': 'gpt-5.2',
    'gpt-4.1': 'gpt-6-luna',
    'gpt-4.1-mini': 'gpt-6-luna',
    'gpt-4.1-nano': 'gpt-6-luna',
    'gpt-4o': 'gpt-6-luna',
    'gpt-4o-mini': 'gpt-6-luna',
    'gpt-5': 'gpt-5.2',
    'gpt-5-mini': 'gpt-6-luna',
    'gpt-5-nano': 'gpt-6-luna',
    'gpt-5-chat': 'gpt-6-luna',
    'gpt-5.1-chat': 'gpt-6-luna',
    o1: 'gpt-5.2',
    o3: 'gpt-5.2',
    'o3-mini': 'gpt-6-luna',
    'o4-mini': 'gpt-6-luna',
    'gpt-realtime': 'gpt-realtime-2.1',
    'gpt-realtime-2': 'gpt-realtime-2.1',
    'gpt-realtime-mini': 'gpt-realtime-2.1-mini',
    'gpt-4o-realtime': 'gpt-realtime-2.1',
    'gpt-4o-realtime-preview': 'gpt-realtime-2.1',
    'gpt-4o-mini-realtime': 'gpt-realtime-2.1-mini',
    'gpt-4o-mini-realtime-preview': 'gpt-realtime-2.1-mini',
    'whisper-1': 'gpt-transcribe',
    'gpt-4o-transcribe': 'gpt-transcribe',
    'gpt-4o-mini-transcribe': 'gpt-transcribe',
  },
};

const SNAPSHOT = /-(\d{4}-\d{2}-\d{2}|\d{8}|latest)$/;

/** `model`, or what replaced it if its provider withdrew it. */
export function currentModel(provider: string, model: string): string {
  // The voice panels call Gemini's speech models "gemini"; they are Google's.
  const retired = RETIRED_MODELS[provider === 'gemini' ? 'google' : provider] ?? {};
  return retired[model] ?? retired[model.replace(SNAPSHOT, '')] ?? model;
}

/** Cartesia voices in the register of the OpenAI one they speak for, as the agent picks them. */
const OPENAI_FEMALE_VOICES = new Set(['coral', 'nova', 'sage', 'shimmer', 'marin']);
const BRITISH_LADY = '79a125e8-cd45-4c13-8a67-188112f4dd22';
const BRITISH_NARRATOR = '2ee87190-8f84-4925-97da-e52547f9462c';

/**
 * A saved TTS that can still speak. OpenAI's speech endpoint stops on 2027-01-06
 * and has no successor, so its voices become Cartesia ones.
 */
export function currentTts<T extends { provider: string; model: string; voice: string }>(
  tts: T,
): T {
  if (tts.provider !== 'openai') {
    return { ...tts, model: currentModel(tts.provider, tts.model) };
  }
  return {
    ...tts,
    provider: 'cartesia',
    model: 'sonic-3',
    voice: OPENAI_FEMALE_VOICES.has(tts.voice) ? BRITISH_LADY : BRITISH_NARRATOR,
  };
}
