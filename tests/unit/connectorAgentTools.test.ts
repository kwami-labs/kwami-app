/**
 * The connected apps as the agent sees them. What matters: an app is found and described
 * without registering its tools, a change waits for the user, and each call goes out as the
 * signed-in user.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { describeTools, useConnectorAgentTools } from '@/composables/useConnectorAgentTools';
import { resetConnectors, useConnectors } from '@/composables/useConnectors';
import { i18n } from '@/i18n';

type Handler = (args: Record<string, unknown>) => Promise<unknown>;

const registered = new Map<string, { description: string; handler: Handler }>();
const approve = { value: true };
const asked: { title: string; message: string }[] = [];

vi.mock('@/composables/useAgentActionState', () => ({
  useAgentActionState: () => ({
    requestConfirmation: vi.fn(async (options: { title: string; message: string }) => {
      asked.push(options);
      return approve.value;
    }),
  }),
}));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/apiClient', async (original) => ({
  ...(await original<typeof import('@/lib/apiClient')>()),
  api,
  getAuthToken: async () => 'jwt-1',
}));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  category: 'tasks',
  connected: true,
  needs_reconnect: false,
  ...over,
});

const requests: { url: string; auth: string | null; method: string; params: unknown }[] = [];
let answer: { status: number } | null = null;

beforeEach(() => {
  registered.clear();
  asked.length = 0;
  requests.length = 0;
  approve.value = true;
  answer = null;
  setActivePinia(createPinia());
  resetConnectors();
  api.get.mockResolvedValue({
    enabled: true,
    connectors: [
      row('todoist'),
      row('paypal', { category: 'money' }),
      row('notion', { connected: false }),
      row('linear', { needs_reconnect: true }),
    ],
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const headers = new Headers(init.headers);
      requests.push({
        url: String(input),
        auth: headers.get('Authorization'),
        method: body.method,
        params: body.params,
      });
      if (answer && body.method !== 'initialize') return new Response(null, answer);
      const results: Record<string, unknown> = {
        initialize: { protocolVersion: '2025-06-18', serverInfo: {}, capabilities: {} },
        'tools/list': {
          tools: [
            { name: 'find-tasks', description: 'Find tasks by text' },
            {
              name: 'add-tasks',
              description: 'Add tasks',
              inputSchema: { type: 'object', properties: { content: { type: 'string' } } },
              annotations: { destructiveHint: false },
            },
            { name: 'delete-object', description: 'Delete anything' },
          ],
        },
        'tools/call': { content: [{ type: 'text', text: 'done' }] },
      };
      if (!('id' in body)) return new Response(null, { status: 202 });
      return Response.json({ jsonrpc: '2.0', id: body.id, result: results[body.method] });
    }),
  );
  const Host = defineComponent({
    setup() {
      useConnectorAgentTools().registerConnectorTools({
        registerTool: (def: { name: string; description: string; handler: Handler }) =>
          registered.set(def.name, def),
      } as never);
      return () => h('div');
    },
  });
  mount(Host, { global: { plugins: [i18n] } });
});

const lookUp = (args: Record<string, unknown>) =>
  registered.get('look_up_app_tools')!.handler(args);
const run = (args: Record<string, unknown>) => registered.get('use_app_tool')!.handler(args);
const called = () => requests.filter((r) => r.method === 'tools/call');

describe('connected apps', () => {
  it('says which apps there are, and what one can do', async () => {
    expect(await lookUp({})).toEqual({
      connected: ['Todoist', 'Paypal'],
      can_be_connected: ['Notion'],
    });
    expect(await lookUp({ app: 'Todoist', query: 'add a task' })).toMatchObject({
      app: 'Todoist',
      matches: [
        { tool: 'add-tasks', arguments: { properties: { content: { type: 'string' } } } },
        {},
        {},
      ],
    });
    expect(requests[0]).toMatchObject({ auth: 'Bearer jwt-1' });
    expect(requests[0].url).toMatch(/\/connectors\/todoist\/mcp$/);
  });

  it('runs a tool with arguments written as text, and opens the app once', async () => {
    const args = { app: 'todoist', tool: 'add-tasks', arguments: '{"content":"Milk"}' };
    expect(await run(args)).toBe('done');
    expect(await run({ ...args, arguments: { content: 'Eggs' } })).toBe('done');
    expect(called().map((c) => c.params)).toEqual([
      { name: 'add-tasks', arguments: { content: 'Milk' } },
      { name: 'add-tasks', arguments: { content: 'Eggs' } },
    ]);
    expect(requests.filter((r) => r.method === 'initialize')).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it('sends nothing the user said no to', async () => {
    approve.value = false;
    const args = { app: 'todoist', tool: 'delete-object', arguments: '{"id":"7"}' };
    expect(await run(args)).toMatchObject({ ok: false });
    expect(asked[0].title).toContain('Todoist');
    expect(asked[0].message).toContain('id: 7');
    expect(called()).toEqual([]);
  });

  it('asks before any change where money moves', async () => {
    await run({ app: 'paypal', tool: 'add-tasks', arguments: '{}' });
    expect(asked).toHaveLength(1);
    await run({ app: 'paypal', tool: 'find-tasks', arguments: '{}' });
    expect(asked).toHaveLength(1);
  });

  it('tells the model what to do about an app it cannot use', async () => {
    expect(await run({ app: 'Notion', tool: 'x' })).toMatchObject({
      error: expect.stringContaining('not connected'),
    });
    expect(await run({ app: 'linear', tool: 'x' })).toMatchObject({
      error: expect.stringContaining('connected again'),
    });
    expect(await run({ app: 'Myspace', tool: 'x' })).toMatchObject({
      error: expect.stringContaining('Connected: Todoist, Paypal'),
    });
    expect(await run({ app: 'todoist', tool: 'add-tasks', arguments: 'milk' })).toMatchObject({
      ok: false,
    });
    expect(await run({ app: 'todoist', tool: 'nope' })).toMatchObject({
      error: expect.stringContaining('no tool "nope"'),
      matches: expect.any(Array),
    });
    expect(called()).toEqual([]);
  });

  it('asks the API again when a service stopped accepting the link', async () => {
    await lookUp({ app: 'todoist' });
    api.get.mockClear();
    answer = { status: 409 };
    expect(await run({ app: 'todoist', tool: 'find-tasks' })).toMatchObject({
      error: expect.stringContaining('connected again'),
    });
    expect(api.get).toHaveBeenCalledWith('/connectors');
  });

  it('keeps nothing of the last user', async () => {
    await lookUp({ app: 'todoist' });
    resetConnectors();
    expect(useConnectors().connectors.value).toEqual([]);
  });
});

describe('describeTools', () => {
  it('never sends more than the agent keeps', () => {
    const tools = Array.from({ length: 80 }, (_, i) => ({
      name: `tool_${i}`,
      description: 'x'.repeat(900),
    }));
    const out = describeTools(tools, 'tool');
    expect(JSON.stringify(out).length).toBeLessThan(4000);
    expect((out.matches as unknown[]).length).toBeGreaterThan(1);
  });
});
