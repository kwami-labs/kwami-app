/**
 * The Memory panel's edits: what is sent when an entity is saved, and a removal that
 * belongs to the kwami it was made for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises } from '@vue/test-utils';
import { mountWithPinia } from '../helpers/mount';
import { i18n, setLocale } from '../../src/i18n';
import { useAuthStore } from '../../src/stores/auth';
import { useWorkspaceStore } from '../../src/stores/workspace';
import { useVoiceStore } from '../../src/stores/voice';
import MemoryPanel from '../../src/components/panels/settings/memory/MemoryPanel.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
}));
const toast = vi.hoisted(() =>
  Object.assign(
    vi.fn(() => 1),
    { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
  ),
);
vi.mock('vue-toastification', async (original) => ({
  ...(await original<typeof import('vue-toastification')>()),
  useToast: () => toast,
}));

enableAutoUnmount(afterEach);
const t = i18n.global.t;

const ADA = { uuid: 'n-1', name: 'Ada', summary: 'An engineer.', labels: ['Person'] };

async function open(tab: 'facts' | 'entities') {
  const panel = mountWithPinia(MemoryPanel, {
    global: {
      plugins: [i18n],
      stubs: { PanelHeaderControls: true, MemoryGraph: true, ReorganizePreview: true },
    },
  });
  useAuthStore().user = { id: 'user-1' } as never;
  useWorkspaceStore().activeWorkspaceId = 'one';
  useVoiceStore().memoryUI.activeTab = tab;
  await flushPromises();
  return panel;
}

beforeEach(() => {
  setLocale('en');
  vi.clearAllMocks();
  api.patch.mockResolvedValue({});
  api.del.mockResolvedValue(undefined);
  api.get.mockImplementation(async (path: string) => {
    if (path.endsWith('/nodes')) return { nodes: [{ ...ADA }], total: 1, has_more: false };
    if (path.endsWith('/edges'))
      return { edges: [{ uuid: 'e-1', fact: `From ${path}` }], total: 1, has_more: false };
    if (path.endsWith('/sessions')) return { sessions: [], next_offset: null };
    return {};
  });
});
afterEach(() => vi.useRealTimers());

describe('editing an entity', () => {
  async function edit(summary: string, removeLabel = false) {
    const panel = await open('entities');
    await panel.get('.entity-item .edit-btn').trigger('click');
    await panel.get('.edit-textarea').setValue(summary);
    if (removeLabel) await panel.get('.chip-remove').trigger('click');
    await panel.get('.edit-actions-row .save-btn').trigger('click');
    await flushPromises();
    return panel;
  }

  it('sends the new summary, and not the labels nobody touched', async () => {
    const panel = await edit('A mathematician.');
    expect(api.patch).toHaveBeenCalledWith('/memory/kwami_user-1_one/node/n-1', {
      name: 'Ada',
      summary: 'A mathematician.',
    });
    expect(panel.get('.entity-summary').text()).toBe('A mathematician.');
  });

  it('an emptied summary and label list are sent as empty', async () => {
    await edit('', true);
    expect(api.patch.mock.calls[0]![1]).toEqual({ name: 'Ada', summary: '', labels: [] });
  });

  it('puts the entity back when it was not saved', async () => {
    api.patch.mockRejectedValue(new Error('500'));
    const panel = await edit('A mathematician.');
    expect(panel.get('.entity-summary').text()).toBe('An engineer.');
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('removing with undo', () => {
  it('deletes after the undo, and not before', async () => {
    const panel = await open('facts');
    vi.useFakeTimers();
    await panel.get('.delete-btn').trigger('click');
    expect(panel.find('.fact-item').exists()).toBe(false);
    expect(api.del).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.del).toHaveBeenCalledWith('/memory/kwami_user-1_one/edge/e-1');
    expect(localStorage.getItem('kwami.memory.deletions')).toBe('[]');
  });

  it('a switch settles it on the kwami it was made for, and never adds it to the next', async () => {
    const panel = await open('facts');
    api.del.mockRejectedValue(new Error('500'));
    await panel.get('.delete-btn').trigger('click');

    useWorkspaceStore().activeWorkspaceId = 'two';
    await flushPromises();

    expect(api.del.mock.calls).toEqual([['/memory/kwami_user-1_one/edge/e-1']]);
    const facts = panel.findAll('.fact-content').map((f) => f.text());
    expect(facts.filter((f) => f.includes('_one/'))).toEqual([]);
    expect(toast.error).toHaveBeenCalled();
  });
});

describe('duplicates', () => {
  it('says there are none only once a scan has said so', async () => {
    const panel = await open('facts');
    expect(panel.text()).not.toContain(t('memoryOps.noDuplicates'));
    api.get.mockResolvedValue({ duplicates: [] });
    const scan = panel.findAll('button').find((b) => b.text() === t('memoryOps.scan'))!;
    await scan.trigger('click');
    await flushPromises();
    expect(panel.text()).toContain(t('memoryOps.noDuplicates'));
  });
});
