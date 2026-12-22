/** Past conversations live only in this browser: each kwami has its own, and they go with their owner. */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type { User } from '@supabase/supabase-js';
import { useTranscriptionState } from '@/composables/useTranscriptionState';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';

const STORAGE_KEY = 'kwami.transcription.v1';
const ANA = { id: 'ana' } as User;

let state: ReturnType<typeof useTranscriptionState>;

async function use(user: User | null, kwamiId: string) {
  useAuthStore().user = user;
  useWorkspaceStore().activeWorkspaceId = kwamiId;
  await nextTick();
}

/** One whole call with the active kwami. */
function talk(kwamiId: string, text: string) {
  window.dispatchEvent(
    new CustomEvent('kwami:sessionPrepare', { detail: { memoryUserId: `kwami_ana_${kwamiId}` } }),
  );
  window.dispatchEvent(new CustomEvent('kwami:connected'));
  window.dispatchEvent(
    new CustomEvent('kwami:message', { detail: { role: 'assistant', content: text } }),
  );
  window.dispatchEvent(new CustomEvent('kwami:disconnected'));
}

const listed = () => state.sessionsForKwami.value.map((s) => s.messages[0]?.content);

// The state is one for the whole app, so it is bound once, to one pinia.
beforeAll(() => {
  setActivePinia(createPinia());
  state = useTranscriptionState();
});

beforeEach(async () => {
  await use(null, '');
  await use(ANA, 'k1');
  talk('k1', 'one');
});

describe('past conversations', () => {
  it('leave the list when they are deleted, and the screen too', () => {
    expect(listed()).toEqual(['one']);
    state.deleteHistorySession(state.sessionsForKwami.value[0]!.id);
    expect(listed()).toEqual([]);
    expect(state.messages.value).toEqual([]);
  });

  it('are the active kwami’s, without waiting for a call', async () => {
    await use(ANA, 'k2');
    expect(listed()).toEqual([]);
    expect(state.messages.value).toEqual([]);
    talk('k2', 'two');
    expect(listed()).toEqual(['two']);
    await use(ANA, 'k1');
    expect(listed()).toEqual(['one']);
  });

  it('stay with the kwami of the call when another is picked halfway', async () => {
    window.dispatchEvent(
      new CustomEvent('kwami:sessionPrepare', { detail: { memoryUserId: 'kwami_ana_k1' } }),
    );
    window.dispatchEvent(new CustomEvent('kwami:connected'));
    await use(ANA, 'k2');
    window.dispatchEvent(
      new CustomEvent('kwami:message', { detail: { role: 'assistant', content: 'halfway' } }),
    );
    expect(state.messages.value.map((m) => m.content)).toEqual(['halfway']);
    window.dispatchEvent(new CustomEvent('kwami:disconnected'));
    expect(listed()).toEqual([]);
    await use(ANA, 'k1');
    expect(listed()).toContain('halfway');
  });

  it('are erased from the browser on sign-out', async () => {
    expect(localStorage.getItem(STORAGE_KEY)).toContain('one');
    await use(null, '');
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('one');
    expect(state.messages.value).toEqual([]);
  });

  it('left behind by someone else are erased at the next sign-in', async () => {
    await use(null, '');
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        byKwami: {
          kwami_bea_k9: [{ id: 'b', createdAt: 1, messages: [] }],
          kwami_ana_k1: [{ id: 'a', createdAt: 1, messages: [] }],
        },
      }),
    );
    await use(ANA, 'k1');
    expect(state.sessionsForKwami.value.map((s) => s.id)).toEqual(['a']);
    expect(localStorage.getItem(STORAGE_KEY)).not.toContain('kwami_bea_k9');
  });
});
