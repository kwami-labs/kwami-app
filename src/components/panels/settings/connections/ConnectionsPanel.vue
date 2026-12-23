<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useToast } from 'vue-toastification';
import BaseButton from '@/components/ui/BaseButton.vue';
import PanelHeaderControls from '@/components/ui/PanelHeaderControls.vue';
import PanelSection from '@/components/ui/PanelSection.vue';
import { useConnectors, type Connector } from '@/composables/useConnectors';
import { CONNECTOR_CATEGORIES, connectorIcon } from '@/constants/connectors';
import { panelIcons } from '@/constants/panel-icons';
import { openConsent } from '@/lib/openConsent';
import { isTauri } from '@/lib/platform';

/** Long enough to sign in to a service, not so long it keeps asking for nothing. */
const WAIT_STEP_MS = 3000;
const WAIT_LIMIT_MS = 180_000;

const { t, te } = useI18n();
const toast = useToast();
const { connectors, enabled, loaded, failed, load, connect, disconnect } = useConnectors();

/** The app being connected or disconnected right now. */
const busy = ref('');
/** The app whose sign-in is open in another window. */
const waiting = ref('');
let timer: ReturnType<typeof setInterval> | undefined;

const groups = computed(() => {
  const known: readonly string[] = CONNECTOR_CATEGORIES;
  const categories = [...new Set([...known, ...connectors.value.map((c) => c.category)])];
  return categories
    .map((id) => ({
      id,
      title: te(`connectors.categories.${id}`) ? t(`connectors.categories.${id}`) : id,
      apps: connectors.value.filter((c) => c.category === id),
    }))
    .filter((group) => group.apps.length);
});

function stopWaiting() {
  clearInterval(timer);
  timer = undefined;
  waiting.value = '';
}

/** The sign-in ends in another window, which cannot say so here: ask. */
async function refresh() {
  await load();
  const app = connectors.value.find((c) => c.id === waiting.value);
  if (app?.connected && !app.needs_reconnect) {
    stopWaiting();
    toast.success(t('connectors.done', { name: app.name }));
  }
}

async function onConnect(app: Connector) {
  const consent = openConsent();
  busy.value = app.id;
  stopWaiting();
  try {
    const url = await connect(app.id, isTauri());
    if (!url) {
      consent.cancel();
      toast.success(t('connectors.done', { name: app.name }));
      return;
    }
    await consent.go(url);
    waiting.value = app.id;
    const startedAt = Date.now();
    timer = setInterval(() => {
      if (Date.now() - startedAt >= WAIT_LIMIT_MS) stopWaiting();
      else void refresh();
    }, WAIT_STEP_MS);
  } catch {
    consent.cancel();
    toast.error(t('connectors.failed', { name: app.name }));
  } finally {
    busy.value = '';
  }
}

async function onDisconnect(app: Connector) {
  busy.value = app.id;
  try {
    await disconnect(app.id);
  } catch {
    toast.error(t('connectors.loadFailed'));
  } finally {
    busy.value = '';
  }
}

onMounted(() => {
  void load();
  window.addEventListener('focus', refresh);
});

onUnmounted(() => {
  stopWaiting();
  window.removeEventListener('focus', refresh);
});
</script>

<template>
  <div class="panel-inner connections-panel">
    <div class="panel-header">
      <iconify-icon :icon="panelIcons.connections" class="panel-icon"></iconify-icon>
      <h2>{{ t('connectors.title') }}</h2>
      <PanelHeaderControls />
    </div>

    <div class="panel-body">
      <p class="connections-intro">{{ t('connectors.intro') }}</p>

      <div v-if="failed && !connectors.length" role="alert">
        <p class="connections-intro">{{ t('connectors.loadFailed') }}</p>
        <BaseButton size="sm" @click="load">{{ t('connectors.retry') }}</BaseButton>
      </div>
      <p v-else-if="loaded && !enabled" class="connections-intro" role="status">
        {{ t('connectors.disabled') }}
      </p>

      <template v-else>
        <PanelSection v-for="group in groups" :key="group.id" :title="group.title">
          <ul class="apps">
            <li v-for="app in group.apps" :key="app.id" class="app" :data-testid="`app-${app.id}`">
              <iconify-icon
                :icon="connectorIcon(app.id)"
                class="app-icon"
                aria-hidden="true"
              ></iconify-icon>
              <span class="app-text">
                <span class="app-name" translate="no">{{ app.name }}</span>
                <span v-if="waiting === app.id" class="app-note" role="status">
                  {{ t('connectors.waiting') }}
                </span>
                <span v-else-if="app.needs_reconnect" class="app-note warning" role="alert">
                  {{ t('connectors.needsReconnect', { name: app.name }) }}
                </span>
                <span v-else-if="app.connected" class="app-note ok">
                  {{ t('connectors.connected') }}
                </span>
              </span>
              <BaseButton
                v-if="!app.connected || app.needs_reconnect"
                size="sm"
                :loading="busy === app.id"
                :aria-label="t('connectors.connectApp', { name: app.name })"
                @click="onConnect(app)"
              >
                {{ app.needs_reconnect ? t('connectors.reconnect') : t('connectors.connect') }}
              </BaseButton>
              <BaseButton
                v-if="app.connected"
                variant="ghost"
                size="sm"
                :loading="busy === app.id"
                :aria-label="t('connectors.disconnectApp', { name: app.name })"
                @click="onDisconnect(app)"
              >
                {{ t('connectors.disconnect') }}
              </BaseButton>
            </li>
          </ul>
        </PanelSection>
        <p v-if="groups.length" class="connections-intro">{{ t('connectors.approvals') }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* Outside a section: the body has no side padding, and lays its children in columns. */
.panel-body > :is(p, [role='alert']) {
  grid-column: 1 / -1;
  margin: 0.5rem 20px 0.75rem;
}

.connections-intro {
  margin: 0 0 0.75rem;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--text-secondary);
}

.apps {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.app {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0.625rem;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-md);
  background: var(--surface-1);
}

.app-icon {
  flex: none;
  font-size: 1.25rem;
  color: var(--text-primary);
}

.app-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.app-name {
  font-size: 0.875rem;
  color: var(--text-primary);
}

.app-note {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.app-note.ok {
  color: var(--success);
}

.app-note.warning {
  color: var(--warning);
}
</style>
