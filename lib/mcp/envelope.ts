// Builds the exact { name, arguments } sent to the Upwork MCP server.
// Kept free of session/vault imports so it can be unit tested.

export type EnvelopeMode = "full" | "compact";

export type EnvelopeAccount = { orgUid: string; role: string };

// Meta tools whose arguments are flat (no action/params envelope).
export const FLAT_ARG_TOOLS: ReadonlySet<string> = new Set([
  "list_accounts",
  "get_tool_help",
  "search_tools",
  "execute_tool",
]);

// Upwork's server namespaces its tools (e.g. `upwork__list_accounts`), so match
// the bare name exactly or as an underscore-delimited suffix.
export function resolveToolName(tools: string[], name: string): string {
  if (tools.includes(name)) return name;
  const bare = name.replace(/^_+/, "");
  return (
    tools.find((tool) => tool.endsWith(`__${bare}`)) ??
    tools.find((tool) => tool.endsWith(`_${bare}`)) ??
    name
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function buildToolCall(input: {
  mode: EnvelopeMode;
  tools: string[];
  toolName: string;
  args: Record<string, unknown>;
  account?: EnvelopeAccount;
  skipAccount?: boolean;
}): { name: string; arguments: Record<string, unknown> } {
  const { mode, tools, toolName, args, account, skipAccount } = input;

  if (FLAT_ARG_TOOLS.has(toolName)) {
    return { name: resolveToolName(tools, toolName), arguments: args };
  }

  if (mode === "compact") {
    const action = typeof args.action === "string" ? args.action : undefined;
    const params = { ...args };
    delete params.action;
    delete params.org_uid;
    delete params.role;
    return {
      name: resolveToolName(tools, "execute_tool"),
      arguments: {
        tool_name: resolveToolName(tools, toolName).replace(/^_/, ""),
        ...(action ? { action } : {}),
        ...(account ? { org_uid: account.orgUid, role: account.role } : {}),
        params,
      },
    };
  }

  // Upwork action tools take { action, org_uid, params: {...} }. Arguments
  // left at the top level are silently ignored by the server (e.g. find_jobs
  // action=get then fails with "id is required").
  const { action, params: explicitParams, ...rest } = args;
  delete rest.org_uid;
  const params = {
    ...(isPlainObject(explicitParams) ? explicitParams : {}),
    ...rest,
  };
  return {
    name: resolveToolName(tools, toolName),
    arguments: {
      ...(action !== undefined ? { action } : {}),
      ...(!skipAccount && account ? { org_uid: account.orgUid } : {}),
      ...(Object.keys(params).length > 0 ? { params } : {}),
    },
  };
}
