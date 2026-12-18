import { useI18n } from 'vue-i18n';
import type { Kwami } from 'kwami';
import { useConnectors, type Connector } from '@/composables/useConnectors';
import { DECLINED, useMcpApproval } from '@/composables/useMcpApproval';
import { McpError, flattenCallResult, sanitizeInputSchema, type McpTool } from '@/lib/mcpClient';

/**
 * The user's connected apps, for the agent: one tool to look up what an app can do and
 * one to do it. An app brings from ten to fifty tools of its own; registering them all
 * would push out the workspace's and travel with every request.
 */

/** Under what the agent keeps of a tool's answer, so a schema never arrives in half. */
const MAX_DETAIL = 3000;
const MAX_LISTED = 60;

type Args = Record<string, unknown>;

const asText = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '');

/** The best matches with their parameters, and the names of the rest. */
export function describeTools(tools: McpTool[], query: string): Args {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2);
  const score = (tool: McpTool) => {
    const name = tool.name.toLowerCase();
    const about = (tool.description ?? '').toLowerCase();
    return words.reduce(
      (sum, word) => sum + (name.includes(word) ? 3 : 0) + (about.includes(word) ? 1 : 0),
      0,
    );
  };
  const ranked = tools
    .map((tool) => ({ tool, score: score(tool) }))
    .sort((a, b) => b.score - a.score)
    .map(({ tool }) => tool);
  const matches: Args[] = [];
  let used = 0;
  for (const tool of ranked) {
    const detail = {
      tool: tool.name,
      description: (tool.description ?? '').slice(0, 300),
      arguments: sanitizeInputSchema(tool.inputSchema ?? { type: 'object' }),
    };
    used += JSON.stringify(detail).length;
    if (matches.length && used > MAX_DETAIL) break;
    matches.push(detail);
  }
  return {
    matches,
    other_tools: ranked.slice(matches.length, matches.length + MAX_LISTED).map((t) => t.name),
  };
}

function asArguments(value: unknown): Args {
  const parsed: unknown = typeof value === 'string' && value.trim() ? JSON.parse(value) : value;
  if (parsed === undefined || parsed === null || parsed === '') return {};
  if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
  return parsed as Args;
}

export function useConnectorAgentTools() {
  const { t } = useI18n();
  const { connectors, ensureLoaded, withService } = useConnectors();
  const approval = useMcpApproval();

  const ready = () => connectors.value.filter((c) => c.connected && !c.needs_reconnect);

  /** The app the model means, or what to tell it when there is none. */
  async function find(value: unknown): Promise<Connector | string> {
    await ensureLoaded();
    const wanted = fold(asText(value));
    const found = connectors.value.find((c) => fold(c.id) === wanted || fold(c.name) === wanted);
    const names = ready().map((c) => c.name);
    const have = names.length ? `Connected: ${names.join(', ')}.` : 'No app is connected yet.';
    if (!found) return `There is no app called "${asText(value)}". ${have}`;
    if (found.needs_reconnect) {
      return `${found.name} has to be connected again, in the connections panel.`;
    }
    if (!found.connected) {
      return `${found.name} is not connected. The user can connect it in the connections panel. ${have}`;
    }
    return found;
  }

  function failure(name: string, e: unknown): Args {
    if (e instanceof McpError && e.status === 409) {
      return { ok: false, error: `${name} has to be connected again, in the connections panel.` };
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  async function lookUp(args: Args): Promise<Args> {
    if (!asText(args.app)) {
      await ensureLoaded();
      return {
        connected: ready().map((c) => c.name),
        can_be_connected: connectors.value.filter((c) => !c.connected).map((c) => c.name),
      };
    }
    const app = await find(args.app);
    if (typeof app === 'string') return { ok: false, error: app };
    try {
      return await withService(app.id, async ({ tools }) => ({
        app: app.name,
        ...describeTools(tools, asText(args.query)),
      }));
    } catch (e) {
      return failure(app.name, e);
    }
  }

  async function run(args: Args): Promise<unknown> {
    const app = await find(args.app);
    if (typeof app === 'string') return { ok: false, error: app };
    let input: Args;
    try {
      input = asArguments(args.arguments);
    } catch {
      return { ok: false, error: 'arguments must be a JSON object' };
    }
    try {
      return await withService(app.id, async ({ client, tools }) => {
        const tool = tools.find((candidate) => candidate.name === asText(args.tool));
        if (!tool) {
          const error = `${app.name} has no tool "${asText(args.tool)}".`;
          return { ok: false, error, ...describeTools(tools, asText(args.tool)) };
        }
        const call = { service: app.name, tool, args: input, money: app.category === 'money' };
        if (!(await approval.allow(call))) return { ok: false, error: DECLINED };
        const result = flattenCallResult(await client.callTool(tool.name, input));
        return result.ok ? result.text : { ok: false, error: result.text };
      });
    } catch (e) {
      return failure(app.name, e);
    }
  }

  function registerConnectorTools(instance: Kwami) {
    const text = { type: 'string' } as const;
    instance.registerTool({
      name: 'look_up_app_tools',
      description: t('connectors.tool.look_up_app_tools'),
      parameters: { app: text, query: text },
      handler: lookUp,
    });
    instance.registerTool({
      name: 'use_app_tool',
      description: t('connectors.tool.use_app_tool'),
      // `arguments` travels as JSON text: its shape depends on the tool, and some
      // providers refuse an object whose properties are not declared.
      parameters: { app: text, tool: text, arguments: text },
      handler: run,
    });
  }

  return { registerConnectorTools };
}
