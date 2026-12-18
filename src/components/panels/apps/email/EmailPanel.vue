<script setup lang="ts">
import { ref, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BasePanel from '@/components/ui/BasePanel.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { panelIcons } from '@/constants/panel-icons';
import { useEmailStore } from '@/stores/email';
import { useWorkspaceStore } from '@/stores/workspace';
import EmailActivation from './EmailActivation.vue';
import SmartHubInbox from './SmartHubInbox.vue';
import EmailThread from './EmailThread.vue';
import EmailCompose from './EmailCompose.vue';

const { t } = useI18n();
const emailStore = useEmailStore();
const workspaceStore = useWorkspaceStore();

type View = 'loading' | 'error' | 'activation' | 'inbox' | 'thread' | 'compose';
const currentView = ref<View>('loading');
const replyContext = ref<{ to: string; subject: string } | null>(null);

async function loadAccount() {
  currentView.value = 'loading';
  const kwamiId = workspaceStore.activeWorkspaceId;
  // Still loading: the watch below asks again once there is a kwami to activate for.
  if (!kwamiId) return;
  await emailStore.fetchAccount();
  // Switched kwami meanwhile: that one's load decides the view.
  if (kwamiId !== workspaceStore.activeWorkspaceId) return;
  if (emailStore.isActivated) currentView.value = 'inbox';
  else currentView.value = emailStore.accountError ? 'error' : 'activation';
}

function handleSelectConversation(address: string) {
  emailStore.selectConversation(address);
  currentView.value = 'thread';
}

function handleCompose() {
  replyContext.value = null;
  currentView.value = 'compose';
}

function handleBack() {
  emailStore.selectConversation(null);
  emailStore.selectMessage(null);
  replyContext.value = null;
  currentView.value = 'inbox';
}

function handleDeactivated() {
  currentView.value = 'activation';
}

watch(
  () => workspaceStore.activeWorkspaceId,
  () => {
    loadAccount();
  },
);

watch(
  () => emailStore.isActivated,
  (activated) => {
    if (activated && currentView.value === 'activation') {
      currentView.value = 'inbox';
    }
  },
);

onMounted(() => {
  loadAccount();
});
</script>

<template>
  <BasePanel
    :title="t('sidebar.panels.email')"
    :icon="panelIcons.email"
    :no-padding="!['loading', 'error', 'activation'].includes(currentView)"
  >
    <div v-if="currentView === 'loading'" key="loading" class="center-state">
      <iconify-icon icon="ph:spinner-gap-bold" class="spin loading-icon"></iconify-icon>
    </div>

    <div v-if="currentView === 'error'" key="error" class="center-state error-state" role="alert">
      <p>{{ t('email.inbox.loadError') }}</p>
      <BaseButton size="sm" icon="ph:arrow-clockwise" @click="loadAccount">
        {{ t('email.inbox.retry') }}
      </BaseButton>
    </div>

    <EmailActivation v-if="currentView === 'activation'" key="activation" />

    <SmartHubInbox
      v-if="currentView === 'inbox'"
      key="inbox"
      @select-conversation="handleSelectConversation"
      @compose="handleCompose"
      @deactivated="handleDeactivated"
    />

    <EmailThread v-if="currentView === 'thread'" key="thread" @back="handleBack" />

    <EmailCompose
      v-if="currentView === 'compose'"
      key="compose"
      :reply-to="replyContext"
      @back="handleBack"
    />
  </BasePanel>
</template>

<style scoped>
.center-state {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 60px;
  grid-column: 1 / -1;
}

.error-state {
  flex-direction: column;
  gap: 12px;
  color: var(--text-muted);
}

.loading-icon {
  font-size: 28px;
  color: var(--accent-primary);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
