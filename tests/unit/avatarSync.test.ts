/** The stores are the truth: what they say reaches the renderer, and is never read back. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

vi.mock('kwami', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { Kwami } = await import('../mocks/kwami');
  return { ...actual, Kwami };
});
/** Every method is a spy, every other property is what was set on it. */
function renderer<T>(own: Record<string, unknown> = {}) {
  return new Proxy(own, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : /^(set|trigger)/.test(String(key))
          ? (target[key] = vi.fn())
          : undefined,
  }) as T & Record<string, ReturnType<typeof vi.fn>>;
}
const audio = { startMicrophoneListening: vi.fn(async () => {}), stopMicrophoneListening: vi.fn() };
const kwami = ref({
  setState: vi.fn(),
  getState: () => 'idle',
  avatar: renderer<{ getAudio: () => typeof audio }>({ getAudio: () => audio }),
});
const isConnected = ref(false);
vi.mock('@/composables/useKwami', () => ({ useKwami: () => ({ kwami, isConnected }) }));

import { createPinia, setActivePinia } from 'pinia';
import { useAvatarStore } from '@/stores/avatar';
import { useBlobXyzStore } from '@/stores/avatar.blob-xyz';
import { useBlackHoleStore } from '@/stores/avatar.black-hole';
import { useBlobXyzSync } from '@/composables/avatar/sync/useBlobXyzSync';
import { useAvatarMic } from '@/composables/avatar/useAvatarMic';
import { useBlackHoleSync } from '@/composables/avatar/sync/useBlackHoleSync';

const callback = (spy: ReturnType<typeof vi.fn>) => spy.mock.lastCall![0] as () => void;

beforeEach(() => {
  setActivePinia(createPinia());
  useAvatarMic().stopMic();
  vi.clearAllMocks();
  isConnected.value = false;
});

describe('blob clicks', () => {
  function sync() {
    const blob = renderer<{ onClick?: () => void; onDoubleClick: () => void }>({
      getMesh: () => null,
    });
    effectScope().run(() =>
      useBlobXyzSync({ kwami: kwami as never, getBlob: () => blob as never }).applyToKwami(),
    );
    return blob;
  }

  it('run what the settings say with no panel open', async () => {
    const avatar = useAvatarStore();
    const blob = sync();

    callback(blob.setDoubleRightClickCallback!)();
    expect(avatar.rendererType).toBe('black-hole');

    // The default click: the blob's own ripple, where it was touched.
    expect(blob.onClick).toBeUndefined();
    useBlobXyzStore().clickEvents.click.action = 'cycleState';
    await nextTick();
    (blob.onClick as () => void)();
    expect(kwami.value.setState).toHaveBeenCalledWith('listening');
  });

  it('do nothing once turned off', async () => {
    const blob = sync();
    useBlobXyzStore().clickEvents.doubleClick.enabled = false;
    await nextTick();

    (blob.onDoubleClick as () => void)();

    expect(audio.startMicrophoneListening).not.toHaveBeenCalled();
  });

  it('open and close the microphone outside a conversation, and leave it alone in one', async () => {
    const blob = sync();
    const doubleClick = async () => {
      (blob.onDoubleClick as () => void)();
      await Promise.resolve();
      await nextTick();
    };

    await doubleClick();
    expect(audio.startMicrophoneListening).toHaveBeenCalledOnce();
    expect(kwami.value.setState).toHaveBeenLastCalledWith('listening');

    await doubleClick();
    expect(audio.stopMicrophoneListening).toHaveBeenCalledOnce();
    expect(kwami.value.setState).toHaveBeenLastCalledWith('idle');

    isConnected.value = true;
    await doubleClick();
    expect(audio.startMicrophoneListening).toHaveBeenCalledOnce();
    expect(kwami.value.setState).toHaveBeenLastCalledWith('listening');
  });
});

describe('black hole', () => {
  it('is given its zoom and every audio setting', () => {
    const store = useBlackHoleStore();
    store.cameraZoom.value = 1.8;
    store.audio.smoothing = 0.6;
    store.audio.frequencyEffects.bassDiskGlow = 0.9;
    const hole = renderer<{ audioEffects: Record<string, number> }>({ audioEffects: {} });

    effectScope().run(() =>
      useBlackHoleSync({ kwami: kwami as never, getBlackHole: () => hole as never }).applyToKwami(),
    );

    expect(hole.setCameraZoom).toHaveBeenLastCalledWith(1.8);
    expect(hole.audioEffects).toMatchObject({ smoothing: 0.6, bassDiskGlow: 0.9 });

    store.resetAll();
    expect(store.cameraZoom.value).toBe(1);
  });

  it('keeps the glow of a colour scheme in the store, where it is saved', () => {
    const store = useBlackHoleStore();
    store.setColorSchemePreset('void');
    expect(store.effects.bloomIntensity).toBe(0.4);
    store.setColorSchemePreset('classic');
    expect(store.effects.bloomIntensity).toBe(0.8);
  });
});
