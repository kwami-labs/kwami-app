import type { Page } from '@playwright/test';
import { test, expect, gotoApp, reloadApp, seedUi, WELCOME_MS } from './fixtures';

const READY = { timeout: WELCOME_MS + 10_000 };

// A call is started and driven through several panels: more than one page load's worth.
test.slow();

interface Sent {
  type: string;
  config: Record<string, unknown>;
}
interface FakeCall {
  /** What the first message of the call would carry. */
  voice: Record<string, Record<string, unknown>>;
  sent: Sent[];
}
type CallWindow = Window & { __call: FakeCall; kwami: { agent: Record<string, unknown> } };

/**
 * Starts a call from the app's own button, with no LiveKit behind it: the SDK is given a
 * pipeline that keeps what it is told to send, which is what the agent would receive.
 */
async function startCall(page: Page) {
  await expect(page.locator('.control-bar-container')).toBeVisible(READY);
  await page.waitForFunction(() => 'kwami' in window);
  await page.evaluate(() => {
    const w = window as unknown as CallWindow & { kwami: { connect: () => Promise<void> } };
    const agent = w.kwami.agent as unknown as {
      pipeline: unknown;
      adapter: { getVoiceSession(): { setState(state: string): void } };
      getConfig(): { livekit: { voice: FakeCall['voice'] } };
    };
    w.__call = { voice: {}, sent: [] };
    w.kwami.connect = async () => {
      w.__call.voice = JSON.parse(JSON.stringify(agent.getConfig().livekit.voice));
      agent.pipeline = {
        isConnected: () => true,
        sendConfigUpdate: (type: string, config: Record<string, unknown>) =>
          w.__call.sent.push({ type, config: JSON.parse(JSON.stringify(config)) }),
      };
      agent.adapter.getVoiceSession().setState('listening');
    };
  });
  await page.locator('.control-btn').click();
  await expect(page.locator('.control-btn.connected')).toBeVisible(READY);
}

const call = (page: Page) => page.evaluate(() => (window as unknown as CallWindow).__call);

/** Forget what the connect sent, do something, and return the last message of a type. */
async function sentBy(page: Page, type: string, act: () => Promise<void>) {
  await page.evaluate(() => ((window as unknown as CallWindow).__call.sent.length = 0));
  await act();
  await expect
    .poll(async () => (await call(page)).sent.some((m) => m.type === type), { timeout: 5_000 })
    .toBe(true);
  return (await call(page)).sent.filter((m) => m.type === type).at(-1)!.config;
}

const LLM = {
  model_id: 'openai/gpt-6-luna',
  display_name: 'GPT-6 Luna',
  provider: 'openai',
  description: null,
  context_window: 1_000_000,
  languages: ['en', 'es'],
  max_output: null,
  capabilities: [],
  speed: 'fast',
  tier: 'budget',
  providers: { openai: { input_per_1m: 0.4, output_per_1m: 1.6 } },
};

test('an English user is heard in English, and can change it during the call', async ({
  app: page,
}) => {
  await page.route('**/localhost:8080/languages/stt**', (route) =>
    route.fulfill({
      json: {
        provider: 'deepgram',
        source: 'sdk',
        languages: ['en', 'es', 'multi'].map((code) => ({
          code,
          name: code,
          native_name: null,
          region: null,
        })),
      },
    }),
  );
  await seedUi(page, { panel: 'voice' });
  await gotoApp(page);
  await startCall(page);

  // The whole of how it listens goes with the first message, not after it.
  const { voice } = await call(page);
  expect(voice.stt.language).toBe('en');
  expect(voice.enhancements).toMatchObject({ thinkingSound: false, echoCancellation: true });
  expect(voice.vad).toMatchObject({ threshold: 0.5 });

  const language = page.getByRole('button', { name: /Language you speak/ });
  await expect(language).toContainText('English');
  const config = await sentBy(page, 'voice', async () => {
    await language.click();
    await page.getByRole('option', { name: 'Spanish' }).click();
  });
  expect(config).toMatchObject({ stt_provider: 'deepgram', stt_language: 'es' });
  await expect(language).toContainText('Spanish');

  // Another engine keeps the language chosen.
  const switched = await sentBy(page, 'pipeline', async () => {
    await page.getByRole('radio', { name: /The voice model also answers/ }).click();
    await page.getByRole('radio', { name: /Claude answers directly/ }).click();
  });
  expect(switched).toMatchObject({ stt_language: 'es' });
});

test('how a voice feels reaches the call, the next one, and can be undone', async ({
  app: page,
}) => {
  await seedUi(page, { panel: 'voice' });
  await gotoApp(page);
  await startCall(page);

  const emotion = page.getByRole('button', { name: /Emotion/ });
  await emotion.scrollIntoViewIfNeeded();
  const felt = await sentBy(page, 'voice', async () => {
    await emotion.click();
    await page.getByRole('option', { name: 'Calm' }).click();
  });
  expect(felt).toEqual({ tts_tuning: { cartesia: { emotion: 'calm', volume: 1 } } });

  await reloadApp(page);
  await startCall(page);
  expect((await call(page)).voice.tts.tuning).toEqual(felt.tts_tuning);
  await expect(emotion).toContainText('Calm');

  const undone = await sentBy(page, 'voice', () =>
    page.getByRole('button', { name: "Back to the voice's own settings" }).click(),
  );
  expect(undone).toEqual({ tts_tuning: {} });
  await expect(emotion).toContainText('Neutral');
});

test('changing who thinks during a call changes the model that answers', async ({ app: page }) => {
  await seedUi(page, { panel: 'voice' });
  await gotoApp(page);
  await startCall(page);

  const config = await sentBy(page, 'pipeline', () =>
    page.getByRole('radio', { name: /The voice model also answers/ }).click(),
  );
  expect(config).toMatchObject({ pipelineType: 'stt-llm-tts', llm_provider: 'google' });
});

test("a Live model and Jarvis's voice reach a running call", async ({ app: page }) => {
  await page.route('**/localhost:8080/models/realtime**', (route) =>
    route.fulfill({
      json: { plugins: { google: ['gemini-3.8-live'], openai: ['gpt-realtime-2.1'] } },
    }),
  );
  await seedUi(page, { panel: 'models' });
  await gotoApp(page);
  await startCall(page);

  await page.locator('.pipeline-btn').nth(1).click();
  const picked = await sentBy(page, 'pipeline', async () => {
    await page.getByRole('heading', { name: 'Openai', exact: true }).click();
    await page.locator('.realtime-model-card', { hasText: 'GPT Realtime 2.1' }).click();
  });
  expect(picked).toMatchObject({
    pipelineType: 'realtime',
    realtimeProvider: 'openai',
    realtimeModel: 'gpt-realtime-2.1',
  });

  const jarvis = await sentBy(page, 'pipeline', () => page.locator('.voice-hint-btn').click());
  expect(jarvis).toMatchObject({ pipelineType: 'stt-llm-tts', llm_provider: 'anthropic' });
});

test('a key connected here opens its models at once', async ({ app: page }) => {
  await page.route('**/localhost:8080/models/llm', (route) =>
    route.fulfill({ json: { models: [LLM] } }),
  );
  let connected: Record<string, { hint: string }> = {};
  await page.route('**/localhost:8080/providers**', (route) =>
    route.fulfill({ json: { enabled: true, connected } }),
  );
  await page.route('**/localhost:8080/providers/openai/key', (route) => {
    connected = { openai: { hint: '1234' } };
    return route.fulfill({ json: { ok: true } });
  });
  // What the agent said on the last call: it has no OpenAI key.
  await page.addInitScript(() =>
    window.localStorage.setItem(
      'kwami-brain-status',
      JSON.stringify({
        enabled: true,
        providers: { openai: false },
        voiceProviders: {},
        voiceKeys: { llm: { openai: false, anthropic: true } },
        tavily: false,
        usableModels: [],
        spend: { month: '2026-12', usd: 0, budgetUsd: 150, byModel: {} },
        tasks: [],
        receivedAt: Date.now(),
      }),
    ),
  );
  await seedUi(page, { panel: 'models' });
  await gotoApp(page);

  await page.getByRole('button', { name: 'Price', exact: true }).click(READY);
  const model = page.locator('.model-card', { hasText: 'GPT-6 Luna' });
  await expect(model).toHaveClass(/locked/);

  const openai = page.locator('.provider', { hasText: 'OpenAI' });
  await openai.getByRole('button', { name: 'Connect' }).click();
  await openai.locator('input.key').fill('sk-test-1234');
  await openai.locator('.connect .base-btn').last().click();

  await expect(model).not.toHaveClass(/locked/);
});

test('models that could not be loaded say so and can be tried again', async ({ app: page }) => {
  let up = false;
  await page.route('**/localhost:8080/models/llm', (route) =>
    up
      ? route.fulfill({ json: { models: [LLM] } })
      : route.fulfill({ status: 500, json: { detail: 'down' } }),
  );
  await seedUi(page, { panel: 'models' });
  await gotoApp(page);

  const alert = page.getByRole('alert').filter({ hasText: 'The models could not be loaded.' });
  await expect(alert).toBeVisible(READY);

  up = true;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(alert).toBeHidden();
  await page.getByRole('button', { name: 'Price', exact: true }).click();
  await expect(page.locator('.model-card', { hasText: 'GPT-6 Luna' })).toBeVisible();
});

test('a typed value stays inside its limits', async ({ app: page }) => {
  await seedUi(page, { panel: 'models' });
  await gotoApp(page);
  const budget = page.getByLabel('Monthly budget');
  await budget.fill('900', READY);
  await budget.blur();
  await expect(budget).toHaveValue('150');
});
