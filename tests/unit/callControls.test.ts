/** The switches of a call, and what the agent says it runs on. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref, shallowRef } from 'vue';
import { i18n } from '@/i18n';

const sendConfigUpdate = vi.fn();
const track = { mute: vi.fn(), unmute: vi.fn() };
const warning = vi.fn();
vi.mock('vue-toastification', () => ({ useToast: () => ({ warning }) }));
vi.mock('@/composables/useKwami', () => ({
  useKwami: () => ({
    isConnected: ref(true),
    connect: vi.fn(),
    disconnect: vi.fn(),
    kwami: shallowRef({
      agent: {
        getPipeline: () => ({
          sendConfigUpdate,
          room: { localParticipant: { audioTrackPublications: new Map([['a', { track }]]) } },
        }),
      },
    }),
  }),
}));

const { default: ControlBar } = await import('@/components/controls/ControlBar.vue');
const { useVoiceStatusSync, voiceStatus } = await import('@/composables/useVoiceStatus');

let bar: VueWrapper;
beforeEach(() => {
  vi.clearAllMocks();
  bar = mount(ControlBar, {
    attachTo: document.body,
    global: { plugins: [i18n], stubs: { RecordControl: true } },
  });
});
afterEach(() => {
  window.dispatchEvent(new CustomEvent('kwami:disconnected'));
  bar.unmount();
});

const press = (type: 'keydown' | 'keyup', target: EventTarget = document.body) => {
  const event = new KeyboardEvent(type, { code: 'Space', bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const button = (name: string) => bar.get(`button[aria-label="${name}"]`);

describe('call controls', () => {
  it('mutes the track itself and tells the agent', async () => {
    await button('Mute the microphone').trigger('click');
    expect(sendConfigUpdate).toHaveBeenCalledWith('mic', { muted: true });
    expect(track.mute).toHaveBeenCalledOnce();
    expect(bar.text()).toContain('hold Space');
    await button('Mute the microphone').trigger('click');
    expect(sendConfigUpdate).toHaveBeenLastCalledWith('mic', { muted: false });
    expect(track.unmute).toHaveBeenCalledOnce();
  });

  it('hears the user while Space is down, once, and only when muted', async () => {
    expect(press('keydown').defaultPrevented).toBe(false);
    await button('Mute the microphone').trigger('click');
    sendConfigUpdate.mockClear();
    press('keydown');
    press('keydown'); // a held key repeats
    press('keyup');
    expect(sendConfigUpdate.mock.calls).toEqual([
      ['push_to_talk', { state: 'hold' }],
      ['push_to_talk', { state: 'release' }],
    ]);
    expect(track.mute).toHaveBeenCalledTimes(2);
  });

  it('leaves Space alone while typing, and closes the microphone when the window is left', async () => {
    await button('Mute the microphone').trigger('click');
    const input = document.body.appendChild(document.createElement('input'));
    expect(press('keydown', input).defaultPrevented).toBe(false);
    input.remove();
    press('keydown');
    window.dispatchEvent(new Event('blur'));
    expect(sendConfigUpdate).toHaveBeenLastCalledWith('push_to_talk', { state: 'release' });
  });

  it('turns speech off, and starts the next call as new', async () => {
    await button('Answer in writing only').trigger('click');
    expect(sendConfigUpdate).toHaveBeenCalledWith('speech', { enabled: false });
    window.dispatchEvent(new CustomEvent('kwami:disconnected'));
    await bar.vm.$nextTick();
    expect(button('Answer in writing only').attributes('aria-pressed')).toBe('false');
  });
});

describe('voice status', () => {
  it('says once when a backup stands in, and forgets it after the call', () => {
    const host = mount(defineComponent({ setup: () => (useVoiceStatusSync(), () => h('i')) }));
    const report = (speak: object) =>
      window.dispatchEvent(
        new CustomEvent('kwami:agent_message', {
          detail: { type: 'voice_status', pipeline: 'standard', hear: {}, think: {}, speak },
        }),
      );
    report({ provider: 'elevenlabs' });
    expect(warning).not.toHaveBeenCalled();
    report({ provider: 'openai', model: 'tts-1', backup: true, outOfCredit: true });
    report({ provider: 'openai', model: 'tts-1', backup: true });
    expect(warning).toHaveBeenCalledOnce();
    expect(warning.mock.calls[0][0]).toContain('run out of credit, so openai tts-1');
    window.dispatchEvent(new CustomEvent('kwami:disconnected'));
    expect(voiceStatus.value).toBeNull();
    host.unmount();
  });
});
