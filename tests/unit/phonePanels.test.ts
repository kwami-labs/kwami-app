/** Phone, WhatsApp and SMS are one panel in three modes: each must answer for what it does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { enableAutoUnmount, flushPromises, mount, shallowMount } from '@vue/test-utils';
import PhonePanel from '@/components/panels/settings/communications/PhonePanel.vue';
import SidebarNavigation from '@/components/sidebar/SidebarNavigation.vue';
import { en } from '@/i18n/translations/en';
import { useCommunicationsStore } from '@/stores/communications';
import { useUIStore } from '@/stores/ui';
import { useWorkspaceStore } from '@/stores/workspace';

enableAutoUnmount(afterEach);

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
}));

vi.mock('kwami', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { Kwami } = await import('../mocks/kwami');
  return { ...actual, Kwami };
});

const t = en.communications;
const channel = (kind: string, status = 'active') => ({
  id: kind,
  kind,
  status,
  phone_number: '+34900000000',
});
const message = (channel_id: string, direction: string, body: string) => ({
  id: body,
  channel_id,
  direction,
  from_address: direction === 'inbound' ? '+34611111111' : '+34900000000',
  to_address: direction === 'inbound' ? '+34900000000' : '+34622222222',
  provider_status: 'delivered',
  body,
});

function claimed(whatsappStatus = 'active') {
  return {
    kwami: { id: 'k1', name: 'Kwami', runtimeConfig: {} },
    channels: [channel('voice_phone'), channel('whatsapp', whatsappStatus), channel('sms')],
    events: {
      calls: [],
      messages: [
        message('sms', 'inbound', 'by sms'),
        message('whatsapp', 'outbound', 'by whatsapp'),
      ],
    },
  };
}
const empty = { ...claimed(), channels: [], events: { calls: [], messages: [] } };

async function open(mode: 'phone' | 'whatsapp' | 'sms', snapshot: unknown) {
  api.get.mockImplementation(async (path: string) =>
    path === '/channels/phone/search'
      ? { results: [{ phoneNumber: '+34955555555', friendlyName: 'x' }] }
      : snapshot,
  );
  const wrapper = mount(PhonePanel, {
    props: { mode },
    global: { stubs: { teleport: true } },
  });
  await flushPromises();
  const button = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!;
  return { wrapper, button };
}

beforeEach(() => {
  Object.values(api).forEach((method) => method.mockReset());
  setActivePinia(createPinia());
  useWorkspaceStore().activeWorkspaceId = 'k1';
});

describe('the phone, WhatsApp and SMS apps', () => {
  it.each([
    ['whatsapp', t.sendWhatsapp],
    ['sms', t.sendSms],
  ] as const)('say why a message failed in %s', async (mode, label) => {
    api.post.mockRejectedValue(new Error('Not a valid number'));
    const { wrapper, button } = await open(mode, claimed());
    expect(button(label).attributes('disabled')).toBeDefined();
    await wrapper.find('input[placeholder="+14155550123"]').setValue('+34600000000');
    await wrapper.find('textarea').setValue('Hello');
    await button(label).trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toBe('Not a valid number');
  });

  it('list only their own messages, under the other person’s number', async () => {
    const sms = (await open('sms', claimed())).wrapper;
    expect(sms.findAll('.event-card')).toHaveLength(1);
    expect(sms.find('.event-card').text()).toContain('by sms');
    expect(sms.find('.event-card').text()).toContain('+34611111111');
    const whatsapp = (await open('whatsapp', claimed())).wrapper;
    expect(whatsapp.findAll('.event-card')).toHaveLength(1);
    expect(whatsapp.find('.event-card').text()).toContain('by whatsapp');
    expect(whatsapp.find('.event-card').text()).toContain('+34622222222');
  });

  it('explain a WhatsApp number that is not registered yet, and never send a sender', async () => {
    const { wrapper, button } = await open('whatsapp', claimed('pending'));
    expect(wrapper.text()).toContain(t.whatsappPending);
    api.post.mockResolvedValue({});
    api.get.mockResolvedValue(claimed());
    await button(t.markWhatsappReady).trigger('click');
    await flushPromises();
    expect(api.post.mock.calls[0]![0]).toBe('/channels/whatsapp/configure');
    expect(api.post.mock.calls[0]![1]).not.toHaveProperty('providerSender');
    expect(wrapper.text()).not.toContain(t.whatsappPending);
  });

  it('buy a number only once it is confirmed, and say when that fails', async () => {
    api.post.mockRejectedValue(new Error('Twilio refused the purchase'));
    const { wrapper, button } = await open('phone', empty);
    await button(t.findAvailableNumber).trigger('click');
    await flushPromises();
    await button(t.purchaseSuggested).trigger('click');
    expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.find('.confirm-dialog').text()).toContain('+34955555555');
    await button(t.confirmPurchase).trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith(
      '/channels/phone/purchase',
      expect.objectContaining({ kwamiId: 'k1', phoneNumber: '+34955555555' }),
      expect.anything(),
    );
    expect(wrapper.find('[role="alert"]').text()).toBe('Twilio refused the purchase');
  });
});

describe('the WhatsApp and SMS icons', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stay through a failed check, and come once it can be made', async () => {
    useUIStore().sidebarMode = 'apps';
    const store = useCommunicationsStore();
    store.setKwamiPhoneActivated('k1', true);
    api.get.mockRejectedValue(new Error('down'));
    shallowMount(SidebarNavigation);
    await flushPromises();
    expect(store.isKwamiPhoneActivated('k1')).toBe(true);

    store.setKwamiPhoneActivated('k1', false);
    api.get.mockResolvedValue(claimed());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.isKwamiPhoneActivated('k1')).toBe(true);
  });
});
