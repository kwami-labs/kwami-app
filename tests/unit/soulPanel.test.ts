/**
 * The Soul panel: what each control leaves in the store, and what reaches the agent.
 *
 * It used to keep a copy of the soul, read once. A kwami switched, or a tone changed by
 * voice, left the old copy on screen, and the next edit wrote all of it over the new soul.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref, shallowRef } from 'vue';
import { enableAutoUnmount } from '@vue/test-utils';
import { mountWithPinia } from '../helpers/mount';
import { i18n, setLocale } from '../../src/i18n';
import { chiefOfStaffCharter, normalizeCharter } from '../../src/lib/charter';
import { soulFromFile } from '../../src/lib/soulFile';
import { useVoiceStore } from '../../src/stores/voice';
import { useWorkspaceStore } from '../../src/stores/workspace';

const soul = { updateConfig: vi.fn(), getSystemPrompt: vi.fn(() => 'You are Kaya.') };
const agent = { syncConfigToBackend: vi.fn() };
const isConnected = ref(true);

vi.mock('@/composables/useKwami', () => ({
  useKwami: () => ({ kwami: shallowRef({ soul, agent }), isConnected }),
}));
vi.mock('@/presets/agent/soul-presets', () => ({
  templateCategories: [{ id: 'friendly', label: 'Friendly', icon: 'x', color: '#fff' }],
  soulPresets: [
    {
      id: 'friendly',
      category: 'friendly',
      name: 'Kaya',
      personality: 'A warm, friendly AI companion',
      systemPrompt: 'You are Kaya.',
      traits: ['supportive'],
      emotionalTraits: { happiness: 78 },
      conversationStyle: 'friendly',
      responseLength: 'short',
      emotionalTone: 'warm',
      language: 'en',
      icon: 'x',
      color: '#fff',
    },
  ],
}));

const { default: SoulPanel } =
  await import('../../src/components/panels/settings/soul/SoulPanel.vue');

enableAutoUnmount(afterEach);

const t = i18n.global.t;

function open() {
  const panel = mountWithPinia(SoulPanel, {
    global: { plugins: [i18n], stubs: { PanelHeaderControls: true } },
  });
  return { panel, voice: useVoiceStore(), workspace: useWorkspaceStore() };
}

/** What the running agent was told, in order. */
const sent = () =>
  agent.syncConfigToBackend.mock.calls.filter(([type]) => type === 'soul').map(([, body]) => body);

beforeEach(() => {
  vi.useFakeTimers();
  setLocale('en');
  isConnected.value = true;
  vi.clearAllMocks();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('editing', () => {
  it('keeps every letter, and tells the agent once', async () => {
    const { panel, voice } = open();
    const box = panel.get('#soul-personality');
    for (const text of ['D', 'Dr', 'Dry']) await box.setValue(text);

    expect(voice.soulConfig.personality).toBe('Dry');
    expect(soul.updateConfig).toHaveBeenLastCalledWith({ personality: 'Dry' });
    expect(sent()).toEqual([]);

    vi.advanceTimersByTime(600);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ personality: 'Dry', name: 'Kwami' });
  });

  it('sends a pending edit when the panel closes', async () => {
    const { panel } = open();
    await panel.get('#soul-system-prompt').setValue('You are Ada.');
    panel.unmount();
    expect(sent()).toHaveLength(1);
  });

  it('never writes the soul it showed before over the one in use', async () => {
    const { panel, voice } = open();
    await panel.get('#soul-personality').setValue('The first kwami');
    // What applying another kwami's config does.
    voice.soulConfig = { ...voice.soulConfig, name: 'Second', personality: 'Its own' };
    await panel.vm.$nextTick();
    expect((panel.get('#soul-personality').element as HTMLTextAreaElement).value).toBe('Its own');

    await panel.get('#soul-system-prompt').setValue('You are Second.');
    vi.advanceTimersByTime(600);
    expect(voice.soulConfig).toMatchObject({ name: 'Second', personality: 'Its own' });
    expect(sent().at(-1)).toMatchObject({ name: 'Second', personality: 'Its own' });
  });

  it('saves a rename once, to the kwami it was typed for', async () => {
    const { panel, workspace } = open();
    const save = vi.spyOn(workspace, 'updateKwami').mockResolvedValue();
    workspace.activeWorkspaceId = 'one';
    const name = panel.get('.base-input input');
    await name.setValue('Lu');
    await name.setValue('Luna');
    workspace.activeWorkspaceId = 'two';
    vi.advanceTimersByTime(600);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]!.slice(0, 2)).toEqual(['one', { name: 'Luna' }]);
  });
});

describe('presets and reset', () => {
  it('a reset leaves nothing of the preset, and keeps what it knows about the user', async () => {
    const { panel, voice } = open();
    voice.soulConfig.language = 'es';
    await panel.get('.template-card').trigger('click');
    expect(voice.soulConfig).toMatchObject({ name: 'Kaya', systemPrompt: 'You are Kaya.' });
    expect(panel.get('.template-card').attributes('aria-pressed')).toBe('true');
    voice.soulConfig.charter = { ...chiefOfStaffCharter(), userProfile: '- Likes tea' };

    const reset = panel.findAll('button').find((b) => b.text() === t('soulPanel.resetDefault'))!;
    await reset.trigger('click');

    expect(voice.soulConfig).toMatchObject({ name: 'Kwami', systemPrompt: '', language: 'es' });
    expect(Object.values(voice.soulConfig.emotionalTraits).every((v) => v === 0)).toBe(true);
    expect(voice.soulConfig.charter).toMatchObject({ enabled: false, userProfile: '- Likes tea' });
    vi.advanceTimersByTime(600);
    expect(sent().some((s) => s.systemPrompt === '' && s.name === 'Kwami')).toBe(true);
  });

  it('cards and tones are buttons that say which is chosen', async () => {
    const { panel, voice } = open();
    const tones = panel.findAll('button.tone-option');
    expect(tones).toHaveLength(8);
    await tones[3]!.trigger('click');
    expect(voice.soulConfig.emotionalTone).toBe('calm');
    expect(tones[3]!.attributes('aria-pressed')).toBe('true');
  });
});

describe('what the panel tells the user', () => {
  it('locks the response length while the charter adapts it', async () => {
    const { panel, voice } = open();
    const long = () => panel.findAll('button').find((b) => b.text() === t('soulPanel.long'))!;
    expect(long().attributes('disabled')).toBeUndefined();

    voice.soulConfig.charter = { ...voice.soulConfig.charter, enabled: true };
    await panel.vm.$nextTick();
    expect(long().attributes('disabled')).toBeDefined();
    expect(panel.text()).toContain(t('soulPanel.lengthIsAdaptive'));
  });

  it('shows the prompt on the page, and keeps it up to date', async () => {
    const { panel } = open();
    const button = panel
      .findAll('button')
      .find((b) => b.text() === t('soulPanel.previewFullPrompt'))!;
    await button.trigger('click');
    expect(panel.get('.prompt-preview').text()).toBe('You are Kaya.');

    soul.getSystemPrompt.mockReturnValue('You are Luna.');
    await panel.get('#soul-system-prompt').setValue('You are Luna.');
    expect(panel.get('.prompt-preview').text()).toBe('You are Luna.');
  });

  it('no longer offers a greeting nothing could fill', () => {
    expect(normalizeCharter({ greeting: 'brief_pending' }).greeting).toBe('brief');
    expect(normalizeCharter({ greeting: 'briefing' }).greeting).toBe('briefing');
  });
});

describe('soulFromFile', () => {
  it('brings the charter and the language along', () => {
    const { voice } = open();
    voice.soulConfig.charter.userProfile = '- Mine';
    const read = soulFromFile(
      { name: 'Ada', language: 'fr', charter: { enabled: true, addressAs: 'madame' } },
      voice.soulConfig,
    );
    expect(read).toMatchObject({
      name: 'Ada',
      language: 'fr',
      charter: { enabled: true, addressAs: 'madame', userProfile: '- Mine' },
    });
  });

  it('leaves out what has the wrong type, and refuses a file with no soul', () => {
    const { voice } = open();
    const current = voice.soulConfig;
    expect(
      soulFromFile(
        { name: 'Ada', traits: 'kind', responseLength: 'epic', emotionalTraits: { energy: 900 } },
        current,
      ),
    ).toEqual({ name: 'Ada', emotionalTraits: { ...current.emotionalTraits, energy: 100 } });
    for (const other of [null, 'text', 3, [], {}, { dependencies: {} }]) {
      expect(soulFromFile(other, current)).toBeNull();
    }
  });
});
