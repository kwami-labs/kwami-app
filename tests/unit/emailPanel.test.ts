/** The kwami's mailbox: a failure is said, and never read as "not activated", "empty" or "sent". */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import type { User } from '@supabase/supabase-js';
import EmailActivation from '@/components/panels/apps/email/EmailActivation.vue';
import EmailPanel from '@/components/panels/apps/email/EmailPanel.vue';
import EmailThread from '@/components/panels/apps/email/EmailThread.vue';
import { en } from '@/i18n/translations/en';
import { ApiError } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/auth';
import { messageText, useEmailStore, type EmailMessage } from '@/stores/email';
import { useWorkspaceStore } from '@/stores/workspace';

enableAutoUnmount(afterEach);

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
}));

const timeout = () =>
  new ApiError({ message: 'Timed out', status: 0, code: 'timeout', method: 'GET', url: '/email' });

const mail = (n: number): EmailMessage =>
  ({
    id: `m${n}`,
    direction: 'inbound',
    from_address: `p${n}@x.com`,
    to_addresses: ['ana@kwami.io'],
    subject: 'Hi',
    body_text: 'Hello',
    body_html: '',
    category: 'personal',
    is_read: true,
    received_at: new Date(2026, 0, 1, 0, 0, n).toISOString(),
  }) as unknown as EmailMessage;

beforeEach(() => {
  Object.values(api).forEach((method) => method.mockReset());
  setActivePinia(createPinia());
  useWorkspaceStore().activeWorkspaceId = 'k1';
  useAuthStore().user = { id: 'u1', email: 'ana.b@x.com' } as User;
});

describe('opening the panel', () => {
  it('says the mailbox could not be loaded instead of offering to activate one', async () => {
    api.get.mockRejectedValue(timeout());
    const wrapper = mount(EmailPanel);
    await flushPromises();
    expect(wrapper.text()).toContain(en.email.inbox.loadError);
    expect(wrapper.text()).not.toContain(en.email.activation.title);

    api.get.mockResolvedValue({ account: null });
    await wrapper.find('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain(en.email.activation.title);
  });
});

describe('the inbox', () => {
  it('adds the next page, without repeating what moved onto it', async () => {
    const store = useEmailStore();
    api.get.mockResolvedValueOnce({ messages: Array.from({ length: 30 }, (_, i) => mail(i)) });
    await store.fetchInbox('all');
    expect(store.hasMore).toBe(true);
    api.get.mockResolvedValueOnce({ messages: [mail(29), mail(30)] });
    await store.loadMore();
    expect(api.get).toHaveBeenLastCalledWith(
      '/email/inbox',
      expect.objectContaining({ query: expect.objectContaining({ page: 2 }) }),
    );
    expect(store.messages).toHaveLength(31);
    expect(store.hasMore).toBe(false);
  });

  it('keeps the reason when it could not be loaded, a timeout included', async () => {
    const store = useEmailStore();
    api.get.mockRejectedValue(timeout());
    await expect(store.fetchInbox('all')).rejects.toThrow();
    expect(store.inboxError).toBe('Timed out');
    expect(store.isLoading).toBe(false);
  });
});

describe('activation', () => {
  const activate = (wrapper: ReturnType<typeof mount>) =>
    wrapper.findAll('button').find((b) => b.text() === en.email.activation.activate)!;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('checks the suggested name without it being edited', async () => {
    api.post.mockResolvedValue({ available: true });
    const wrapper = mount(EmailActivation);
    await vi.runAllTimersAsync();
    expect(api.post).toHaveBeenCalledWith('/email/check-username', { username: 'ana.b' });
    expect(wrapper.text()).toContain(en.email.activation.usernameAvailable);
    expect(activate(wrapper).attributes('disabled')).toBeUndefined();
  });

  it('only a taken name blocks the button, not a check that failed', async () => {
    api.post.mockRejectedValueOnce(timeout());
    const wrapper = mount(EmailActivation);
    await vi.runAllTimersAsync();
    expect(activate(wrapper).attributes('disabled')).toBeUndefined();

    api.post.mockResolvedValueOnce({ available: false });
    await wrapper.find('input').setValue('taken');
    await vi.runAllTimersAsync();
    expect(activate(wrapper).attributes('disabled')).toBeDefined();
  });

  it('puts the refusals the API names by key into words', async () => {
    api.post.mockResolvedValueOnce({ available: true });
    const wrapper = mount(EmailActivation);
    await vi.runAllTimersAsync();
    api.post.mockRejectedValueOnce(new Error('email.errors.usernameTaken'));
    await activate(wrapper).trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toBe(en.email.activation.usernameTaken);
  });
});

describe('a reply that did not go out', () => {
  it('says so and keeps the text', async () => {
    const store = useEmailStore();
    store.messages = [mail(1)];
    store.selectConversation('p1@x.com');
    api.post.mockRejectedValue(new Error('The email could not be sent'));
    const wrapper = mount(EmailThread);
    await wrapper.find('textarea').setValue('On my way');
    await wrapper.find(`[aria-label="${en.email.compose.send}"]`).trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toBe('The email could not be sent');
    expect(wrapper.find('textarea').element.value).toBe('On my way');
  });
});

describe('messageText', () => {
  it('prefers the text the sender wrote', () => {
    expect(messageText({ body_text: 'Hi', body_html: '<p>Other</p>' })).toBe('Hi');
  });

  it('reads HTML-only mail, with where each link really goes', () => {
    const body_html =
      '<style>p{color:red}</style><h1>Confirm</h1><p>Hello&nbsp;Ana,<br>press ' +
      '<a href="https://evil.example/x">https://bank.example</a></p><script>alert(1)</script>';
    expect(messageText({ body_text: ' ', body_html })).toBe(
      'Confirm\nHello Ana,\npress https://bank.example (https://evil.example/x)',
    );
  });

  it('is empty when there is nothing', () => {
    expect(messageText({ body_text: '', body_html: '' })).toBe('');
  });
});
