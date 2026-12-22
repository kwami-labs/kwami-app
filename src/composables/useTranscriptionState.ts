import { ref, reactive, computed, effectScope, watch } from 'vue';
import { useKwami } from '@/composables/useKwami';
import { useAuthStore } from '@/stores/auth';

export interface TranscriptionMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

export interface TranscriptionSessionRecord {
  id: string;
  createdAt: number;
  endedAt?: number;
  messages: TranscriptionMessage[];
}

const STORAGE_KEY = 'kwami.transcription.v1';

type PersistedStore = {
  version: number;
  byKwami: Record<string, TranscriptionSessionRecord[]>;
};

function loadStore(): PersistedStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: 1, byKwami: {} };
    const p = JSON.parse(raw) as PersistedStore;
    if (!p || typeof p.byKwami !== 'object') return { version: 1, byKwami: {} };
    return p;
  } catch {
    return { version: 1, byKwami: {} };
  }
}

/** localStorage is not reactive: the session list reads this to know it changed. */
const storeRevision = ref(0);

function saveStore(store: PersistedStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* quota / private mode */
  }
  storeRevision.value++;
}

function sessionTitle(createdAt: number): string {
  return new Date(createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Live conversation buffer (current voice session)
const liveMessages = ref<TranscriptionMessage[]>([]);
const interimTranscript = ref<string | null>(null);
const isConnected = ref(false);
/** Whose live session this is. It stays put if another kwami is picked mid-call. */
const currentKwamiKey = ref<string>('');
/** Whose past sessions are listed: always the active kwami's. */
const activeKwamiKey = ref<string>('');
const liveSessionId = ref<string | null>(null);
const viewingHistoryId = ref<string | null>(null);
const historySnapshot = ref<TranscriptionMessage[]>([]);

const indicators = reactive({
  user: false,
  agent: false,
});

/** Shown in the panel: live feed or a read-only historical snapshot */
const messages = computed(() =>
  viewingHistoryId.value ? historySnapshot.value : liveMessages.value,
);

const sessionsForKwami = computed((): TranscriptionSessionRecord[] => {
  const k = activeKwamiKey.value;
  void storeRevision.value;
  if (!k) return [];
  const store = loadStore();
  return [...(store.byKwami[k] ?? [])].sort((a, b) => b.createdAt - a.createdAt);
});

function persistLiveSessionNow(): void {
  if (!currentKwamiKey.value || !liveSessionId.value) return;
  const store = loadStore();
  const k = currentKwamiKey.value;
  const list = store.byKwami[k] ?? [];
  const idx = list.findIndex((s) => s.id === liveSessionId.value);
  if (idx === -1) return;
  const prev = list[idx]!;
  list[idx] = {
    id: prev.id,
    createdAt: prev.createdAt,
    endedAt: prev.endedAt,
    messages: liveMessages.value.map((m) => ({ ...m })),
  };
  store.byKwami[k] = list;
  saveStore(store);
}

function ensureLiveSessionInStore(): void {
  const k = currentKwamiKey.value;
  const sid = liveSessionId.value;
  if (!k || !sid) return;
  const store = loadStore();
  const list = store.byKwami[k] ?? [];
  if (!list.some((s) => s.id === sid)) {
    list.unshift({
      id: sid,
      createdAt: Date.now(),
      messages: [],
    });
    store.byKwami[k] = list;
    saveStore(store);
  }
}

function beginNewLiveSession(kwamiKey: string): void {
  currentKwamiKey.value = kwamiKey;
  viewingHistoryId.value = null;
  historySnapshot.value = [];
  liveSessionId.value = crypto.randomUUID();
  liveMessages.value = [];
  interimTranscript.value = null;
  ensureLiveSessionInStore();
}

function finalizeLiveSession(): void {
  const k = currentKwamiKey.value;
  const sid = liveSessionId.value;
  if (!k || !sid) return;
  const store = loadStore();
  const list = store.byKwami[k] ?? [];
  const idx = list.findIndex((s) => s.id === sid);
  if (idx !== -1) {
    const prev = list[idx]!;
    list[idx] = {
      id: prev.id,
      createdAt: prev.createdAt,
      endedAt: Date.now(),
      messages: liveMessages.value.map((m) => ({ ...m })),
    };
    store.byKwami[k] = list;
    saveStore(store);
  }
}

/** Drops the conversation on screen, without touching what is stored. */
function forgetLiveSession(): void {
  liveSessionId.value = null;
  liveMessages.value = [];
  interimTranscript.value = null;
}

function showKwami(kwamiKey: string): void {
  activeKwamiKey.value = kwamiKey;
  returnToLiveView();
  // The last call was another kwami's. One still going stays: it is what is being said now.
  if (!isConnected.value && currentKwamiKey.value !== kwamiKey) forgetLiveSession();
}

/**
 * What was said is kept only in this browser, so it leaves with the person who said it: on
 * sign-out, and at the next sign-in for anyone else's that was left behind.
 */
function keepOnlyUser(userId: string | null): void {
  const store = loadStore();
  for (const k of Object.keys(store.byKwami)) {
    if (!userId || !k.startsWith(`kwami_${userId}`)) delete store.byKwami[k];
  }
  saveStore(store);
  if (!userId) {
    returnToLiveView();
    forgetLiveSession();
  }
}

let listenersAttached = false;

function updateIndicators(state: 'idle' | 'listening' | 'thinking' | 'speaking') {
  indicators.user = false;
  indicators.agent = false;
  switch (state) {
    case 'listening':
      indicators.user = true;
      break;
    case 'speaking':
      indicators.agent = true;
      break;
  }
}

/**
 * The transcript arrives a sentence at a time, so one thing said with a pause in it read
 * as several messages. With nothing from the assistant between them, they are one.
 */
const SAME_MESSAGE_MS = 30_000;

function addMessage(role: 'user' | 'assistant' | 'system', content: string) {
  const now = Date.now();
  const last = liveMessages.value.at(-1);
  if (role === 'user' && last?.role === 'user' && now - last.timestamp < SAME_MESSAGE_MS) {
    const joined: TranscriptionMessage = {
      role,
      content: `${last.content} ${content}`,
      timestamp: now,
    };
    liveMessages.value = [...liveMessages.value.slice(0, -1), joined];
  } else {
    liveMessages.value = [...liveMessages.value, { role, content, timestamp: now }];
  }
  if (viewingHistoryId.value) {
    viewingHistoryId.value = null;
    historySnapshot.value = [];
  }
  persistLiveSessionNow();
  if (role === 'user') {
    updateIndicators('thinking');
    interimTranscript.value = null;
  } else if (role === 'assistant') {
    updateIndicators('listening');
  }
}

function clearMessages(): void {
  liveMessages.value = [];
  if (liveSessionId.value && currentKwamiKey.value) {
    const store = loadStore();
    const k = currentKwamiKey.value;
    const list = store.byKwami[k] ?? [];
    const idx = list.findIndex((s) => s.id === liveSessionId.value);
    if (idx !== -1) {
      const prev = list[idx]!;
      list[idx] = { id: prev.id, createdAt: prev.createdAt, endedAt: prev.endedAt, messages: [] };
      store.byKwami[k] = list;
      saveStore(store);
    }
  }
}

function openHistorySession(sessionId: string): void {
  const rec = sessionsForKwami.value.find((s) => s.id === sessionId);
  if (!rec) return;

  let rows = rec.messages.map((m) => ({ ...m }));
  // Stored copy may be empty until first message; live buffer may have newer lines.
  if (sessionId === liveSessionId.value && rows.length === 0 && liveMessages.value.length > 0) {
    rows = liveMessages.value.map((m) => ({ ...m }));
  }

  viewingHistoryId.value = sessionId;
  historySnapshot.value = rows;
}

function returnToLiveView(): void {
  viewingHistoryId.value = null;
  historySnapshot.value = [];
}

function deleteHistorySession(sessionId: string): void {
  const store = loadStore();
  for (const k of Object.keys(store.byKwami)) {
    store.byKwami[k] = (store.byKwami[k] ?? []).filter((s) => s.id !== sessionId);
  }
  saveStore(store);
  if (viewingHistoryId.value === sessionId) {
    returnToLiveView();
  }
  // Just ended and still on screen: deleting it takes it from there too.
  if (liveSessionId.value === sessionId) forgetLiveSession();
}

// Global event listeners — attach once, never detach
function attachGlobalListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  // Detached: whichever component calls first must not take these down when it unmounts.
  effectScope(true).run(() => {
    const authStore = useAuthStore();
    const { memoryUserId } = useKwami();
    watch(memoryUserId, showKwami, { immediate: true });
    watch(
      () => authStore.userId,
      (userId, previous) => {
        // At boot nobody is signed in yet: that is not a sign-out.
        if (userId || previous) keepOnlyUser(userId ?? null);
      },
      { immediate: true },
    );
  });

  window.addEventListener('kwami:message', (e: Event) => {
    const detail = (e as CustomEvent).detail as { role: string; content: string };
    if (!detail?.content) return;
    addMessage(detail.role as 'user' | 'assistant' | 'system', detail.content);
  });

  window.addEventListener('kwami:sessionPrepare', (e: Event) => {
    const mid =
      ((e as CustomEvent).detail as { memoryUserId?: string } | undefined)?.memoryUserId ??
      'default';
    beginNewLiveSession(mid);
  });

  window.addEventListener('kwami:connected', () => {
    isConnected.value = true;
    updateIndicators('listening');
  });

  window.addEventListener('kwami:connectFailed', () => {
    finalizeLiveSession();
    forgetLiveSession();
  });

  window.addEventListener('kwami:disconnected', () => {
    isConnected.value = false;
    updateIndicators('idle');
    interimTranscript.value = null;
    finalizeLiveSession();
  });

  window.addEventListener('kwami:stateChanged', (e: Event) => {
    updateIndicators((e as CustomEvent).detail);
  });

  window.addEventListener('kwami:interim', (e: Event) => {
    interimTranscript.value = (e as CustomEvent).detail as string;
  });
}

export function useTranscriptionState() {
  attachGlobalListeners();

  return {
    messages,
    liveMessages,
    interimTranscript,
    isConnected,
    indicators,
    sessionsForKwami,
    liveSessionId,
    viewingHistoryId,
    sessionTitle,
    addMessage,
    clearMessages,
    updateIndicators,
    openHistorySession,
    returnToLiveView,
    deleteHistorySession,
  };
}
