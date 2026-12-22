import type { useVoiceStore } from '@/stores/voice';
import { normalizeCharter } from '@/lib/charter';

export type SoulState = ReturnType<typeof useVoiceStore>['soulConfig'];

const LENGTHS = ['short', 'medium', 'long'];
const TONES = [
  'neutral',
  'warm',
  'enthusiastic',
  'calm',
  'playful',
  'confident',
  'serious',
  'compassionate',
];

/**
 * The soul fields of an exported JSON file, or null when it holds none.
 *
 * Checked one by one: the file comes from outside, and one wrong type (a trait
 * list that is a string) would reach the store, the save and the agent.
 */
export function soulFromFile(file: unknown, current: SoulState): Partial<SoulState> | null {
  if (!file || typeof file !== 'object') return null;
  const data = file as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const key of ['name', 'personality', 'systemPrompt', 'conversationStyle', 'language']) {
    if (typeof data[key] === 'string') out[key] = data[key];
  }
  if (LENGTHS.includes(data.responseLength as string)) out.responseLength = data.responseLength;
  if (TONES.includes(data.emotionalTone as string)) out.emotionalTone = data.emotionalTone;
  if (Array.isArray(data.traits)) out.traits = data.traits.filter((x) => typeof x === 'string');
  if (data.emotionalTraits && typeof data.emotionalTraits === 'object') {
    const traits = { ...current.emotionalTraits };
    for (const key of Object.keys(traits) as (keyof typeof traits)[]) {
      const value = (data.emotionalTraits as Record<string, unknown>)[key];
      traits[key] = typeof value === 'number' ? Math.max(-100, Math.min(100, value)) : 0;
    }
    out.emotionalTraits = traits;
  }
  if (data.charter && typeof data.charter === 'object') {
    const charter = normalizeCharter(data.charter);
    // A file without a profile must not wipe what it has learnt about the user.
    out.charter = { ...charter, userProfile: charter.userProfile || current.charter.userProfile };
  }
  return Object.keys(out).length ? (out as Partial<SoulState>) : null;
}
