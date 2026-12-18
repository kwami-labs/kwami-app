/**
 * Avatar Interaction Actions Composable
 *
 * Provides shared interaction action logic for all avatar renderers.
 * Handles click events, state changes, and renderer switching.
 */

import { useKwami } from '@/composables/useKwami';
import { useAvatarStore, type RendererType } from '@/stores/avatar';
import { useAvatarMic } from './useAvatarMic';

// =====================================================
// TYPES
// =====================================================

export type InteractionAction =
  | 'none'
  | 'toggleListening'
  | 'startListening'
  | 'stopListening'
  | 'randomize'
  | 'switchRenderer'
  | 'cycleState'
  | 'pulse'
  | 'moveToClick';

// =====================================================
// OPTIONS
// =====================================================

export const actionOptions = [
  { label: 'None', value: 'none' },
  { label: 'Toggle Listening', value: 'toggleListening' },
  { label: 'Start Listening', value: 'startListening' },
  { label: 'Stop Listening', value: 'stopListening' },
  { label: 'Randomize', value: 'randomize' },
  { label: 'Switch Renderer', value: 'switchRenderer' },
  { label: 'Cycle State', value: 'cycleState' },
  { label: 'Pulse Effect', value: 'pulse' },
];

// =====================================================
// COMPOSABLE
// =====================================================

export interface UseAvatarInteractionsOptions {
  /** Available renderers for switching */
  renderers?: readonly string[];
  /** Callback to get the current renderer instance for pulse */
  getRenderer?: () => unknown | undefined;
}

export function useAvatarInteractions(options: UseAvatarInteractionsOptions = {}) {
  const { kwami, isConnected } = useKwami();
  const avatarStore = useAvatarStore();
  const { micActive, startMic, stopMic } = useAvatarMic();

  const defaultRenderers = ['blob-xyz', 'black-hole'] as const;
  const renderers = options.renderers ?? defaultRenderers;

  /** In a conversation the microphone is already the agent's, so only the avatar's state moves. */
  async function setListening(on: boolean): Promise<void> {
    if (!isConnected.value) {
      if (on) await startMic();
      else stopMic();
      on = micActive.value;
    }
    kwami.value?.setState(on ? 'listening' : 'idle');
  }

  /**
   * Execute an interaction action
   */
  function executeAction(action: InteractionAction): void {
    if (!kwami.value) return;

    switch (action) {
      case 'none':
        // Do nothing
        break;

      case 'toggleListening':
        void setListening(
          isConnected.value ? kwami.value.getState() !== 'listening' : !micActive.value,
        );
        break;

      case 'startListening':
        void setListening(true);
        break;

      case 'stopListening':
        void setListening(false);
        break;

      case 'randomize':
        window.dispatchEvent(new CustomEvent('kwami:randomize-avatar-panel'));
        break;

      case 'switchRenderer': {
        const currentIdx = renderers.indexOf(avatarStore.rendererType);
        const nextIdx = (currentIdx + 1) % renderers.length;
        const nextRenderer = renderers[nextIdx] ?? 'blob-xyz';
        avatarStore.setRendererType(nextRenderer as RendererType);
        avatarStore.saveSettings();
        break;
      }

      case 'cycleState': {
        const states = ['idle', 'listening', 'thinking'] as const;
        const current = kwami.value.getState() || 'idle';
        const currentIndex = states.indexOf(current as (typeof states)[number]);
        const nextIndex = (currentIndex + 1) % states.length;
        const nextState = states[nextIndex] || 'idle';
        kwami.value.setState(nextState);
        window.dispatchEvent(new CustomEvent('kwami:stateChanged', { detail: nextState }));
        break;
      }

      case 'pulse': {
        const renderer = options.getRenderer?.();
        if (
          renderer &&
          typeof (renderer as { triggerPulse?: () => void }).triggerPulse === 'function'
        ) {
          (renderer as { triggerPulse: () => void }).triggerPulse();
        }
        break;
      }
    }
  }

  /**
   * Test an action (alias for executeAction, useful for UI testing buttons)
   */
  function testAction(action: InteractionAction): void {
    executeAction(action);
  }

  return {
    actionOptions,
    executeAction,
    testAction,
  };
}
