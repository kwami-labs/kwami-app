/**
 * Which MCP tool calls wait for the user's yes. Nothing that moves money, speaks to
 * someone else or destroys data runs on the model's word alone: what it read a moment
 * ago, in a mail or a page, may be what asked for it.
 *
 * A server says what its tools do in their annotations, and by the MCP spec a tool that
 * says nothing may be destructive. Many servers say nothing at all, so then the name
 * decides, or every search would ask.
 */
import type { McpTool } from '@/lib/mcpClient';

const READS = new Set(
  'list get search retrieve fetch read find describe show count lookup view query ask check browse resolve'.split(
    ' ',
  ),
);

/** `notion-get-page`, `listPayments`, `API_search`: the verb is first, or after the service. */
function onlyReads(name: string): boolean {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  // "get and delete" reads first and is not a read.
  return !words.includes('and') && words.slice(0, 2).some((word) => READS.has(word));
}

/** `money`: a service where every change costs something, whatever its tools say. */
export function needsApproval(tool: McpTool, money = false): boolean {
  const { readOnlyHint, destructiveHint } = tool.annotations ?? {};
  if (readOnlyHint === true) return false;
  if (destructiveHint === true) return true;
  if (onlyReads(tool.name)) return false;
  return money || destructiveHint !== false;
}

/** The arguments as the dialog shows them, so the user sees what would be sent. */
export function describeArguments(args: Record<string, unknown>): string {
  const text = Object.entries(args)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}
