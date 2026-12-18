<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PanelSection from '@/components/ui/PanelSection.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseInput from '@/components/ui/BaseInput.vue';
import { api, ApiError } from '@/lib/apiClient';
import { openConsent } from '@/lib/openConsent';
import { isTauri } from '@/lib/platform';
import { useWorkspaceStore } from '@/stores/workspace';

interface GoogleAccount {
  email: string;
  needs_reconnect: boolean;
  missing_scopes: string[];
}

interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  accounts: GoogleAccount[];
}

/** Long enough to read the consent page, not so long it keeps asking for nothing. */
const WAIT_STEP_MS = 3000;
const WAIT_LIMIT_MS = 180_000;

const { t } = useI18n();
const workspaceStore = useWorkspaceStore();

/** Null until the API has answered: "not asked yet" must not read as "not configured". */
const google = ref<GoogleStatus | null>(null);
const googleError = ref('');
const notifyTo = ref('');
/** What is saved already. A different number has to be confirmed with a code sent to it. */
const savedNumber = ref('');
const notifyCode = ref('');
const notifyProof = ref('');
const notifyChannel = ref('whatsapp');
/** Reports go out at the hours of the person reading this, not of the server's default. */
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const reportsEnabled = ref(false);
/** Saving what never loaded would overwrite the kwami's settings with blanks. */
const settingsLoaded = ref(false);
const busy = ref(false);
const message = ref('');
const googleMessage = ref('');
const waiting = ref(false);
/** False when the API behind this app has no such routes yet: nothing here could work. */
const available = ref(true);
let waitTimer: ReturnType<typeof setInterval> | undefined;

// A code is for the number it was sent to.
watch(notifyTo, () => {
  notifyProof.value = '';
  notifyCode.value = '';
});

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function stopWaiting() {
  clearInterval(waitTimer);
  waitTimer = undefined;
  waiting.value = false;
}

/** Back from the browser: the page there can only say it is done, so ask again here. */
async function refreshGoogle() {
  const before = JSON.stringify(google.value?.accounts);
  try {
    google.value = await api.get<GoogleStatus>('/google/status');
    googleError.value = '';
  } catch {
    return;
  }
  if (waiting.value && JSON.stringify(google.value.accounts) !== before) {
    stopWaiting();
    googleMessage.value = t('assistant.googleUpdated');
  }
}

function waitForGoogle() {
  stopWaiting();
  waiting.value = true;
  const startedAt = Date.now();
  waitTimer = setInterval(() => {
    if (Date.now() - startedAt >= WAIT_LIMIT_MS) stopWaiting();
    else void refreshGoogle();
  }, WAIT_STEP_MS);
}

/** False when the API has no such route, so there is nothing to show or load. */
async function loadGoogle(): Promise<boolean> {
  try {
    google.value = await api.get<GoogleStatus>('/google/status');
    googleError.value = '';
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    googleError.value = errorText(error);
  }
  return true;
}

async function load() {
  const kwamiId = workspaceStore.activeWorkspaceId;
  settingsLoaded.value = false;
  message.value = '';
  notifyTo.value = '';
  savedNumber.value = '';
  reportsEnabled.value = false;
  if (!kwamiId) return;
  available.value = await loadGoogle();
  if (!available.value) return;
  try {
    const { settings } = await api.get<{ settings: Record<string, unknown> }>(
      '/assistant/settings',
      { query: { kwami_id: kwamiId } },
    );
    // Another kwami was picked meanwhile: its own load is on the way.
    if (kwamiId !== workspaceStore.activeWorkspaceId) return;
    notifyTo.value = String(settings.notify_to ?? '');
    savedNumber.value = notifyTo.value;
    notifyChannel.value = String(settings.notify_channel ?? 'whatsapp');
    reportsEnabled.value = Boolean(settings.reports_enabled);
    settingsLoaded.value = true;
  } catch (error) {
    if (kwamiId === workspaceStore.activeWorkspaceId) message.value = errorText(error);
  }
}

async function connectGoogle() {
  const consent = openConsent();
  busy.value = true;
  googleMessage.value = '';
  try {
    const { url } = await api.post<{ url: string }>('/google/connect', {
      desktop: isTauri(),
    });
    await consent.go(url);
    waitForGoogle();
  } catch (error) {
    consent.cancel();
    googleMessage.value = errorText(error);
  } finally {
    busy.value = false;
  }
}

async function disconnectGoogle(email: string) {
  busy.value = true;
  googleMessage.value = '';
  try {
    await api.del('/google/account', { query: { account: email } });
    await refreshGoogle();
  } catch (error) {
    googleMessage.value = errorText(error);
  } finally {
    busy.value = false;
  }
}

async function save() {
  busy.value = true;
  message.value = '';
  const kwamiId = workspaceStore.activeWorkspaceId;
  const number = notifyTo.value.trim();
  try {
    if (number && number !== savedNumber.value && !notifyProof.value) {
      const { proof } = await api.post<{ proof: string }>('/assistant/settings/notify-code', {
        kwami_id: kwamiId,
        notify_to: number,
        notify_channel: notifyChannel.value,
      });
      if (kwamiId !== workspaceStore.activeWorkspaceId) return;
      notifyProof.value = proof;
      message.value = t('assistant.notifyCodeSent');
      return;
    }
    const answer = await api.put<{ settings?: { notify_to?: string | null } }>(
      '/assistant/settings',
      {
        kwami_id: kwamiId,
        notify_to: number || null,
        notify_channel: notifyChannel.value,
        timezone,
        reports_enabled: reportsEnabled.value,
        ...(notifyProof.value
          ? { notify_code: notifyCode.value.trim(), notify_proof: notifyProof.value }
          : {}),
      },
    );
    if (kwamiId !== workspaceStore.activeWorkspaceId) return;
    savedNumber.value = answer?.settings?.notify_to ?? number;
    notifyTo.value = savedNumber.value;
    notifyProof.value = '';
    notifyCode.value = '';
    message.value = t('assistant.saved');
  } catch (error) {
    message.value = errorText(error);
  } finally {
    busy.value = false;
  }
}

// Each kwami has its own reports and phone: the form follows whichever is active.
watch(() => workspaceStore.activeWorkspaceId, load, { immediate: true });

onMounted(() => {
  window.addEventListener('focus', refreshGoogle);
});

onUnmounted(() => {
  stopWaiting();
  window.removeEventListener('focus', refreshGoogle);
});
</script>

<template>
  <PanelSection v-if="available" :title="t('assistant.googleTitle')" icon="ph:google-logo-duotone">
    <template v-if="googleError">
      <p class="assistant-google-note" role="alert">
        {{ t('assistant.googleStatusFailed') }} {{ googleError }}
      </p>
      <BaseButton size="sm" variant="secondary" @click="loadGoogle">
        {{ t('assistant.googleRetry') }}
      </BaseButton>
    </template>
    <p v-else-if="google && !google.configured">{{ t('assistant.googleNotConfigured') }}</p>
    <template v-else-if="google">
      <p v-if="!google.accounts.length">{{ t('assistant.googleDisconnected') }}</p>
      <div v-for="account in google.accounts" :key="account.email" class="assistant-account">
        <p class="assistant-account__email">{{ account.email }}</p>
        <p v-if="account.needs_reconnect" class="assistant-account__warning" role="alert">
          {{ t('assistant.googleNeedsReconnect') }}
        </p>
        <p v-else-if="account.missing_scopes.length" class="assistant-account__warning">
          {{ t('assistant.googleMissingScopes') }}
        </p>
        <p v-else class="assistant-account__ready">{{ t('assistant.googleReady') }}</p>
        <div class="assistant-account__actions">
          <BaseButton
            v-if="account.needs_reconnect || account.missing_scopes.length"
            size="sm"
            :loading="busy"
            @click="connectGoogle"
          >
            {{ t('assistant.googleReconnect') }}
          </BaseButton>
          <BaseButton
            variant="secondary"
            size="sm"
            :loading="busy"
            @click="disconnectGoogle(account.email)"
          >
            {{ t('assistant.googleDisconnect') }}
          </BaseButton>
        </div>
      </div>
      <BaseButton size="sm" :loading="busy" @click="connectGoogle">
        {{
          google.accounts.length
            ? t('assistant.googleConnectAnother')
            : t('assistant.googleConnect')
        }}
      </BaseButton>
      <p v-if="waiting" class="assistant-google-note" role="status">
        {{ t('assistant.googleWaiting') }}
      </p>
      <p v-else-if="googleMessage" class="assistant-google-note" role="status">
        {{ googleMessage }}
      </p>
    </template>
  </PanelSection>

  <PanelSection
    v-if="available"
    :title="t('assistant.reportsTitle')"
    icon="ph:calendar-check-duotone"
  >
    <label class="assistant-row">
      <input v-model="reportsEnabled" type="checkbox" />
      <span>{{ t('assistant.reportsEnable') }}</span>
    </label>
    <BaseInput v-model="notifyTo" :label="t('assistant.notifyTo')" type="tel" block />
    <BaseInput
      v-if="notifyProof"
      v-model="notifyCode"
      :label="t('assistant.notifyCode')"
      inputmode="numeric"
      autocomplete="one-time-code"
      block
    />
    <label class="assistant-row">
      <span>{{ t('assistant.notifyChannel') }}</span>
      <select v-model="notifyChannel">
        <option value="whatsapp">WhatsApp</option>
        <option value="sms">SMS</option>
      </select>
    </label>
    <p class="assistant-google-note">{{ t('assistant.reportsTimezone', { timezone }) }}</p>
    <BaseButton size="sm" :loading="busy" :disabled="!settingsLoaded" @click="save">
      {{ t('assistant.save') }}
    </BaseButton>
    <p v-if="message" role="status">{{ message }}</p>
  </PanelSection>
</template>

<style scoped>
.assistant-account {
  margin-bottom: 0.75rem;
  padding: 0.75rem;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-md);
}

.assistant-account__email {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--text-primary);
}

.assistant-account__ready,
.assistant-google-note {
  margin: 0.25rem 0 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.assistant-account__warning {
  margin: 0.25rem 0 0;
  color: var(--warning);
  font-size: 0.8125rem;
}

.assistant-account__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.625rem;
}

.assistant-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
}
</style>
