/** The Metrics panel moves with the session: latencies from the agent, counts from its events. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { KwamiConfig } from 'kwami';
// The SDK's own gate on metrics, not a copy of it: it needs no WebGL and no LiveKit.
import { VoiceSession } from '../../node_modules/kwami/dist/agent/voice/VoiceSession.js';
import { useKwami } from '@/composables/useKwami';
import { useMetricsState } from '@/composables/useMetricsState';
import { useVoiceStore } from '@/stores/voice';

const captured = vi.hoisted(() => ({ config: undefined as unknown }));
vi.mock('kwami', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Kwami: class {
    agent = new Proxy({}, { get: () => vi.fn() });
    constructor(_canvas: unknown, config: unknown) {
      captured.config = config;
    }
  },
}));

const fire = (name: string, detail?: unknown) =>
  window.dispatchEvent(new CustomEvent(name, { detail }));

beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
});
afterEach(() => vi.useRealTimers());

describe('live metrics', () => {
  it('reach the panel through the SDK, which must be told to collect them', () => {
    const { latency, latencyHistory } = useMetricsState();
    useKwami().init(document.createElement('canvas'));
    const livekit = (captured.config as KwamiConfig).agent!.livekit!;
    const session = new VoiceSession({ pipeline: livekit.voice, events: livekit.events });
    // Connecting sends the voice settings again, and must not turn them off.
    session.updateConfig(useVoiceStore().voiceConfig);

    fire('kwami:connected');
    // What the agent's `metrics` message does on arrival.
    session.updateLatency({ stt: 120, endOfTurn: 300, llm: 450.4, tts: 90, overall: 960 });

    expect({ ...latency }).toEqual({
      stt: '120MS',
      eot: '300MS',
      llm: '450MS',
      tts: '90MS',
      overall: '960MS',
    });
    expect(latencyHistory.value).toEqual([960]);
  });

  it('count this session only', () => {
    const { stats } = useMetricsState();
    fire('kwami:connected');
    fire('kwami:message', { role: 'user', content: 'Hi' });
    fire('kwami:message', { role: 'assistant', content: 'Hello' });
    fire('kwami:interrupted');
    fire('kwami:stateChanged', 'speaking');
    vi.advanceTimersByTime(4000);
    fire('kwami:stateChanged', 'listening');
    expect({ ...stats }).toEqual({ turns: 1, interruptions: 1, agentTime: '4s' });

    fire('kwami:disconnected');
    // Trying out the avatar's poses is not the agent speaking.
    fire('kwami:stateChanged', 'speaking');
    vi.advanceTimersByTime(4000);
    fire('kwami:stateChanged', 'idle');
    expect(stats.agentTime).toBe('4s');

    fire('kwami:connected');
    expect({ ...stats }).toEqual({ turns: 0, interruptions: 0, agentTime: '0s' });
  });
});
