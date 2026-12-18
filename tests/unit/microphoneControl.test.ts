import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';

const audio = {
  startMicrophoneListening: vi.fn(async () => undefined),
  stopMicrophoneListening: vi.fn(),
};
const isConnected = ref(false);
vi.mock('@/composables/useKwami', () => ({
  useKwami: () => ({ kwami: ref({ avatar: { getAudio: () => audio } }), isConnected }),
}));

import MicrophoneControl from '@/components/panels/settings/audio/MicrophoneControl.vue';
import { useAvatarMic } from '@/composables/avatar/useAvatarMic';

beforeEach(() => {
  useAvatarMic().stopMic();
  vi.clearAllMocks();
  isConnected.value = false;
});

describe('microphone control', () => {
  it('lets the microphone go when its panel closes', async () => {
    const wrapper = mount(MicrophoneControl);
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.find('.status-indicator.active').exists()).toBe(true);

    wrapper.unmount();

    expect(audio.stopMicrophoneListening).toHaveBeenCalledOnce();
  });

  it('lets it go even when the panel closed while the browser was asking', async () => {
    let allow = (_: undefined) => {};
    audio.startMicrophoneListening.mockReturnValueOnce(new Promise((r) => (allow = r)));
    const wrapper = mount(MicrophoneControl);
    await wrapper.get('button').trigger('click');
    wrapper.unmount();

    allow(undefined);
    await flushPromises();

    expect(audio.stopMicrophoneListening).toHaveBeenCalledOnce();
  });

  it('leaves a microphone that a click on the avatar opened', async () => {
    const wrapper = mount(MicrophoneControl);
    await useAvatarMic().startMic();
    await flushPromises();
    expect(wrapper.find('.status-indicator.active').exists()).toBe(true);

    wrapper.unmount();

    expect(audio.stopMicrophoneListening).not.toHaveBeenCalled();
  });

  it('says so when the microphone is refused, and does not look on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    audio.startMicrophoneListening.mockRejectedValueOnce(new Error('NotAllowedError'));
    const wrapper = mount(MicrophoneControl);

    await wrapper.get('button').trigger('click');
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).not.toBe('');
    expect(wrapper.find('.status-indicator.active').exists()).toBe(false);
  });

  it('ends when a conversation starts', async () => {
    mount(MicrophoneControl);
    await useAvatarMic().startMic();

    isConnected.value = true;
    await flushPromises();

    expect(useAvatarMic().micActive.value).toBe(false);
  });
});
