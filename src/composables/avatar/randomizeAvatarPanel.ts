import { useAvatarStore } from '@/stores/avatar';
import { useBlobXyzStore } from '@/stores/avatar.blob-xyz';
import { useBlackHoleStore } from '@/stores/avatar.black-hole';
import { useParticlesFaceStore } from '@/stores/avatar.particles-face';
import { useEyeIrisStore } from '@/stores/avatar.eye-iris';
import { useJarvisStore } from '@/stores/avatar.jarvis';
import { useElevenStore } from '@/stores/avatar.eleven';

/**
 * Randomizes all avatar panel parameters for the active renderer, and persists them.
 *
 * Only the stores: App.vue registers the always-on store-to-renderer watchers
 * (see `composables/avatar/sync/*`), so the change reaches the renderer whether
 * or not the avatar panel is mounted.
 */
export function randomizeAvatarPanel(): void {
  const avatarStore = useAvatarStore();

  switch (avatarStore.rendererType) {
    case 'blob-xyz':
      useBlobXyzStore().randomizeAll();
      break;
    case 'black-hole':
      useBlackHoleStore().randomizeAll();
      break;
    case 'particles-face':
      useParticlesFaceStore().randomizeAll();
      break;
    case 'eye-iris':
      useEyeIrisStore().randomizeAll();
      break;
    case 'jarvis':
      useJarvisStore().randomizeAll();
      break;
    case 'eleven':
      useElevenStore().randomizeAll();
      break;
  }

  avatarStore.saveSettings();
}
