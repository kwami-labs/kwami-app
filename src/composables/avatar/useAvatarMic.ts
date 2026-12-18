import { ref, watch } from 'vue';
import { useKwami } from '@/composables/useKwami';

/** Shared: the audio panel's button and a click on the avatar open the same microphone. */
const micActive = ref(false);
const micRefused = ref(false);

/** The microphone as something for the avatar to move to, outside or on top of a conversation. */
export function useAvatarMic() {
  const { kwami, isConnected } = useKwami();

  async function startMic(): Promise<void> {
    const audio = kwami.value?.avatar.getAudio();
    if (!audio || micActive.value) return;
    micRefused.value = false;
    try {
      await audio.startMicrophoneListening();
      micActive.value = true;
    } catch (err: unknown) {
      console.error('Failed to start microphone:', err);
      micRefused.value = true;
    }
  }

  function stopMic(): void {
    if (!micActive.value) return;
    kwami.value?.avatar.getAudio()?.stopMicrophoneListening();
    micActive.value = false;
  }

  // A conversation brings its own stream, and takes it away when it ends.
  watch(isConnected, stopMic);

  return { micActive, micRefused, startMic, stopMic };
}
