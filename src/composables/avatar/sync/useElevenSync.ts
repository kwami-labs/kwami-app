import { watch as vueWatch, type Ref } from 'vue';
import type { ElevenHandle } from './rendererTypes';
import { useElevenStore } from '@/stores/avatar.eleven';

type KwamiInstance = ReturnType<typeof import('@/composables/useKwami').useKwami>['kwami']['value'];

export interface UseElevenSyncOptions {
  /** See `UseEyeIrisSyncOptions.registerWatchers`. */
  registerWatchers?: boolean;
  kwami: Ref<KwamiInstance>;
  getEleven: () => ElevenHandle | undefined;
}

export function useElevenSync(options: UseElevenSyncOptions) {
  const { registerWatchers = true, getEleven } = options;
  const watch: typeof vueWatch = registerWatchers
    ? vueWatch
    : ((() => () => {}) as unknown as typeof vueWatch);

  const elevenStore = useElevenStore();
  const state = elevenStore.state;

  watch(
    () => [...state.colors],
    ([a, b]) => a && b && getEleven()?.setColors([a, b]),
  );
  watch(
    () => state.fill,
    (v) => getEleven()?.setFill(v),
  );

  function syncFromKwami(): void {
    const renderer = getEleven();
    if (renderer) elevenStore.syncFromKwami(renderer);
  }

  function applyToKwami(): void {
    const renderer = getEleven();
    if (!renderer) return;
    renderer.setColors(state.colors);
    renderer.setFill(state.fill);
  }

  return { syncFromKwami, applyToKwami };
}
