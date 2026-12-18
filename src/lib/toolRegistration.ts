import type { Kwami, ToolDefinition } from 'kwami';

/**
 * What a client tool is for, as the Tools panel groups it.
 *
 * Ordered as the panel lists them: the user's own first (`custom`, `mcp`),
 * then the app's. `other` catches anything registered outside a labelled
 * batch, so a tool is never missing from the panel just because nobody gave it
 * a group.
 */
export const TOOL_GROUPS = [
  'custom',
  'mcp',
  'interface',
  'appearance',
  'personality',
  'search',
  'memory',
  'assistant',
  'communications',
  'email',
  'calendar',
  'google',
  'connectors',
  'companions',
  'extras',
  // The agent's own, server-side tools: shown from its tool_inventory report,
  // never registered here.
  'agent',
  'other',
] as const;

export type ToolGroupId = (typeof TOOL_GROUPS)[number];

/** The groups whose tools a user created, as opposed to the app's own. */
export const USER_TOOL_GROUPS: ReadonlySet<ToolGroupId> = new Set<ToolGroupId>(['custom', 'mcp']);

/**
 * The app's groups a user may switch off to make room under the model's tool
 * limit. Not `interface`: without it the agent cannot open or move a panel,
 * which is how it shows anything else.
 */
export const OPTIONAL_TOOL_GROUPS: ReadonlySet<ToolGroupId> = new Set<ToolGroupId>([
  'appearance',
  'personality',
  'search',
  'memory',
  'assistant',
  'communications',
  'email',
  'calendar',
  'google',
  'connectors',
  'companions',
  'extras',
]);

export interface ToolBatchScope {
  /**
   * Stands in for the live instance. Registrars take it wherever they take a
   * `Kwami`: its `registerTool` files the tool under the current group and
   * defers the backend sync; everything else is the live instance's.
   */
  instance: Kwami;
  /** The group for every tool registered from here on. */
  group: (id: ToolGroupId) => void;
}

/**
 * Register a burst of tools as one change to the agent.
 *
 * `Kwami.registerTool` sends the agent the whole tool list every time it is
 * called while connected. The app registers its hundred tools in one go -- and
 * again on every language switch, because the descriptions are translated -- so
 * saying "speak English" mid-call sent a hundred copies of a ~37 KB list over
 * the data channel, and the agent rebuilt its tools a hundred times in the
 * middle of its answer. Here the registry and the dispatch table are filled
 * directly (the two halves of `registerTool`), and the list goes out once, at
 * the end, if a session is live.
 *
 * `onRegistered` hears each tool's name with the group it was filed under.
 */
export function registerToolBatch(
  live: Kwami,
  fill: (scope: ToolBatchScope) => void,
  onRegistered: (name: string, group: ToolGroupId) => void,
  options: {
    /**
     * Groups the user switched off: their tools are filed (so the panel can
     * list them) but not registered, and taken back if they were.
     */
    skip?: (group: ToolGroupId) => boolean;
    /** Hears each skipped tool, so the panel can still list it. */
    onSkipped?: (tool: ToolDefinition, group: ToolGroupId) => void;
  } = {},
): void {
  let current: ToolGroupId = 'other';

  // A child of the live instance rather than a copy: `agent`, `soul` and the
  // rest resolve through the prototype to the real objects.
  const instance = Object.create(live, {
    registerTool: {
      value(tool: ToolDefinition) {
        if (options.skip?.(current)) {
          if (live.tools.get(tool.name)) {
            live.tools.unregister(tool.name);
            live.agent.unregisterTool(tool.name);
          }
          options.onSkipped?.(tool, current);
          return;
        }
        live.tools.register(tool);
        if (tool.handler) live.agent.registerTool(tool.name, tool.handler);
        onRegistered(tool.name, current);
      },
    },
  }) as Kwami;

  try {
    fill({ instance, group: (id) => (current = id) });
  } finally {
    // Also after a registrar throws: the tools that did register must reach a
    // live agent, or it would keep offering the previous set.
    syncToolsSoon(live);
  }
}

/** Long enough to take in the servers that connect together, too short to notice. */
const SYNC_MS = 250;
const syncing = new WeakMap<object, ReturnType<typeof setTimeout>>();

/**
 * Send a live agent the tool list as it stands, once, after the last change.
 *
 * Each MCP server adds its tools when it answers, and the list is ~40 KB: five
 * servers used to send it five times, and the agent rebuilt its tools each time.
 */
export function syncToolsSoon(live: Kwami): void {
  clearTimeout(syncing.get(live));
  syncing.set(
    live,
    setTimeout(() => {
      if (live.isConnected()) {
        live.agent.syncConfigToBackend('tools', live.tools.getToolDefinitions());
      }
    }, SYNC_MS),
  );
}

/**
 * Re-insert every other tool after `names`, so `names` lead the registry.
 *
 * The agent sends the model at most 128 tools and, when the app's ~100 plus its
 * own built-ins go over, cuts from the tail -- where anything registered after
 * the app's always landed. Tools the user chose to add go first instead.
 *
 * The registry is a Map: re-setting a key keeps its slot, so the only way to
 * reorder is to take the others out and put them back. Each entry keeps its
 * handler; the agent's dispatch table is keyed by name and untouched.
 */
export function moveToolsToFront(live: Kwami, names: ReadonlySet<string>): void {
  if (!names.size) return;
  for (const tool of live.tools.getAll()) {
    if (names.has(tool.name)) continue;
    live.tools.unregister(tool.name);
    live.tools.register(tool);
  }
}
