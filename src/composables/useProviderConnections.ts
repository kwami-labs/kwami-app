import { ref } from 'vue';
import { openUrl } from '@tauri-apps/plugin-opener';
import { api, ApiError } from '@/lib/apiClient';
import { isTauri } from '@/lib/platform';
import type { BrainProvider } from '@/lib/brain';
import { useVoiceStore } from '@/stores/voice';

/**
 * The model accounts this user connected, through the API (`/providers`).
 *
 * A key goes straight to the API and is forgotten here: it is never kept in the
 * store, in a snapshot or on the data channel, and the API only ever hands back its
 * last characters. Shared across the panel: what one card connects, the others see.
 */
/** Providers that only hear and speak: voice runs on them, the brain does not. */
export type VoiceKeyProvider = 'deepgram' | 'elevenlabs' | 'cartesia' | 'assemblyai';
type ConnectableProvider = BrainProvider | VoiceKeyProvider;

interface Connections {
  enabled: boolean;
  connected: Partial<Record<ConnectableProvider, { hint: string }>>;
}

/** Not asked yet, or the API could not say. */
const connections = ref<Connections | null>(null);

export type ConnectResult = 'ok' | 'refused' | 'failed';

export async function openExternal(url: string): Promise<void> {
  if (isTauri()) await openUrl(url);
  else window.open(url, '_blank', 'noopener');
}

/** Heard by `useBrainSync`, so a call in progress uses the key now and not at the next one. */
export const PROVIDER_KEYS_EVENT = 'kwami:provider_keys';
const keysChanged = () => window.dispatchEvent(new CustomEvent(PROVIDER_KEYS_EVENT));

export function useProviderConnections() {
  async function refresh(): Promise<void> {
    try {
      connections.value = await api.get<Connections>('/providers');
      useVoiceStore().applyConnectedKeys(Object.keys(connections.value?.connected ?? {}));
    } catch {
      connections.value = null;
    }
  }

  async function saveKey(provider: ConnectableProvider, key: string): Promise<ConnectResult> {
    try {
      await api.put(`/providers/${provider}/key`, { key });
    } catch (e) {
      return e instanceof ApiError && e.status === 400 ? 'refused' : 'failed';
    }
    keysChanged();
    await refresh();
    return 'ok';
  }

  /** Whether the provider still takes the key: false is an answer, a throw is not. */
  async function checkKey(provider: ConnectableProvider): Promise<boolean> {
    const { ok } = await api.post<{ ok: boolean }>(`/providers/${provider}/check`);
    return ok;
  }

  async function disconnect(provider: ConnectableProvider): Promise<void> {
    await api.del(`/providers/${provider}`);
    keysChanged();
    await refresh();
  }

  /** OpenRouter's own consent page. The key goes to the API, never through here. */
  async function signInOpenRouter(): Promise<void> {
    const { url } = await api.post<{ url: string }>('/providers/openrouter/connect', {
      desktop: isTauri(),
    });
    await openExternal(url);
  }

  return { connections, refresh, saveKey, checkKey, disconnect, signInOpenRouter };
}
