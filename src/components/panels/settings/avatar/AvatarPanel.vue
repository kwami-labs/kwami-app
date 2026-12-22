<script setup lang="ts">
import { onMounted, onUnmounted, watch, computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { storeToRefs } from 'pinia';
import { useKwami } from '@/composables/useKwami';
import type { RendererType } from '@/stores/avatar';
import { useAvatarStore, type AvatarState } from '@/stores/avatar';
import { useBlobXyzStore } from '@/stores/avatar.blob-xyz';
import { useBlackHoleStore } from '@/stores/avatar.black-hole';
import BasePanel from '@/components/ui/BasePanel.vue';
import PanelSection from '@/components/ui/PanelSection.vue';
import { panelIcons } from '@/constants/panel-icons';
import BlobXyzSettings from './BlobXyzSettings.vue';
import BlackHoleSettings from './BlackHoleSettings.vue';
import EyeIrisSettings from './EyeIrisSettings.vue';
import JarvisSettings from './JarvisSettings.vue';
import ElevenSettings from './ElevenSettings.vue';
import ParticlesFaceSettings from './ParticlesFaceSettings.vue';

import { randomizeAvatarPanel } from '@/composables/avatar/randomizeAvatarPanel';
import { useWorkspaceStore } from '@/stores/workspace';
import { useKwamiConfigSync } from '@/composables/useKwamiConfigSync';
import type { KwamiConfig } from '@/composables/useKwamiConfigSync';

const { kwami } = useKwami();
const { t } = useI18n();
const workspaceStore = useWorkspaceStore();
const { getConfig } = useKwamiConfigSync();
const panelIcon = panelIcons.avatar ?? 'ph:ghost-duotone';
const avatarStore = useAvatarStore();
const blobStore = useBlobXyzStore();
const blackHoleStore = useBlackHoleStore();

// Use store state
const {
  rendererType,
  blobXyzPresets,
  blackHolePresets,
  eyeIrisPresets,
  jarvisPresets,
  elevenPresets,
} = storeToRefs(avatarStore);

// =====================================================
// HELPERS
// =====================================================

function getBlob() {
  return kwami.value?.avatar.getBlob();
}

// =====================================================
// COMPUTED
// =====================================================

const currentPresets = computed(() => {
  switch (rendererType.value) {
    case 'blob-xyz':
      return blobXyzPresets.value;
    case 'black-hole':
      return blackHolePresets.value;
    case 'eye-iris':
      return eyeIrisPresets.value;
    case 'jarvis':
      return jarvisPresets.value;
    case 'eleven':
      return elevenPresets.value;
    default:
      // No presets for this renderer. Returning blob's would show the wrong
      // grid, and clicking one sets preset.renderer — silently switching the
      // user away from the renderer they had selected.
      return [];
  }
});

// =====================================================
// PERSISTENCE WATCHERS
// =====================================================

// Every renderer's settings, saved to localStorage as they change
watch(
  () => avatarStore.getSnapshot(),
  () => avatarStore.saveSettings(),
  { deep: true },
);

// =====================================================
// ACTIONS
// =====================================================

// These only write the stores; App.vue keeps the avatar on screen in step with them.

function handleSwitchRenderer(type: RendererType) {
  avatarStore.setRendererType(type);
}

function handleReset() {
  const savedAvatar = workspaceStore.getActiveSavedConfig()?.avatar;
  const hasSavedAvatar =
    savedAvatar && typeof savedAvatar === 'object' && Object.keys(savedAvatar as object).length > 0;

  if (hasSavedAvatar) {
    avatarStore.applySnapshot(savedAvatar as Parameters<typeof avatarStore.applySnapshot>[0]);
  } else {
    avatarStore.reset();
    blobStore.resetAll();
    blackHoleStore.resetAll();
  }

  workspaceStore.updateActiveConfigLocal(JSON.parse(JSON.stringify(getConfig())) as KwamiConfig);
  avatarStore.saveSettings();
}

// =====================================================
// EVENT HANDLERS
// =====================================================

function onStateChanged(e: Event) {
  avatarStore.setActiveState((e as CustomEvent).detail as AvatarState);
}

// =====================================================
// DRAG ROTATION SYNC
// =====================================================

const isDragging = ref(false);
let dragAnimationFrame: number | null = null;
let lastMousePosition = { x: 0, y: 0 };

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function normalizeAngle(degrees: number): number {
  let normalized = degrees % 360;
  if (normalized < 0) normalized += 360;
  return normalized;
}

/**
 * The way the user turned the blob, the one thing the canvas knows and the store does not.
 *
 * Everything else goes from the store to the renderer only. Reading it back saved what the
 * renderer had made of it: a scale capped to this screen, a preset name it was never told.
 */
function readBlobRotation() {
  const mesh = getBlob()?.getMesh();
  if (!mesh) return;
  for (const axis of ['x', 'y', 'z'] as const) {
    blobStore.shape.position[axis] = Math.round(normalizeAngle(radToDeg(mesh.rotation[axis])));
  }
}

// For blob-xyz: sync from mesh rotation (blob has its own drag handlers)
function syncRotationFromMesh() {
  if (!isDragging.value) return;
  readBlobRotation();
  dragAnimationFrame = requestAnimationFrame(syncRotationFromMesh);
}

// Handle drag for non-blob renderers (they don't have built-in drag handlers)
function onCanvasMouseMove(e: MouseEvent) {
  if (!isDragging.value) return;

  const deltaX = e.clientX - lastMousePosition.x;
  const deltaY = e.clientY - lastMousePosition.y;
  lastMousePosition = { x: e.clientX, y: e.clientY };

  // For non-blob renderers, update orientation directly from mouse delta
  if (rendererType.value === 'black-hole') {
    blackHoleStore.orientation.y = normalizeAngle(blackHoleStore.orientation.y + deltaX * 0.5);
    blackHoleStore.orientation.x = normalizeAngle(blackHoleStore.orientation.x + deltaY * 0.5);
  }
}

function onCanvasMouseDown(e: MouseEvent) {
  if (e.button === 0) {
    isDragging.value = true;
    lastMousePosition = { x: e.clientX, y: e.clientY };
    // Only start animation frame for blob-xyz (which has its own drag handlers)
    if (rendererType.value === 'blob-xyz') {
      dragAnimationFrame = requestAnimationFrame(syncRotationFromMesh);
    }
  }
}

function onCanvasMouseUp() {
  isDragging.value = false;
  if (dragAnimationFrame !== null) {
    cancelAnimationFrame(dragAnimationFrame);
    dragAnimationFrame = null;
  }
}

function onCanvasMouseLeave() {
  if (isDragging.value) {
    isDragging.value = false;
    if (dragAnimationFrame !== null) {
      cancelAnimationFrame(dragAnimationFrame);
      dragAnimationFrame = null;
    }
  }
}

// =====================================================
// LIFECYCLE
// =====================================================

onMounted(() => {
  // The blob may have been dragged while this panel was closed.
  readBlobRotation();

  window.addEventListener('kwami:stateChanged', onStateChanged);

  // Add drag rotation sync listeners
  const canvas = document.getElementById('kwami-canvas');
  if (canvas) {
    canvas.addEventListener('mousedown', onCanvasMouseDown);
    canvas.addEventListener('mouseup', onCanvasMouseUp);
    canvas.addEventListener('mousemove', onCanvasMouseMove);
    canvas.addEventListener('mouseleave', onCanvasMouseLeave);
  }
  window.addEventListener('mouseup', onCanvasMouseUp);
});

onUnmounted(() => {
  window.removeEventListener('kwami:stateChanged', onStateChanged);

  // Remove drag rotation sync listeners
  const canvas = document.getElementById('kwami-canvas');
  if (canvas) {
    canvas.removeEventListener('mousedown', onCanvasMouseDown);
    canvas.removeEventListener('mouseup', onCanvasMouseUp);
    canvas.removeEventListener('mousemove', onCanvasMouseMove);
    canvas.removeEventListener('mouseleave', onCanvasMouseLeave);
  }
  window.removeEventListener('mouseup', onCanvasMouseUp);

  // Cancel any pending animation frame
  if (dragAnimationFrame !== null) {
    cancelAnimationFrame(dragAnimationFrame);
  }
});
</script>

<template>
  <BasePanel :icon="panelIcon" :title="t('avatar.title')">
    <!-- Avatar Type Selector -->
    <PanelSection :title="t('avatar.avatarType')" icon="ph:swap-duotone" collapsible>
      <p class="section-desc">{{ t('avatar.avatarTypeDesc') }}</p>
      <div class="renderer-selector">
        <label class="renderer-option" :class="{ active: rendererType === 'blob-xyz' }">
          <input
            type="radio"
            name="renderer"
            value="blob-xyz"
            :checked="rendererType === 'blob-xyz'"
            @change="handleSwitchRenderer('blob-xyz')"
          />
          <iconify-icon icon="ph:circle-wavy-duotone" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererBlob') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererBlobDesc') }}</span>
          </div>
        </label>
        <label class="renderer-option" :class="{ active: rendererType === 'black-hole' }">
          <input
            type="radio"
            name="renderer"
            value="black-hole"
            :checked="rendererType === 'black-hole'"
            @change="handleSwitchRenderer('black-hole')"
          />
          <iconify-icon icon="ph:circle-dashed-duotone" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererBlackHole') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererBlackHoleDesc') }}</span>
          </div>
        </label>
        <label class="renderer-option" :class="{ active: rendererType === 'eye-iris' }">
          <input
            type="radio"
            name="renderer"
            value="eye-iris"
            :checked="rendererType === 'eye-iris'"
            @change="handleSwitchRenderer('eye-iris')"
          />
          <iconify-icon icon="ph:eye-duotone" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererEyeIris') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererEyeIrisDesc') }}</span>
          </div>
        </label>
        <label class="renderer-option" :class="{ active: rendererType === 'jarvis' }">
          <input
            type="radio"
            name="renderer"
            value="jarvis"
            :checked="rendererType === 'jarvis'"
            @change="handleSwitchRenderer('jarvis')"
          />
          <iconify-icon icon="ph:crosshair-duotone" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererJarvis') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererJarvisDesc') }}</span>
          </div>
        </label>
        <label class="renderer-option" :class="{ active: rendererType === 'eleven' }">
          <input
            type="radio"
            name="renderer"
            value="eleven"
            :checked="rendererType === 'eleven'"
            @change="handleSwitchRenderer('eleven')"
          />
          <iconify-icon icon="ph:circle-half-duotone" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererEleven') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererElevenDesc') }}</span>
          </div>
        </label>
        <label class="renderer-option" :class="{ active: rendererType === 'particles-face' }">
          <input
            type="radio"
            name="renderer"
            value="particles-face"
            :checked="rendererType === 'particles-face'"
            @change="handleSwitchRenderer('particles-face')"
          />
          <iconify-icon icon="ph:dots-nine-bold" class="renderer-icon"></iconify-icon>
          <div class="renderer-content">
            <span class="renderer-label">{{ t('avatar.rendererParticles') }}</span>
            <span class="renderer-desc">{{ t('avatar.rendererParticlesDesc') }}</span>
          </div>
        </label>
      </div>
    </PanelSection>

    <!-- Presets -->
    <PanelSection :title="t('avatar.quickPresets')" icon="ph:magic-wand-duotone" collapsible>
      <p class="section-desc">{{ t('avatar.quickPresetsDesc') }}</p>
      <div class="presets-grid">
        <button
          v-for="preset in currentPresets"
          :key="preset.id"
          class="preset-btn"
          @click="avatarStore.applyPreset(preset.id)"
          :title="preset.name"
        >
          <iconify-icon :icon="preset.icon" class="preset-icon"></iconify-icon>
          <span class="preset-name">{{ preset.name }}</span>
        </button>
      </div>
      <div class="preset-actions">
        <button
          class="action-btn randomize"
          @click="randomizeAvatarPanel"
          :title="t('avatar.randomizeAllTitle')"
        >
          <iconify-icon icon="ph:dice-five-duotone"></iconify-icon>
          <span>{{ t('avatar.randomize') }}</span>
        </button>
        <button
          class="action-btn reset"
          @click="handleReset"
          :title="t('avatar.resetDefaultsTitle')"
        >
          <iconify-icon icon="ph:arrow-counter-clockwise-duotone"></iconify-icon>
          <span>{{ t('avatar.reset') }}</span>
        </button>
      </div>
    </PanelSection>

    <!-- Sub-components -->
    <BlobXyzSettings v-if="rendererType === 'blob-xyz'" />
    <BlackHoleSettings v-if="rendererType === 'black-hole'" />
    <EyeIrisSettings v-if="rendererType === 'eye-iris'" />
    <JarvisSettings v-if="rendererType === 'jarvis'" />
    <ElevenSettings v-if="rendererType === 'eleven'" />
    <ParticlesFaceSettings v-if="rendererType === 'particles-face'" />
  </BasePanel>
</template>

<style scoped>
/* Renderer Selector */
.renderer-selector {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 10px;
}

.renderer-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 12px;
  background: var(--surface-1);
  border: 1px solid transparent;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.renderer-option:hover {
  background: var(--surface-2);
  transform: translateY(-2px);
}

.renderer-option.active {
  background: var(--accent-glow);
  border-color: var(--accent-primary);
  box-shadow: 0 4px 20px var(--accent-glow);
}

.renderer-option input {
  display: none;
}

.renderer-icon {
  font-size: 26px;
  color: var(--text-secondary);
  transition: color 0.2s ease;
  flex-shrink: 0;
}

.renderer-option.active .renderer-icon {
  color: var(--accent-primary);
}

.renderer-option:hover .renderer-icon {
  color: var(--accent-primary);
}

.renderer-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.renderer-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.renderer-option.active .renderer-label {
  color: var(--text-primary);
}

.renderer-option:hover .renderer-label {
  color: var(--text-primary);
}

.renderer-desc {
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.renderer-option.active .renderer-desc {
  color: var(--text-secondary);
}

/* Presets Grid */
.presets-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.preset-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 8px;
  background: var(--surface-1);
  border: 1px solid transparent;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.preset-btn:hover {
  background: var(--surface-2);
  border-color: var(--accent-primary);
  transform: translateY(-2px);
}

.preset-btn:active {
  transform: translateY(0);
}

.preset-icon {
  font-size: 22px;
  color: var(--accent-primary);
}

.preset-name {
  font-size: 9px;
  font-weight: 500;
  color: var(--text-secondary);
  text-align: center;
  line-height: 1.2;
}

.preset-btn:hover .preset-name {
  color: var(--text-primary);
}

/* Preset Actions */
.preset-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--glass-border);
}

.action-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
  background: var(--surface-1);
  border: 1px solid var(--glass-border);
  border-radius: 8px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.action-btn iconify-icon {
  font-size: 16px;
}

.action-btn:hover {
  background: var(--surface-2);
  color: var(--text-primary);
  transform: translateY(-1px);
}

.action-btn.randomize:hover {
  border-color: var(--accent-primary);
  color: var(--accent-primary);
}

.action-btn.reset:hover {
  border-color: var(--warning);
  color: var(--warning);
}

/* Section Description */
.section-desc {
  font-size: 11px;
  color: var(--text-muted);
  margin: 0 0 12px 0;
  line-height: 1.4;
}
</style>
