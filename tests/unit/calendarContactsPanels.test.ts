/** Calendar and contacts: what could not be loaded, and what an edit must not change. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import CalendarPanel from '@/components/panels/apps/calendar/CalendarPanel.vue';
import ContactsPanel from '@/components/panels/apps/contacts/ContactsPanel.vue';
import { en } from '@/i18n/translations/en';
import { ApiError } from '@/lib/apiClient';
import { useWorkspaceStore } from '@/stores/workspace';

enableAutoUnmount(afterEach);

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
}));

function failure(status: number, code: 'http' | 'timeout' = 'http') {
  return new ApiError({ message: `HTTP ${status}`, status, code, method: 'GET', url: '/' });
}

const button = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll('button').find((b) => b.text() === label)!;

beforeEach(() => {
  Object.values(api).forEach((method) => method.mockReset());
  setActivePinia(createPinia());
  useWorkspaceStore().activeWorkspaceId = 'k1';
});

describe('CalendarPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 15, 12)); // Friday 15 May, local time
  });
  afterEach(() => vi.useRealTimers());

  const trip = {
    id: 'e1',
    title: 'Trip',
    // Ends as the 17th begins, so it is not on the 17th.
    starts_at: new Date(2026, 4, 14, 22).toISOString(),
    ends_at: new Date(2026, 4, 17).toISOString(),
    event_type: 'personal',
    color: '#fff',
  };

  it('does not call a month it could not load empty', async () => {
    api.get.mockRejectedValue(failure(0, 'timeout'));
    const wrapper = mount(CalendarPanel);
    await flushPromises();
    expect(wrapper.find('[role="alert"]').text()).toContain(en.calendar.errors.loadFailed);
    expect(wrapper.text()).not.toContain(en.calendar.noEvents);

    api.get.mockResolvedValue({ events: [] });
    await button(wrapper, en.calendar.retry).trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.text()).toContain(en.calendar.noEvents);
  });

  it('shows an event on each day it lasts, and asks for every day on the grid', async () => {
    api.get.mockResolvedValue({ events: [trip] });
    const wrapper = mount(CalendarPanel);
    await flushPromises();
    const { query } = api.get.mock.calls[0]![1];
    expect(new Date(query.range_start)).toEqual(new Date(2026, 3, 27));
    expect(new Date(query.range_end)).toEqual(new Date(2026, 5, 7, 23, 59, 59, 999));
    const marked = wrapper
      .findAll('.day-cell')
      .filter((cell) => cell.find('.dot').exists())
      .map((cell) => cell.text());
    expect(marked).toEqual(['14', '15', '16']);
  });

  it('creates one event however many times Save is pressed', async () => {
    api.get.mockResolvedValue({ events: [] });
    api.post.mockReturnValue(new Promise(() => undefined));
    const wrapper = mount(CalendarPanel);
    await flushPromises();
    await button(wrapper, en.calendar.addEvent).trigger('click');
    await wrapper.find('.event-form input').setValue('Dentist');
    const save = button(wrapper, en.calendar.save).element as HTMLButtonElement;
    save.click();
    save.click();
    await flushPromises();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});

describe('ContactsPanel', () => {
  const ana = {
    id: 'c1',
    display_name: 'Ana',
    phone_number: '+34600000000',
    whatsapp_address: 'whatsapp:+34611111111',
    email: 'ana@x.com',
    instagram: null,
    tiktok: null,
  };

  it('leaves the WhatsApp address out of an edit, and sends a cleared field as cleared', async () => {
    api.get.mockResolvedValue({ contacts: [ana] });
    api.patch.mockResolvedValue({ contact: ana });
    const wrapper = mount(ContactsPanel);
    await flushPromises();
    await wrapper.find('.contact-row').trigger('click');
    await wrapper.find('input[placeholder="name@example.com"]').setValue('');
    await button(wrapper, en.contacts.update).trigger('click');
    await flushPromises();
    const [path, body] = api.patch.mock.calls[0]!;
    expect(path).toBe('/contacts/c1');
    expect(body).not.toHaveProperty('whatsappAddress');
    expect(body.email).toBe('');
  });

  it('says a number is already a contact', async () => {
    api.get.mockResolvedValue({ contacts: [] });
    api.post.mockRejectedValue(failure(409));
    const wrapper = mount(ContactsPanel);
    await flushPromises();
    await wrapper.find(`input[placeholder="${en.contacts.namePlaceholder}"]`).setValue('Ana');
    await wrapper.find('input[placeholder="+14155550123"]').setValue('+34600000000');
    await button(wrapper, en.contacts.create).trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain(en.contacts.duplicate);
  });
});
