/**
 * Renaming a kwami from the sidebar: the soul takes the name too. Only the list did, so
 * a call went on with the old name until the next one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, shallowRef } from 'vue';
import { mountWithPinia } from '../helpers/mount';
import { i18n } from '../../src/i18n';
import { useVoiceStore } from '../../src/stores/voice';
import { useWorkspaceStore } from '../../src/stores/workspace';

vi.mock('kwami', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { Kwami } = await import('../mocks/kwami');
  return { ...actual, Kwami };
});

const soul = { updateConfig: vi.fn() };
const agent = { syncConfigToBackend: vi.fn() };
const isConnected = ref(true);
vi.mock('@/composables/useKwami', () => ({
  useKwami: () => ({ kwami: shallowRef({ soul, agent }), isConnected }),
}));

const { useKwamiActions } = await import('../../src/composables/useKwamiActions');

const colors = { x: '#000000', y: '#111111', z: '#222222' };

async function rename(id: string) {
  let actions!: ReturnType<typeof useKwamiActions>;
  const Host = defineComponent({ setup: () => ((actions = useKwamiActions()), () => h('div')) });
  mountWithPinia(Host, { global: { plugins: [i18n] } });
  const workspace = useWorkspaceStore();
  workspace.workspaces = ['one', 'two'].map((kwami) => ({
    id: kwami,
    name: kwami,
    colors,
  })) as never;
  workspace.activeWorkspaceId = 'one';
  actions.openEdit({ id, name: id, colors });
  await actions.onEditSave({ name: 'Luna', colors });
}

beforeEach(() => {
  vi.clearAllMocks();
  isConnected.value = true;
});

describe('renaming a kwami', () => {
  it('tells the soul and the call in progress', async () => {
    await rename('one');
    expect(useVoiceStore().soulConfig.name).toBe('Luna');
    expect(soul.updateConfig).toHaveBeenCalledWith({ name: 'Luna' });
    expect(agent.syncConfigToBackend).toHaveBeenCalledWith('soul', { name: 'Luna' });
  });

  it('sends nothing with no call, and leaves the soul in use alone for another kwami', async () => {
    isConnected.value = false;
    await rename('one');
    expect(agent.syncConfigToBackend).not.toHaveBeenCalled();
    soul.updateConfig.mockClear();
    await rename('two');
    expect(useVoiceStore().soulConfig.name).toBe('Kwami');
    expect(soul.updateConfig).not.toHaveBeenCalled();
  });
});
