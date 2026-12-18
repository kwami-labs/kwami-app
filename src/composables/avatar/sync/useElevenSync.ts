import { watch, type Ref } from 'vue';
import type { ElevenHandle } from './rendererTypes';
import { useElevenStore } from '@/stores/avatar.eleven';

type KwamiInstance = ReturnType<typeof import('@/composables/useKwami').useKwami>['kwami']['value'];

export interface UseElevenSyncOptions {
  kwami: Ref<KwamiInstance>;
  getEleven: () => ElevenHandle | undefined;
}

export function useElevenSync(options: UseElevenSyncOptions) {
  const { getEleven } = options;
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

  function applyToKwami(): void {
    const renderer = getEleven();
    if (!renderer) return;
    renderer.setColors(state.colors);
    renderer.setFill(state.fill);
  }

  return { applyToKwami };
}
