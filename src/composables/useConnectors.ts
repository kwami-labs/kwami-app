import { ref } from 'vue';
import { API_BASE, api, getAuthToken } from '@/lib/apiClient';
import { McpClient, McpError, type McpTool } from '@/lib/mcpClient';
import { useAuthStore } from '@/stores/auth';

/**
 * The outside apps the user signed in to: Notion, Todoist, Dropbox...
 *
 * The API keeps the tokens and speaks to each service; here every one of them is an MCP
 * server at `/connectors/{id}/mcp`, opened the first time something needs it.
 */

export interface Connector {
  id: string;
  name: string;
  category: string;
  connected: boolean;
  needs_reconnect: boolean;
}

interface Opened {
  client: McpClient;
  tools: McpTool[];
}

// Module scope: one list and one set of sessions for the panel and the agent's tools.
const connectors = ref<Connector[]>([]);
const enabled = ref(false);
const loaded = ref(false);
const failed = ref(false);
const opened = new Map<string, Promise<Opened>>();
let owner: string | null | undefined;

/** The user's token as it is now: a session lasts longer than one token. */
const signedFetch: typeof fetch = async (input, init) => {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${(await getAuthToken()) ?? ''}`);
  return fetch(input, { ...init, headers });
};

async function load(): Promise<void> {
  const user = useAuthStore().userId;
  if (user !== owner) {
    // Somebody else signed in to this browser: nothing of the last one stays.
    resetConnectors();
    owner = user;
  }
  try {
    const answer = await api.get<{ enabled: boolean; connectors: Connector[] }>('/connectors');
    connectors.value = answer.connectors ?? [];
    enabled.value = Boolean(answer.enabled);
    failed.value = false;
  } catch {
    failed.value = true;
  }
  loaded.value = true;
}

/** Load once per signed-in user. */
async function ensureLoaded(): Promise<void> {
  if (!loaded.value || owner !== useAuthStore().userId) await load();
}

/** Where the user signs in, or null when the service is ready to use already. */
async function connect(id: string, desktop: boolean): Promise<string | null> {
  opened.delete(id);
  // Finding out how a service signs people in can take it several requests.
  const { url } = await api.post<{ url: string | null }>(
    `/connectors/${id}/connect`,
    { desktop },
    { timeoutMs: 60_000 },
  );
  if (!url) await load();
  return url;
}

async function disconnect(id: string): Promise<void> {
  opened.delete(id);
  await api.del(`/connectors/${id}`);
  await load();
}

function open(id: string): Promise<Opened> {
  const known = opened.get(id);
  if (known) return known;
  const session = (async () => {
    const client = new McpClient({ url: `${API_BASE}/connectors/${id}/mcp`, fetch: signedFetch });
    await client.connect();
    return { client, tools: await client.listTools() };
  })();
  opened.set(id, session);
  session.catch(() => opened.delete(id)); // the next call tries again
  return session;
}

/** Run `use` on an open service. One the user has to connect again says so in the panel. */
async function withService<T>(id: string, use: (service: Opened) => Promise<T>): Promise<T> {
  try {
    return await use(await open(id));
  } catch (e) {
    if (e instanceof McpError && e.status === 409) {
      opened.delete(id);
      void load();
    }
    throw e;
  }
}

export function resetConnectors(): void {
  opened.clear();
  connectors.value = [];
  enabled.value = false;
  loaded.value = false;
  failed.value = false;
}

export function useConnectors() {
  return {
    connectors,
    enabled,
    loaded,
    failed,
    load,
    ensureLoaded,
    connect,
    disconnect,
    withService,
  };
}
