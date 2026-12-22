import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('kwami', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { Kwami } = await import('../mocks/kwami');
  return { ...actual, Kwami };
});
import { createPinia, setActivePinia } from 'pinia';
import { useAvatarStore } from '@/stores/avatar';
import { useWorkspaceStore } from '@/stores/workspace';

beforeEach(() => setActivePinia(createPinia()));

describe('a randomized new kwami', () => {
  it('brings a look of its own and leaves the current one alone', async () => {
    const avatar = useAvatarStore();
    const before = JSON.stringify(avatar.getSnapshot());

    const created = await useWorkspaceStore().addKwami(null, { randomize: true });

    const look = JSON.stringify(created.config?.avatar);
    expect(look).toContain('blobXyz');
    expect(look).not.toBe(before);
    expect(JSON.stringify(avatar.getSnapshot())).toBe(before);
  });
});
