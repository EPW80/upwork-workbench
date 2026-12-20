import {
  Client,
  IssuerMismatchError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { APP_NAME, APP_VERSION, UPWORK_MCP_URL } from "@/lib/config";
import { cacheClear } from "@/lib/mcp/cache";
import {
  storedOAuthState,
  WorkbenchOAuthProvider,
} from "@/lib/mcp/oauth-provider";
import { parseAccounts, parseToolResult, type ToolPayload, type UpworkAccount } from "@/lib/mcp/parse";
import { clearVaultSecrets, readVault, updateVault } from "@/lib/mcp/vault";
import { PreviewLedger } from "@/lib/security/confirm-gate";
import { assertOAuthState } from "@/lib/security/oauth-state";

export type ToolMode = "full" | "compact";

type LiveSession = {
  client: Client;
  transport: StreamableHTTPClientTransport;
  provider: WorkbenchOAuthProvider;
  tools: string[];
  mode: ToolMode;
  accounts: UpworkAccount[];
};

type PendingAuth = {
  client: Client;
  transport: StreamableHTTPClientTransport;
  provider: WorkbenchOAuthProvider;
};

const globalState = globalThis as typeof globalThis & {
  __upworkWorkbench?: {
    live: LiveSession | null;
    pending: PendingAuth | null;
    connecting: Promise<LiveSession> | null;
    previews: PreviewLedger;
  };
};

function state() {
  if (!globalState.__upworkWorkbench) {
    globalState.__upworkWorkbench = {
      live: null,
      pending: null,
      connecting: null,
      previews: new PreviewLedger(),
    };
  }
  return globalState.__upworkWorkbench;
}

export function previewLedger(): PreviewLedger {
  return state().previews;
}

function createClient(): Client {
  return new Client(
    { name: APP_NAME, version: APP_VERSION },
    { versionNegotiation: { mode: "auto" } },
  );
}

function createTransport(provider: WorkbenchOAuthProvider) {
  return new StreamableHTTPClientTransport(new URL(UPWORK_MCP_URL), {
    authProvider: provider,
  });
}

async function closeQuietly(target?: { close: () => Promise<void> } | null) {
  if (!target) return;
  try {
    await target.close();
  } catch {
    // Closing a half-open transport is best-effort.
  }
}

async function listToolNames(client: Client): Promise<string[]> {
  const { tools } = await client.listTools();
  return tools.map((tool) => tool.name);
}

function detectMode(tools: string[]): ToolMode {
  return tools.includes("execute_tool") && tools.includes("search_tools")
    ? "compact"
    : "full";
}

async function maybeEnableCompactMode(
  client: Client,
  tools: string[],
): Promise<{ tools: string[]; mode: ToolMode }> {
  if (detectMode(tools) === "compact") {
    return { tools, mode: "compact" };
  }
  if (!tools.includes("set_tool_mode")) {
    return { tools, mode: "full" };
  }

  const attempts = [
    { mode: "compact" },
    { mode: "search" },
    { mode: "search_and_execute" },
    { tool_mode: "compact" },
  ];

  for (const args of attempts) {
    try {
      const result = await client.callTool({
        name: "set_tool_mode",
        arguments: args,
      });
      if (result.isError) continue;
      const refreshed = await listToolNames(client);
      if (detectMode(refreshed) === "compact") {
        return { tools: refreshed, mode: "compact" };
      }
    } catch {
      // Try the next documented mode name.
    }
  }

  return { tools, mode: "full" };
}

async function connectWithTokens(): Promise<LiveSession> {
  const provider = new WorkbenchOAuthProvider();
  const client = createClient();
  const transport = createTransport(provider);
  await client.connect(transport);
  const listed = await listToolNames(client);
  const compacted = await maybeEnableCompactMode(client, listed);
  const live: LiveSession = {
    client,
    transport,
    provider,
    tools: compacted.tools,
    mode: compacted.mode,
    accounts: [],
  };
  state().live = live;
  live.accounts = await loadAccounts(live);
  const vault = await readVault();
  if (!vault.selectedAccount) {
    const talent = live.accounts.filter(
      (account) => account.role === "TALENT" || account.role === "FL_AGENCY",
    );
    if (talent.length === 1) {
      await selectAccount(talent[0].orgUid);
    }
  }
  return live;
}

async function loadAccounts(live: LiveSession): Promise<UpworkAccount[]> {
  const payload = await callToolOn(live, "list_accounts", {}, { skipAccount: true });
  return parseAccounts(payload.data);
}

export async function getLiveSession(): Promise<LiveSession> {
  const current = state();
  if (current.live) return current.live;
  if (current.connecting) return current.connecting;

  const vault = await readVault();
  if (!vault.tokens) {
    throw new Error("Sign in to Upwork to continue.");
  }

  current.connecting = connectWithTokens().finally(() => {
    current.connecting = null;
  });
  return current.connecting;
}

export async function startOAuth(): Promise<
  | { connected: true }
  | { connected: false; authorizationUrl: string }
> {
  const current = state();
  if (current.live) return { connected: true };

  const vault = await readVault();
  if (vault.tokens) {
    try {
      await getLiveSession();
      return { connected: true };
    } catch {
      await disconnect(false);
    }
  }

  await closeQuietly(current.pending?.transport);
  const provider = new WorkbenchOAuthProvider();
  const client = createClient();
  const transport = createTransport(provider);

  try {
    await client.connect(transport);
    current.live = {
      client,
      transport,
      provider,
      tools: await listToolNames(client),
      mode: "full",
      accounts: [],
    };
    return { connected: true };
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) {
      await closeQuietly(transport);
      throw error;
    }
    if (!provider.authorizationUrl) {
      await closeQuietly(transport);
      throw new Error("Upwork did not return an authorization URL.");
    }
    current.pending = { client, transport, provider };
    return {
      connected: false,
      authorizationUrl: provider.authorizationUrl.toString(),
    };
  }
}

export async function finishOAuth(params: URLSearchParams): Promise<void> {
  const current = state();
  const pending = current.pending;
  if (!pending) {
    throw new Error("No Upwork sign-in is in progress. Start connect again.");
  }

  const expected = pending.provider.lastState ?? (await storedOAuthState());
  assertOAuthState(expected, params.get("state"));

  if (params.get("error")) {
    current.pending = null;
    await closeQuietly(pending.transport);
    throw new Error("Upwork sign-in was cancelled or rejected.");
  }

  try {
    await pending.transport.finishAuth(params);
  } catch (error) {
    current.pending = null;
    await closeQuietly(pending.transport);
    if (error instanceof IssuerMismatchError) {
      throw new Error("Authorization failed: issuer mismatch");
    }
    throw error;
  }

  await closeQuietly(pending.transport);
  current.pending = null;
  await connectWithTokens();
}

export async function disconnect(clearSecrets = true): Promise<void> {
  const current = state();
  await closeQuietly(current.live?.transport);
  await closeQuietly(current.pending?.transport);
  current.live = null;
  current.pending = null;
  current.previews.clear();
  cacheClear();
  if (clearSecrets) {
    await clearVaultSecrets();
  }
}

export async function selectAccount(orgUid: string): Promise<UpworkAccount> {
  const live = await getLiveSession();
  const account = live.accounts.find((item) => item.orgUid === orgUid);
  if (!account) {
    throw new Error("That Upwork account is not available on this login.");
  }
  if (account.role !== "TALENT" && account.role !== "FL_AGENCY") {
    throw new Error("This workbench is for freelancer and agency accounts.");
  }
  await updateVault((vault) => {
    vault.selectedAccount = {
      orgUid: account.orgUid,
      role: account.role,
      name: account.name,
      roleLabel: account.roleLabel,
    };
  });
  return account;
}

export async function sessionStatus() {
  const vault = await readVault();
  const live = state().live;
  return {
    connected: Boolean(live || vault.tokens),
    live: Boolean(live),
    pendingAuth: Boolean(state().pending),
    mode: live?.mode ?? null,
    accounts: (live?.accounts ?? []).map((account) => ({
      name: account.name,
      roleLabel: account.roleLabel,
      role: account.role,
      suspended: account.suspended,
      orgUid: account.orgUid,
    })),
    selectedAccount: vault.selectedAccount
      ? {
          name: vault.selectedAccount.name,
          roleLabel: vault.selectedAccount.roleLabel,
          role: vault.selectedAccount.role,
          orgUid: vault.selectedAccount.orgUid,
        }
      : null,
  };
}

function resolveToolName(tools: string[], name: string): string {
  if (tools.includes(name)) return name;
  const underscored = name.startsWith("_") ? name : `_${name}`;
  if (tools.includes(underscored)) return underscored;
  return name;
}

async function callToolOn(
  live: LiveSession,
  toolName: string,
  args: Record<string, unknown>,
  options?: { skipAccount?: boolean },
): Promise<ToolPayload> {
  const vault = await readVault();
  const account = vault.selectedAccount;
  if (!options?.skipAccount && !account) {
    throw new Error("Select a freelancer account first.");
  }

  let result;
  if (live.mode === "compact" && toolName !== "list_accounts" && toolName !== "get_tool_help" && toolName !== "search_tools" && toolName !== "execute_tool") {
    const action = typeof args.action === "string" ? args.action : undefined;
    const params = { ...args };
    delete params.action;
    delete params.org_uid;
    delete params.role;
    result = await live.client.callTool({
      name: "execute_tool",
      arguments: {
        tool_name: toolName.replace(/^_/, ""),
        ...(action ? { action } : {}),
        ...(account
          ? { org_uid: account.orgUid, role: account.role }
          : {}),
        params,
      },
    });
  } else {
    const resolved = resolveToolName(live.tools, toolName);
    result = await live.client.callTool({
      name: resolved,
      arguments: {
        ...args,
        ...(!options?.skipAccount && account
          ? { org_uid: account.orgUid }
          : {}),
      },
    });
  }

  const payload = parseToolResult(result);
  if (payload.isError) {
    const detail =
      payload.text ||
      (typeof payload.data === "object" ? JSON.stringify(payload.data) : "Tool failed");
    const trace = payload.traceId ? ` Trace ID: ${payload.traceId}.` : "";
    const retry = payload.retryAfterSeconds
      ? ` Retry after ${payload.retryAfterSeconds}s.`
      : "";
    throw new Error(`${detail}${trace}${retry}`);
  }
  return payload;
}

export async function callUpwork(
  toolName: string,
  args: Record<string, unknown> = {},
  options?: { skipAccount?: boolean },
): Promise<ToolPayload> {
  const live = await getLiveSession();
  return callToolOn(live, toolName, args, options);
}

export async function refreshAccounts(): Promise<UpworkAccount[]> {
  const live = await getLiveSession();
  live.accounts = await loadAccounts(live);
  return live.accounts;
}
