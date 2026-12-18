import { onBeforeUnmount, onMounted, reactive, readonly } from 'vue';
import { useKwami } from '@/composables/useKwami';
import { sendRawConfigUpdate } from '@/lib/agentConfigUpdate';
import { isBareShortcut } from '@/utils/keyboard';

interface CallRoom {
  localParticipant?: {
    audioTrackPublications?: Map<
      string,
      { track?: { mute?: () => Promise<unknown>; unmute?: () => Promise<unknown> } }
    >;
  };
}

/** What the user switched in this call. A new call hears them and speaks again. */
const call = reactive({ muted: false, spoken: true, talking: false });

/**
 * The call's own switches, next to the button that ends it.
 *
 * - **Mute**: nothing leaves this computer (the track itself is muted), and the agent is
 *   told, so it stops waiting for a turn. What it is doing or saying goes on.
 * - **Hold Space while muted**: heard for as long as it is down, and answered at once on
 *   release, without the wait that guesses whether a turn is over.
 * - **Spoken answers**: off, the agent writes and makes no speech at all, so none is paid.
 */
export function useCallControls() {
  const { kwami, isConnected } = useKwami();

  const tell = (type: string, config: Record<string, unknown>) =>
    kwami.value ? sendRawConfigUpdate(kwami.value, type, config) : false;

  async function setTrack(open: boolean) {
    const pipeline = kwami.value?.agent.getPipeline() as { room?: CallRoom | null } | null;
    for (const { track } of pipeline?.room?.localParticipant?.audioTrackPublications?.values() ??
      []) {
      await (open ? track?.unmute?.() : track?.mute?.());
    }
  }

  async function setMuted(muted: boolean) {
    call.muted = muted;
    call.talking = false;
    tell('mic', { muted });
    await setTrack(!muted);
  }

  function setSpoken(spoken: boolean) {
    call.spoken = spoken;
    tell('speech', { enabled: spoken });
  }

  function hold(e: KeyboardEvent) {
    if (e.code !== 'Space' || !isConnected.value || !call.muted || !isBareShortcut(e)) return;
    // Or it would also press whichever button has the focus, the mute one itself.
    e.preventDefault();
    if (call.talking) return;
    call.talking = true;
    tell('push_to_talk', { state: 'hold' });
    void setTrack(true);
  }

  function release(e?: KeyboardEvent) {
    if (!call.talking || (e && e.code !== 'Space')) return;
    e?.preventDefault();
    call.talking = false;
    tell('push_to_talk', { state: 'release' });
    void setTrack(false);
  }

  // Leaving the window with the key down: its release never arrives here.
  const onBlur = () => release();

  function reset() {
    Object.assign(call, { muted: false, spoken: true, talking: false });
  }

  onMounted(() => {
    document.addEventListener('keydown', hold);
    document.addEventListener('keyup', release);
    window.addEventListener('blur', onBlur);
    window.addEventListener('kwami:disconnected', reset);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('keydown', hold);
    document.removeEventListener('keyup', release);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('kwami:disconnected', reset);
  });

  return { call: readonly(call), setMuted, setSpoken };
}
