/**
 * The fine settings a provider offers for a voice. The agent takes the same ones and
 * clamps them (kwami-lk-agent, factories/voice_tuning.py). Each provider keeps its own,
 * and a provider with none speaks the way the voice was made.
 */
export const CARTESIA_EMOTIONS = [
  'neutral',
  'calm',
  'content',
  'happy',
  'excited',
  'sad',
  'angry',
  'scared',
] as const;

export interface VoiceTuning {
  elevenlabs?: {
    stability: number;
    similarity_boost: number;
    style: number;
    use_speaker_boost: boolean;
  };
  cartesia?: { emotion: (typeof CARTESIA_EMOTIONS)[number]; volume: number };
}

/** Where the sliders start: the providers' own defaults. */
export const TUNING_DEFAULTS: Required<VoiceTuning> = {
  elevenlabs: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
  cartesia: { emotion: 'neutral', volume: 1 },
};

/** Whose fine settings this voice takes, or null when it has none. */
export function tunableBy(tts: { provider: string; model: string }): keyof VoiceTuning | null {
  if (tts.provider === 'elevenlabs') return 'elevenlabs';
  // Emotion and volume came with Sonic 3; without a model the agent takes one of those.
  return tts.provider === 'cartesia' && (!tts.model || tts.model.includes('sonic-3'))
    ? 'cartesia'
    : null;
}
