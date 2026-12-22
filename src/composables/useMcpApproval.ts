import { useAgentActionState } from '@/composables/useAgentActionState';
import { i18n } from '@/i18n';
import { describeArguments, needsApproval } from '@/lib/mcpApproval';
import type { McpTool } from '@/lib/mcpClient';

/** What the agent hears when the user says no, so it does not try another way. */
export const DECLINED = 'The user did not approve this. Do not retry it.';

/** Under the agent's 30 s wait, with room left for the call itself. */
const DECIDE_MS = 20_000;

export function useMcpApproval() {
  // The app's own instance: the MCP servers are also used outside a component.
  const { t } = i18n.global;
  const actionState = useAgentActionState();

  async function allow(call: {
    service: string;
    tool: McpTool;
    args: Record<string, unknown>;
    money?: boolean;
  }): Promise<boolean> {
    if (!needsApproval(call.tool, call.money)) return true;
    const action = call.tool.annotations?.title || call.tool.name.replace(/[_-]+/g, ' ');
    return actionState.requestConfirmation({
      title: t('connectors.approveTitle', { service: call.service }),
      message: [action, describeArguments(call.args)].filter(Boolean).join('\n'),
      confirmLabel: t('connectors.approve'),
      cancelLabel: t('connectors.decline'),
      timeoutMs: DECIDE_MS,
    });
  }

  return { allow };
}
