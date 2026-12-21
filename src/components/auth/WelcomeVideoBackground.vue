<script setup lang="ts">
/**
 * The login screen's video backdrop.
 *
 * One clip from `useWelcomeBackground` (the film-strip menu / double-click
 * shuffle), whatever record is on. A record's own YouTube video used to take
 * the screen: film and music-video footage has no place behind a login.
 *
 * A plain `<video>` for the stock clips, not the workspace's Three.js
 * composite -- see `useWelcomeBackground` for why the two paths are separate.
 *
 * No `crossorigin` on the stock clip: unlike the workspace's composite, which
 * reads frames into a canvas and so needs an untainted source, this element
 * only ever paints itself.
 *
 * The scrim above the picture is not decoration. The clips are arbitrary
 * photography: a snowy peak is near-white, a night city is near-black, and
 * the wordmark, the tagline and the glass card all have to stay readable
 * over either. The scrim pins the backdrop to a known luminance so the
 * `--auth-*` text tokens keep the contrast they were chosen for.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useWelcomeBackground } from '@/composables/useWelcomeBackground';
import { useWelcomeSoundtrack } from '@/composables/useSoundtrack';

const { video, shuffle } = useWelcomeBackground();
const { isPlaying, currentTrack } = useWelcomeSoundtrack();

const videoEl = ref<HTMLVideoElement | null>(null);
/** A clip that will not load must not leave a half-painted screen behind. */
const failed = ref(false);

/**
 * A full-bleed moving backdrop is the clearest case there is for honouring
 * `prefers-reduced-motion`, so the clip holds on its first frame instead. The
 * picture the user asked for is still there; only the motion is dropped.
 */
const reducedMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

const stillOnly = ref(reducedMotion?.matches ?? false);

const showStock = computed(() => Boolean(video.value) && !failed.value);

function shouldPlayClip(): boolean {
  if (stillOnly.value) return false;
  if (isPlaying.value) return true;
  // A paused crate owns the picture: the pill is play/pause for both.
  if (currentTrack.value) return false;
  // Nothing on the deck: a chosen stock clip may move on its own.
  return true;
}

function syncStockPlayback() {
  const el = videoEl.value;
  if (!el) return;
  if (shouldPlayClip()) void el.play().catch(() => {});
  else el.pause();
}

function onMotionPreferenceChange(event: MediaQueryListEvent) {
  stillOnly.value = event.matches;
  syncStockPlayback();
}

reducedMotion?.addEventListener('change', onMotionPreferenceChange);
onBeforeUnmount(() => {
  reducedMotion?.removeEventListener('change', onMotionPreferenceChange);
});

watch(
  () => video.value?.url,
  () => {
    failed.value = false;
    // `src` is bound, but a `<video>` already holding a failed source needs an
    // explicit load() before it will try the new one.
    void videoEl.value?.load();
  },
);

watch(
  [isPlaying, currentTrack, stillOnly],
  () => {
    // Play on a gradient rolls a clip, so the scene moves with the music.
    if ((isPlaying.value || currentTrack.value) && !video.value) {
      shuffle();
    }
    syncStockPlayback();
  },
  { immediate: true, flush: 'post' },
);

function onLoadedData() {
  syncStockPlayback();
}
</script>

<template>
  <div v-if="showStock" class="video-bg" aria-hidden="true">
    <video
      ref="videoEl"
      class="video-bg__clip"
      :src="video?.url"
      :autoplay="!stillOnly && !currentTrack"
      loop
      muted
      playsinline
      preload="auto"
      @loadeddata="onLoadedData"
      @error="failed = true"
    ></video>
    <div class="video-bg__scrim"></div>
  </div>
</template>

<style scoped>
.video-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}

.video-bg__clip {
  width: 100%;
  height: 100%;
  object-fit: cover;
  /* The clips are 24-30fps stock footage; a short fade hides the first frame
     landing before the decoder has settled. */
  animation: video-bg-in 700ms ease both;
}

.video-bg__scrim {
  position: absolute;
  inset: 0;
  background: var(--auth-video-scrim);
}

@keyframes video-bg-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .video-bg__clip {
    animation: none;
  }
}
</style>
