import { onBeforeUnmount, onMounted, readonly, ref } from 'vue';
import { useToast } from 'vue-toastification';
import { i18n } from '@/i18n';

/** One stage of the voice as the agent has it running. */
export interface VoiceStage {
  provider?: string;
  model?: string;
  voice?: string;
  /** The chosen one failed and this stands in for it. */
  backup?: boolean;
  outOfCredit?: boolean;
}

export type VoiceStatus = Record<'hear' | 'think' | 'speak', VoiceStage> & { pipeline: string };

const STAGES = ['hear', 'think', 'speak'] as const;
const status = ref<VoiceStatus | null>(null);

/** What the call really runs on, as the agent reports it. Null out of a call. */
export const voiceStatus = readonly(status);

/**
 * Keep the agent's `voice_status`, and say so when a backup stands in for what the user
 * chose: the voice changes in the middle of a call, and nothing on screen explained it.
 */
export function useVoiceStatusSync() {
  const toast = useToast();

  function onMessage(event: Event) {
    const detail = (event as CustomEvent).detail as (VoiceStatus & { type?: string }) | undefined;
    if (detail?.type !== 'voice_status') return;
    const before = status.value;
    status.value = detail;
    for (const key of STAGES) {
      const stage = detail[key];
      if (!stage?.backup || before?.[key]?.backup) continue;
      toast.warning(
        i18n.global.t(`voiceStatus.${stage.outOfCredit ? 'outOfCredit' : 'backup'}`, {
          stage: i18n.global.t(`voiceStatus.${key}`),
          model: [stage.provider, stage.model].filter(Boolean).join(' '),
        }),
      );
    }
  }

  const clear = () => (status.value = null);

  onMounted(() => {
    window.addEventListener('kwami:agent_message', onMessage);
    window.addEventListener('kwami:disconnected', clear);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('kwami:agent_message', onMessage);
    window.removeEventListener('kwami:disconnected', clear);
  });
}
