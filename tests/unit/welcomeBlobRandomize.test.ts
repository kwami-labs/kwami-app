/**
 * The rate button has to actually move the blob's timer, and the welcome
 * analyser has to stay smoothed.
 *
 * `setInterval` cannot have its period changed once running, so `WelcomeBlob`
 * re-arms on every rate change. That is the part a user would notice breaking —
 * the button face would step through 1s, 2s, 3s while the avatar kept flipping
 * at whatever rate it started on — and it is what this file holds.
 *
 * `switchRenderer` is the probe because it is the one call every tick makes
 * unconditionally. `randomize()` used to serve, but the blob path no longer
 * calls it: it re-rolled the blob's resolution, and a resolution change rebuilds
 * a 26k-vertex geometry and wipes the SDK's per-vertex audio smoothing, which
 * is a dropped frame and a reset envelope every second. The SDK returns early
 * from a switch to the renderer already up, so calling it every tick is free.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { DEFAULT_INTERVAL_MS, useWelcomeRandomizer } from '@/composables/useWelcomeRandomizer';

/**
 * One instance, not a fresh object per call: `WelcomeBlob` re-applies its
 * smoothing only when it sees an analyser it has not configured, so a mock that
 * returned a new object each frame would hide a broken identity check.
 */
const analyser = { smoothingTimeConstant: 0.35 };

const scene = { resize: vi.fn() };
const position = { reset: vi.fn(), refresh: vi.fn() };

const avatar = {
  randomize: vi.fn(),
  switchRenderer: vi.fn(),
  setSkin: vi.fn(),
  setScale: vi.fn(),
  setShininess: vi.fn(),
  setWireframe: vi.fn(),
  getScene: vi.fn(() => scene),
  getEyeIris: vi.fn(() => null),
  getAudio: vi.fn(() => ({
    getAudioElement: () => ({ paused: true }),
    getFrequencyData: () => new Uint8Array(0),
    getAnalyser: () => analyser,
  })),
  getBlob: vi.fn(() => ({
    position,
    getMesh: () => ({ rotation: { x: 0, y: 0, z: 0 } }),
    setTouchStrength: vi.fn(),
    setTouchDuration: vi.fn(),
    setMaxTouchPoints: vi.fn(),
    setColors: vi.fn(),
    setSpikes: vi.fn(),
    setAmplitude: vi.fn(),
    setTime: vi.fn(),
  })),
};

// The shared stub's avatar has no audio object or blob mesh, so `WelcomeBlob`
// bails before it ever arms a timer. This file needs both.
vi.mock('kwami', () => ({
  Kwami: vi.fn(function Kwami() {
    return { avatar, dispose: vi.fn(async () => undefined) };
  }),
  randomBlobSkinType: () => 'radial',
}));

// Every mount arms a real interval, so an instance left standing keeps
// randomizing through the tests that follow and poisons their counts.
const mounted: { unmount: () => void }[] = [];

/** Mount, then run out the `await`s in `onMounted` before the first tick. */
/**
 * Mount, then put the fake clock in the same place on every run.
 *
 * `onMounted` does two kinds of waiting, and the bug was mixing them. It sleeps
 * on a 10ms timer (`WelcomeBlob.vue`), which only fake time crosses, and it
 * awaits two real dynamic `import()`s, which no amount of fake time helps
 * because they are real I/O. The earlier helper waited for both by advancing
 * 20ms of fake time per iteration until the component armed — so the fake clock
 * moved by `iterations x 20`, and `iterations` was set by how busy the machine
 * was. Measurement then began at a different fake timestamp every run, which is
 * fatal to files asserting on per-frame step sizes.
 *
 * So the two waits are separated: a fixed advance for the timer, then yields
 * that cost no fake time at all for the imports, then a fixed settle. Total
 * fake time here is a constant, on a quiet machine and under 36 parallel files
 * alike. (`performance.now()` is not the culprit and was measured out: vitest
 * fakes it, and it advances exactly with the fake clock.)
 */
async function mountBlob() {
  const before = avatar.switchRenderer.mock.calls.length;
  const WelcomeBlob = (await import('@/components/auth/WelcomeBlob.vue')).default;
  const wrapper = mount(WelcomeBlob, { attachTo: document.body });
  mounted.push(wrapper);

  // Cross the 10ms sleep. Fixed.
  await vi.advanceTimersByTimeAsync(10);

  // Let the dynamic imports land. Each yield turns the real event loop and
  // advances the fake clock by zero, so a slow machine costs wall time here
  // and nothing else.
  for (let i = 0; i < 500; i += 1) {
    if (avatar.switchRenderer.mock.calls.length > before) break;
    await vi.advanceTimersByTimeAsync(0);
  }
  if (avatar.switchRenderer.mock.calls.length === before) {
    throw new Error('WelcomeBlob never armed its randomize loop');
  }

  // Settle the first frame. Fixed.
  await vi.advanceTimersByTimeAsync(64);
  return wrapper;
}

beforeEach(() => {
  vi.useFakeTimers();
  avatar.switchRenderer.mockClear();
  avatar.setSkin.mockClear();
  avatar.setScale.mockClear();
  avatar.setWireframe.mockClear();
  scene.resize.mockClear();
  position.reset.mockClear();
  position.refresh.mockClear();
  analyser.smoothingTimeConstant = 0.35;
  // Faster than the pill offers: every simulated second is sixty frames of work.
  useWelcomeRandomizer().intervalMs.value = 1_000;
});

afterEach(async () => {
  while (mounted.length) mounted.pop()?.unmount();
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
  // The rate is a real app singleton: hand it back on the default rather than
  // leaving it wherever the last test put it. Harmless under per-file module
  // isolation, a landmine the day anyone takes vitest's `isolate: false` hint.
  useWelcomeRandomizer().intervalMs.value = DEFAULT_INTERVAL_MS;
});

describe('the welcome blob timer', () => {
  it('randomizes at the rate the pill sets', async () => {
    await mountBlob();
    // One on arrival, so the screen never opens on the same avatar twice.
    const onArrival = avatar.switchRenderer.mock.calls.length;
    expect(onArrival).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(3_000);

    expect(avatar.switchRenderer.mock.calls.length - onArrival).toBe(3);
  });

  it('re-arms at the new rate rather than finishing the old interval', async () => {
    await mountBlob();
    const { intervalMs } = useWelcomeRandomizer();

    await vi.advanceTimersByTimeAsync(900);
    intervalMs.value = 2_000; // 100ms before the pending tick would have fired
    await vi.advanceTimersByTimeAsync(0);
    const baseline = avatar.switchRenderer.mock.calls.length;

    // The old 1s tick is gone: nothing at 900ms + 100ms.
    await vi.advanceTimersByTimeAsync(1_100);
    expect(avatar.switchRenderer.mock.calls.length).toBe(baseline);

    // The new 2s one fires on its own schedule.
    await vi.advanceTimersByTimeAsync(900);
    expect(avatar.switchRenderer.mock.calls.length).toBe(baseline + 1);
  });

  it('keeps the avatar it arrived with, because those changes can only be cuts', async () => {
    // Stay on blob-xyz: the eye path never calls setSkin, and a 1-in-20 roll
    // onto it would make this file fail for a reason it is not measuring.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await mountBlob();
      expect(avatar.setSkin).toHaveBeenCalledTimes(1);

      // High enough to roll the eye and the wireframe, were anything rolling.
      random.mockReturnValue(0.99);
      await vi.advanceTimersByTimeAsync(3_000);

      expect(avatar.setSkin).toHaveBeenCalledTimes(1);
      expect(avatar.setWireframe).toHaveBeenCalledTimes(1);
      expect(avatar.switchRenderer).not.toHaveBeenCalledWith('eye-iris');
    } finally {
      random.mockRestore();
    }
  });

  it('stops randomizing once the login screen is gone', async () => {
    const wrapper = await mountBlob();

    mounted.pop();
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(0);
    const afterUnmount = avatar.switchRenderer.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);

    expect(avatar.switchRenderer.mock.calls.length).toBe(afterUnmount);
  });

  it('turns on wireframe when the 1-in-8 roll lands', async () => {
    // High enough for `pickWelcomeWireframe`, still below the eye-iris threshold.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    try {
      await mountBlob();
      expect(avatar.setWireframe).toHaveBeenCalledWith(true);
    } finally {
      random.mockRestore();
    }
  });

  it('recenters and rescales when the canvas is resized', async () => {
    // Stay on blob-xyz: eye-iris has no `position.reset()`, and a 1-in-20 roll
    // onto the eye is what made this fail in CI.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await mountBlob();
      avatar.setScale.mockClear();
      position.reset.mockClear();
      scene.resize.mockClear();

      window.dispatchEvent(new Event('resize'));

      expect(position.reset).toHaveBeenCalled();
      expect(scene.resize).toHaveBeenCalled();
      expect(avatar.setScale).toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it('does not leave a watcher driving a disposed kwami', async () => {
    const wrapper = await mountBlob();
    mounted.pop();
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(0);
    const afterUnmount = avatar.switchRenderer.mock.calls.length;

    // A later rate change must not re-arm a timer for a screen that is gone.
    useWelcomeRandomizer().cycleInterval();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(avatar.switchRenderer.mock.calls.length).toBe(afterUnmount);
  });
});

describe('the welcome analyser', () => {
  it('raises the smoothing the SDK left at 0.35', async () => {
    await mountBlob();

    // The first animation frame runs synchronously inside onMounted, so this
    // does not wait on rAF.
    expect(analyser.smoothingTimeConstant).toBe(0.72);
  });

  it('leaves it raised rather than re-applying a value that drifted', async () => {
    await mountBlob();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(analyser.smoothingTimeConstant).toBe(0.72);
  });

  /**
   * The trap this guards: the workspace kwami's analyser carries the agent's
   * LiveKit voice and needs the SDK's 0.35 to stay on syllables, so the two
   * values must not be unified. If someone hoists them into one shared
   * constant, whichever side loses goes quiet rather than red — this is the
   * half that can at least fail loudly.
   */
  it('does not settle for the SDK default', async () => {
    await mountBlob();

    expect(analyser.smoothingTimeConstant).not.toBe(0.35);
  });
});
