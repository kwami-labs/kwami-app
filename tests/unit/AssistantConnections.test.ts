/** The settings the reports and the Google link hang from. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import AssistantConnections from '@/components/panels/settings/communications/AssistantConnections.vue';
import { assistantEn } from '@/i18n/assistant.locale';
import { ApiError } from '@/lib/apiClient';
import { useWorkspaceStore } from '@/stores/workspace';

enableAutoUnmount(afterEach);

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));

vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
}));

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));

function respond(google: Record<string, unknown>) {
  api.get.mockImplementation(async (path: string) =>
    path === '/google/status'
      ? google
      : {
          settings: {
            notify_to: '+34612345678',
            notify_channel: 'sms',
            timezone: 'Europe/Madrid',
            reports_enabled: true,
          },
        },
  );
}

async function render() {
  const wrapper = mount(AssistantConnections, {
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en: assistantEn } })],
      stubs: {
        PanelSection: { template: '<section><slot /></section>' },
        BaseButton: { template: '<button @click="$emit(\'click\')"><slot /></button>' },
        BaseInput: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template:
            '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

function button(wrapper: Awaited<ReturnType<typeof render>>, label: string) {
  const found = wrapper.findAll('button').find((b) => b.text() === label);
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  useWorkspaceStore().activeWorkspaceId = 'k1';
});

function fakeTab() {
  return {
    opener: window,
    location: { href: 'about:blank' },
    close: vi.fn(),
  } as unknown as Window & { close: ReturnType<typeof vi.fn> };
}

function failure(status: number) {
  return new ApiError({
    message: `HTTP ${status}`,
    status,
    code: 'http',
    method: 'GET',
    url: '/google/status',
  });
}

describe('AssistantConnections', () => {
  it('shows nothing when the API behind it has no such routes yet', async () => {
    api.get.mockRejectedValue(failure(404));
    const wrapper = await render();
    expect(wrapper.find('section').exists()).toBe(false);
    expect(wrapper.find('input').exists()).toBe(false);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('still says when the API fails for another reason', async () => {
    api.get.mockRejectedValue(failure(500));
    const wrapper = await render();
    expect(wrapper.find('section').exists()).toBe(true);
    expect(wrapper.text()).toContain('HTTP 500');
  });

  it('keeps the sections when only the settings are not found', async () => {
    api.get.mockImplementation(async (path: string) => {
      if (path === '/google/status') {
        return { configured: false, connected: false, email: null, accounts: [] };
      }
      throw failure(404);
    });
    const wrapper = await render();
    expect(wrapper.find('section').exists()).toBe(true);
    expect(wrapper.text()).toContain('HTTP 404');
  });

  it('says when the server has no Google client', async () => {
    respond({ configured: false, connected: false, email: null, accounts: [] });
    const wrapper = await render();
    expect(wrapper.text()).toContain(assistantEn.assistant.googleNotConfigured);
    expect(wrapper.text()).not.toContain(assistantEn.assistant.googleConnect);
  });

  it('does not call a failed check "not configured", and can ask again', async () => {
    api.get.mockRejectedValue(failure(500));
    const wrapper = await render();
    expect(wrapper.text()).toContain(assistantEn.assistant.googleStatusFailed);
    expect(wrapper.text()).not.toContain(assistantEn.assistant.googleNotConfigured);
    respond({ configured: true, connected: false, email: null, accounts: [] });
    await button(wrapper, assistantEn.assistant.googleRetry).trigger('click');
    await flushPromises();
    expect(wrapper.text()).not.toContain(assistantEn.assistant.googleStatusFailed);
    expect(button(wrapper, assistantEn.assistant.googleConnect)).toBeTruthy();
  });

  describe('the consent page', () => {
    const url = 'https://accounts.google.com/x';

    beforeEach(() => respond({ configured: true, connected: false, email: null, accounts: [] }));

    it('opens inside the click, before the address is known, with no way back here', async () => {
      const tab = fakeTab();
      const open = vi.spyOn(window, 'open').mockReturnValue(tab);
      let answer: (value: { url: string }) => void = () => undefined;
      api.post.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const wrapper = await render();
      await button(wrapper, assistantEn.assistant.googleConnect).trigger('click');
      expect(open).toHaveBeenCalledWith('', '_blank');
      expect(tab.opener).toBeNull();
      expect(tab.location.href).toBe('about:blank');
      answer({ url });
      await flushPromises();
      expect(tab.location.href).toBe(url);
    });

    it('does not leave an empty tab behind when the link cannot be made', async () => {
      const tab = fakeTab();
      vi.spyOn(window, 'open').mockReturnValue(tab);
      api.post.mockRejectedValue(new Error('Google is down'));
      const wrapper = await render();
      await button(wrapper, assistantEn.assistant.googleConnect).trigger('click');
      await flushPromises();
      expect(tab.close).toHaveBeenCalled();
      expect(wrapper.text()).toContain('Google is down');
    });
  });

  it('follows the active kwami, and never saves one kwami over another', async () => {
    const phones: Record<string, string> = { k1: '+34600000001', k2: '+34600000002' };
    api.get.mockImplementation(async (path: string, options?: { query: { kwami_id: string } }) =>
      path === '/google/status'
        ? { configured: false, connected: false, email: null, accounts: [] }
        : { settings: { notify_to: phones[options!.query.kwami_id], notify_channel: 'sms' } },
    );
    api.put.mockResolvedValue({});
    const wrapper = await render();
    useWorkspaceStore().activeWorkspaceId = 'k2';
    await flushPromises();
    await button(wrapper, assistantEn.assistant.save).trigger('click');
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith(
      '/assistant/settings',
      expect.objectContaining({ kwami_id: 'k2', notify_to: phones.k2 }),
    );
  });

  it('cannot save settings that never loaded', async () => {
    api.get.mockRejectedValue(failure(500));
    const wrapper = await render();
    await button(wrapper, assistantEn.assistant.save).trigger('click');
    await flushPromises();
    expect(api.put).not.toHaveBeenCalled();
  });

  const healthy = { needs_reconnect: false, missing_scopes: [] };

  it('shows each account and disconnects only the one asked for', async () => {
    respond({
      configured: true,
      connected: true,
      email: 'yo@gmail.com',
      accounts: [
        { email: 'yo@gmail.com', ...healthy },
        { email: 'claude@nexow.ai', ...healthy },
      ],
    });
    api.del.mockResolvedValue({ ok: true });
    const wrapper = await render();
    expect(wrapper.text()).toContain('yo@gmail.com');
    expect(wrapper.text()).toContain('claude@nexow.ai');
    const buttons = wrapper
      .findAll('button')
      .filter((b) => b.text() === assistantEn.assistant.googleDisconnect);
    expect(buttons).toHaveLength(2);
    await buttons[1]!.trigger('click');
    await flushPromises();
    expect(api.del).toHaveBeenCalledWith('/google/account', {
      query: { account: 'claude@nexow.ai' },
    });
  });

  it('offers another account once one is linked', async () => {
    respond({
      configured: true,
      connected: true,
      email: 'yo@gmail.com',
      accounts: [{ email: 'yo@gmail.com', ...healthy }],
    });
    const wrapper = await render();
    expect(button(wrapper, assistantEn.assistant.googleConnectAnother)).toBeTruthy();
    expect(wrapper.text()).not.toContain(assistantEn.assistant.googleReconnect);
  });

  it('says when a link died, or lacks what was added later', async () => {
    respond({
      configured: true,
      connected: true,
      email: 'yo@gmail.com',
      accounts: [
        { email: 'yo@gmail.com', needs_reconnect: true, missing_scopes: [] },
        { email: 'otra@gmail.com', needs_reconnect: false, missing_scopes: ['drive'] },
      ],
    });
    const wrapper = await render();
    expect(wrapper.text()).toContain(assistantEn.assistant.googleNeedsReconnect);
    expect(wrapper.text()).toContain(assistantEn.assistant.googleMissingScopes);
    expect(
      wrapper.findAll('button').filter((b) => b.text() === assistantEn.assistant.googleReconnect),
    ).toHaveLength(2);
  });

  describe('after opening the consent page', () => {
    const link = { url: 'https://accounts.google.com/x' };
    const none = { configured: true, connected: false, email: null, accounts: [] };
    const linked = {
      configured: true,
      connected: true,
      email: 'yo@gmail.com',
      accounts: [{ email: 'yo@gmail.com', ...healthy }],
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(window, 'open').mockReturnValue(fakeTab());
      api.post.mockResolvedValue(link);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits, then shows the account without a reload', async () => {
      respond(none);
      const wrapper = await render();
      await button(wrapper, assistantEn.assistant.googleConnect).trigger('click');
      await flushPromises();
      expect(wrapper.text()).toContain(assistantEn.assistant.googleWaiting);
      respond(linked);
      await vi.advanceTimersByTimeAsync(3000);
      await flushPromises();
      expect(wrapper.text()).toContain('yo@gmail.com');
      expect(wrapper.text()).toContain(assistantEn.assistant.googleUpdated);
      expect(wrapper.text()).not.toContain(assistantEn.assistant.googleWaiting);
    });

    it('stops asking when nothing comes back', async () => {
      respond(none);
      const wrapper = await render();
      await button(wrapper, assistantEn.assistant.googleConnect).trigger('click');
      await flushPromises();
      await vi.advanceTimersByTimeAsync(181_000);
      await flushPromises();
      expect(wrapper.text()).not.toContain(assistantEn.assistant.googleWaiting);
      api.get.mockClear();
      await vi.advanceTimersByTimeAsync(9000);
      expect(api.get).not.toHaveBeenCalled();
    });

    it('catches up when the window gets the focus back, and stops listening when it goes', async () => {
      respond(none);
      const wrapper = await render();
      respond(linked);
      window.dispatchEvent(new Event('focus'));
      await flushPromises();
      expect(wrapper.text()).toContain('yo@gmail.com');
      wrapper.unmount();
      api.get.mockClear();
      window.dispatchEvent(new Event('focus'));
      expect(api.get).not.toHaveBeenCalled();
    });

    it('keeps waiting through a failed check', async () => {
      respond(none);
      const wrapper = await render();
      await button(wrapper, assistantEn.assistant.googleConnect).trigger('click');
      await flushPromises();
      api.get.mockRejectedValue(new Error('down'));
      await vi.advanceTimersByTimeAsync(3000);
      await flushPromises();
      expect(wrapper.text()).toContain(assistantEn.assistant.googleWaiting);
    });
  });

  describe('a new number', () => {
    const NEW = '+34699999999';

    async function withNewNumber() {
      respond({ configured: true, connected: false, email: null, accounts: [] });
      const wrapper = await render();
      await wrapper.find('input[type="tel"]').setValue(NEW);
      return wrapper;
    }

    it('gets a code before anything is saved', async () => {
      api.post.mockResolvedValue({ proof: 'p1' });
      const wrapper = await withNewNumber();
      await button(wrapper, assistantEn.assistant.save).trigger('click');
      await flushPromises();
      expect(api.post).toHaveBeenCalledWith('/assistant/settings/notify-code', {
        kwami_id: 'k1',
        notify_to: NEW,
        notify_channel: 'sms',
      });
      expect(api.put).not.toHaveBeenCalled();
      expect(wrapper.text()).toContain(assistantEn.assistant.notifyCodeSent);
    });

    it('is saved with the code that came to it', async () => {
      api.post.mockResolvedValue({ proof: 'p1' });
      api.put.mockResolvedValue({ settings: { notify_to: NEW } });
      const wrapper = await withNewNumber();
      await button(wrapper, assistantEn.assistant.save).trigger('click');
      await flushPromises();
      await wrapper.find('input[autocomplete="one-time-code"]').setValue(' 123456 ');
      await button(wrapper, assistantEn.assistant.save).trigger('click');
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith(
        '/assistant/settings',
        expect.objectContaining({ notify_to: NEW, notify_code: '123456', notify_proof: 'p1' }),
      );
      expect(wrapper.text()).toContain(assistantEn.assistant.saved);
      expect(wrapper.find('input[autocomplete="one-time-code"]').exists()).toBe(false);
    });

    it('needs a new code if the number changes again', async () => {
      api.post.mockResolvedValue({ proof: 'p1' });
      const wrapper = await withNewNumber();
      await button(wrapper, assistantEn.assistant.save).trigger('click');
      await flushPromises();
      await wrapper.find('input[type="tel"]').setValue('+34688888888');
      expect(wrapper.find('input[autocomplete="one-time-code"]').exists()).toBe(false);
    });

    it('says when the code could not be sent', async () => {
      api.post.mockRejectedValue(new Error('The code could not be sent'));
      const wrapper = await withNewNumber();
      await button(wrapper, assistantEn.assistant.save).trigger('click');
      await flushPromises();
      expect(wrapper.text()).toContain('The code could not be sent');
    });
  });

  it('saves what it loaded, at the hours of this device', async () => {
    respond({ configured: false, connected: false, email: null, accounts: [] });
    api.put.mockResolvedValue({});
    const wrapper = await render();
    await button(wrapper, assistantEn.assistant.save).trigger('click');
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith('/assistant/settings', {
      kwami_id: 'k1',
      notify_to: '+34612345678',
      notify_channel: 'sms',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      reports_enabled: true,
    });
    expect(wrapper.text()).toContain(assistantEn.assistant.saved);
  });

  it('shows the error when saving fails', async () => {
    respond({ configured: false, connected: false, email: null, accounts: [] });
    api.put.mockRejectedValue(new Error('Invalid phone number'));
    const wrapper = await render();
    await button(wrapper, assistantEn.assistant.save).trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Invalid phone number');
  });
});
