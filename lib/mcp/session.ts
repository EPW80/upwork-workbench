import {
  Client,
  IssuerMismatchError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import {
  APP_NAME,
  APP_VERSION,
  OAUTH_PENDING_TTL_MS,
  UPSTREAM_TIMEOUT_MS,
  UPWORK_MCP_URL,
} from "@/lib/config";
import {
  AuthError,
  DeliveryUncertainError,
  RateLimitError,
  UpstreamError,
  ValidationError,
  VaultError,
} from "@/lib/errors";
import { cacheClear } from "@/lib/mcp/cache";
import {
  WorkbenchOAuthProvider,
} from "@/lib/mcp/oauth-provider";
import { buildToolCall, resolveToolName } from "@/lib/mcp/envelope";
import {
  parseAccounts,
  parseToolResult,
  type ToolPayload,
  type UpworkAccount,
} from "@/lib/mcp/parse";
import {
  clearVaultSecrets,
  readVault,
  updateVault,
  type VaultData,
} from "@/lib/mcp/vault";
import {
  AccountMismatchError,
  PreviewLedger,
  type PendingPreview,
} from "@/lib/security/confirm-gate";
import { assertOAuthState } from "@/lib/security/oauth-state";

// Reads that are safe to retry once after the MCP session is reset.
const READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  "get_freelancer_dashboard",
  "find_jobs",
  "find_saved_jobs",
  "get_profile",
  "get_agency",
  "get_freelancer_financials",
  "list_freelancer_proposals",
  "list_offers",
  "list_contracts",
  "list_milestones",
  "get_messages",
  "list_accounts",
]);

const AUTH_ERROR_CODES: ReadonlySet<string> = new Set([
  "unauthorized",
  "unauthenticated",
  "token_expired",
  "invalid_token",
  "auth_required",
]);

export type ToolMode = "full" | "compact";

type LiveSession = {
  client: Client;
  transport: StreamableHTTPClientTransport;
  provider: WorkbenchOAuthProvider;
  tools: string[];
  mode: ToolMode;
  accounts: UpworkAccount[];
};

const globalState = globalThis as typeof globalThis & {
  __upworkWorkbench?: {
    live: LiveSession | null;
    connecting: Promise<LiveSession> | null;
    previews: Map<string, PendingPreview>;
    generation: number;
  };
};

function state() {
  if (!globalState.__upworkWorkbench) {
    globalState.__upworkWorkbench = {
      live: null,
      connecting: null,
      previews: new Map(),
      generation: 0,
    };
  }
  return globalState.__upworkWorkbench;
}

export function previewLedger(): PreviewLedger {
  // Share data across Next bundles, but throw the calling route's error classes.
  return new PreviewLedger(state().previews);
}

function createClient(): Client {
  return new Client(
    { name: APP_NAME, version: APP_VERSION },
    { versionNegotiation: { mode: "auto" } },
  );
}

function createTransport(provider: WorkbenchOAuthProvider, callback = false) {
  return new StreamableHTTPClientTransport(new URL(UPWORK_MCP_URL), {
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (response.status === 429) {
        const hint = response.headers.get("retry-after");
        const seconds = Number(hint) || (Date.parse(hint ?? "") - Date.now()) / 1000;
        await response.body?.cancel();
        throw new RateLimitError("Upwork rate limit reached.", seconds > 0 ? seconds : undefined);
      }
      return response;
    },
    authProvider: callback ? provider : provider.transportAuth(),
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
  const { tools } = await client.listTools(undefined, {
    timeout: UPSTREAM_TIMEOUT_MS,
  });
  return tools.map((tool) => tool.name);
}

function connectClient(
  client: Client,
  transport: StreamableHTTPClientTransport,
) {
  return client.connect(transport, {
    timeout: UPSTREAM_TIMEOUT_MS,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

function connectionFailure(error: unknown) {
  if (error instanceof UnauthorizedError) return new AuthError();
  return isRetryableTransportFailure(error) ? transportFailure(error) : error;
}

function assertActiveConnection(generation: number): void {
  if (state().generation !== generation) {
    throw new AuthError("The Upwork connection was cancelled. Sign in again.");
  }
}

function detectMode(tools: string[]): ToolMode {
  return hasTool(tools, "execute_tool") && hasTool(tools, "search_tools")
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
      const result = await client.callTool(
        {
          name: "set_tool_mode",
          arguments: args,
        },
        { timeout: UPSTREAM_TIMEOUT_MS },
      );
      if (result.isError) continue;
      const refreshed = await listToolNames(client);
      if (detectMode(refreshed) === "compact") {
        return { tools: refreshed, mode: "compact" };
      }
    } catch (error) {
      if (error instanceof UnauthorizedError || isTimeoutError(error))
        throw error;
      // Try the next documented mode name.
    }
  }

  return { tools, mode: "full" };
}

async function connectWithTokens(generation: number): Promise<LiveSession> {
  const provider = new WorkbenchOAuthProvider(() =>
    assertActiveConnection(generation),
  );
  const client = createClient();
  const transport = createTransport(provider);
  try {
    await connectClient(client, transport);
    assertActiveConnection(generation);
  } catch (error) {
    await closeQuietly(transport);
    throw error;
  }
  return activateLive(client, transport, provider, generation);
}

// Shared by the reconnect path and the post-callback path. Only publishes the
// session to global state once accounts load, so a half-open session never
// poisons later requests.
async function activateLive(
  client: Client,
  transport: StreamableHTTPClientTransport,
  provider: WorkbenchOAuthProvider,
  generation: number,
): Promise<LiveSession> {
  try {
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
    live.accounts = await loadAccounts(live);
    assertActiveConnection(generation);
    await autoSelectSingleAccount(live, generation);
    assertActiveConnection(generation);
    state().live = live;
    return live;
  } catch (error) {
    await closeQuietly(transport);
    throw connectionFailure(error);
  }
}

async function autoSelectSingleAccount(live: LiveSession, generation: number) {
  const vault = await readVault();
  const talent = live.accounts.filter(
    (account) => account.role === "TALENT" || account.role === "FL_AGENCY",
  );
  if (
    talent.some((account) => account.orgUid === vault.selectedAccount?.orgUid)
  )
    return;
  if (vault.selectedAccount || talent.length === 1) {
    await storeSelection(
      talent.length === 1 ? talent[0] : undefined,
      generation,
    );
  }
}

async function loadAccounts(live: LiveSession): Promise<UpworkAccount[]> {
  const payload = await callToolOn(
    live,
    "list_accounts",
    {},
    { skipAccount: true },
  );
  return parseAccounts(payload.data);
}

export async function getLiveSession(): Promise<LiveSession> {
  const current = state();
  if (current.live) return current.live;
  if (current.connecting) return current.connecting;

  // Publish before the first await so simultaneous requests share startup.
  const generation = current.generation;
  const connecting = (async () => {
    const vault = await readVault();
    assertActiveConnection(generation);
    if (!vault.tokens) throw new AuthError();
    try {
      return await connectWithTokens(generation);
    } catch (error) {
      throw connectionFailure(error);
    }
  })();
  current.connecting = connecting;
  try {
    return await connecting;
  } finally {
    if (current.connecting === connecting) current.connecting = null;
  }
}

export async function startOAuth(): Promise<
  { connected: true } | { connected: false; authorizationUrl: string }
> {
  const current = state();
  const generation = current.generation;
  if (current.live) return { connected: true };

  const vault = await readVault();
  if (vault.tokens) {
    try {
      await getLiveSession();
      return { connected: true };
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      assertActiveConnection(generation);
      await resetLiveSession();
    }
  }

  assertActiveConnection(generation);
  const provider = new WorkbenchOAuthProvider(() =>
    assertActiveConnection(generation),
  );
  const client = createClient();
  const transport = createTransport(provider);

  try {
    await connectClient(client, transport);
    assertActiveConnection(generation);
    await activateLive(client, transport, provider, generation);
    return { connected: true };
  } catch (error) {
    if (
      !(error instanceof UnauthorizedError) ||
      current.generation !== generation
    ) {
      await closeQuietly(transport);
      throw connectionFailure(error);
    }
    if (!provider.authorizationUrl) {
      await closeQuietly(transport);
      throw new AuthError("Upwork did not return an authorization URL.");
    }
    try {
      await provider.persistAttempt();
    } finally {
      await closeQuietly(transport);
    }
    return {
      connected: false,
      authorizationUrl: provider.authorizationUrl.toString(),
    };
  }
}

const PENDING_AUTH_MISSING =
  "No Upwork sign-in is in progress. Start connect again.";
const PENDING_AUTH_EXPIRED = "Upwork sign-in expired. Start connect again.";

// Claim exactly one flow. Only the winning callback retains its verifier.
export async function finishOAuth(params: URLSearchParams): Promise<void> {
  const generation = state().generation;
  const redemption = crypto.randomUUID();
  let verifier: string | undefined;
  let expired = false;
  await updateVault((vault) => {
    assertActiveConnection(generation);
    const pending = vault.pendingAuth;
    if (!pending) throw new Error(PENDING_AUTH_MISSING);
    assertOAuthState(pending.state, params.get("state"));
    const age = Date.now() - pending.startedAt;
    expired = !Number.isFinite(age) || age < 0 || age >= OAUTH_PENDING_TTL_MS;
    if (!expired && !params.has("error") && vault.oauthState === pending.state) {
      verifier = vault.codeVerifier;
      if (verifier) vault.redeeming = redemption;
    }
    vault.pendingAuth = undefined;
    vault.oauthState = undefined;
    vault.codeVerifier = undefined;
  });
  if (expired) throw new Error(PENDING_AUTH_EXPIRED);
  if (params.has("error")) throw new Error("Upwork sign-in was cancelled or rejected.");
  if (!verifier) throw new Error(PENDING_AUTH_MISSING);

  const provider = new WorkbenchOAuthProvider(
    () => assertActiveConnection(generation), verifier, redemption,
  );
  const transport = createTransport(provider, true);
  try {
    await transport.finishAuth(params);
  } catch (error) {
    if (error instanceof IssuerMismatchError) {
      throw new Error("Authorization failed: issuer mismatch");
    }
    throw error;
  } finally {
    await closeQuietly(transport);
    await updateVault((vault) => {
      if (vault.redeeming === redemption) vault.redeeming = undefined;
    });
  }
  assertActiveConnection(generation);
  await getLiveSession();
}

export async function disconnect(clearSecrets = true): Promise<void> {
  const current = state();
  const liveTransport = current.live?.transport;
  current.generation += 1;
  current.live = null;
  current.connecting = null;
  current.previews = new Map();
  cacheClear();
  await Promise.all([
    closeQuietly(liveTransport),
    clearSecrets ? clearVaultSecrets() : undefined,
  ]);
}

// Drops a broken in-memory session and its cached reads so the next call
// reconnects (and re-authenticates) instead of reusing a dead transport.
async function resetLiveSession(
  onlyIf?: LiveSession,
  clearPreviews = false,
): Promise<void> {
  const current = state();
  if (onlyIf && current.live !== onlyIf) return;
  const live = current.live;
  current.live = null;
  // Recoverable transport resets retain account-bound previews. Only auth,
  // disconnect, or an explicit account switch may clear human approvals.
  if (clearPreviews) current.previews = new Map();
  cacheClear();
  await closeQuietly(live?.transport);
}

async function storeSelection(
  account: UpworkAccount | undefined,
  generation: number,
) {
  let changed = false;
  await updateVault((vault) => {
    assertActiveConnection(generation);
    changed = vault.selectedAccount?.orgUid !== account?.orgUid;
    vault.selectedAccount = account && {
      orgUid: account.orgUid,
      role: account.role,
      name: account.name,
      roleLabel: account.roleLabel,
    };
  });
  if (changed) {
    cacheClear();
    state().previews = new Map();
  }
}

export async function selectAccount(orgUid: string): Promise<UpworkAccount> {
  const generation = state().generation;
  const live = await getLiveSession();
  const account = live.accounts.find((item) => item.orgUid === orgUid);
  if (!account) {
    throw new ValidationError(
      "That Upwork account is not available on this login.",
    );
  }
  if (account.role !== "TALENT" && account.role !== "FL_AGENCY") {
    throw new ValidationError(
      "This workbench is for freelancer and agency accounts.",
    );
  }
  await storeSelection(account, generation);
  return account;
}

export async function sessionStatus() {
  let vault: VaultData = { clients: {} };
  let vaultError: string | undefined;
  try {
    vault = await readVault();
  } catch (error) {
    vaultError =
      error instanceof Error
        ? error.message
        : "The local Upwork vault could not be read.";
  }
  const live = state().live;
  return {
    connected: Boolean(live || vault.tokens),
    live: Boolean(live),
    pendingAuth: Boolean(vault.pendingAuth && Date.now() - vault.pendingAuth.startedAt < OAUTH_PENDING_TTL_MS),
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
    ...(vaultError ? { error: vaultError } : {}),
  };
}

function hasTool(tools: string[], name: string): boolean {
  return tools.includes(resolveToolName(tools, name));
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: string }).code;
  return (
    code === "RequestTimeout" ||
    error.name === "TimeoutError" ||
    error.name === "AbortError" ||
    /timed out|timeout/i.test(error.message)
  );
}

// Anything that reaches the retry check is either typed (already handled) or
// came from the transport/protocol itself, which means the session is suspect.
function isRetryableTransportFailure(error: unknown): boolean {
  return !(
    error instanceof AuthError ||
    error instanceof AccountMismatchError ||
    error instanceof RateLimitError ||
    error instanceof UpstreamError ||
    error instanceof ValidationError ||
    error instanceof VaultError
  );
}

function transportFailure(error: unknown): UpstreamError {
  if (isTimeoutError(error)) {
    return new UpstreamError("Upwork did not answer in time. Try again.");
  }
  const detail =
    error instanceof Error && error.message
      ? error.message
      : "Upwork MCP call failed.";
  return new UpstreamError(detail);
}

function looksLikeAuthFailure(payload: ToolPayload): boolean {
  const code = (payload.errorCode ?? "").toLowerCase();
  if (AUTH_ERROR_CODES.has(code)) return true;
  return /\bsign in\b|\bunauthori[sz]ed\b|token (?:has )?expired|not authenticated/i.test(
    payload.text,
  );
}

async function callToolOn(
  live: LiveSession,
  toolName: string,
  args: Record<string, unknown>,
  options?: { skipAccount?: boolean; accountId?: string },
): Promise<ToolPayload> {
  const vault = await readVault();
  const account = vault.selectedAccount;
  if (!options?.skipAccount && state().live !== live) {
    throw new UpstreamError(
      "The Upwork session changed before dispatch. Please try again.",
    );
  }
  if (!options?.skipAccount && !account) {
    throw new ValidationError("Select a freelancer account first.");
  }
  if (options?.accountId && options.accountId !== account?.orgUid) {
    throw new AccountMismatchError();
  }

  let result;
  try {
    result = await live.client.callTool(
      buildToolCall({
        mode: live.mode,
        tools: live.tools,
        toolName,
        args,
        account: account ?? undefined,
        skipAccount: options?.skipAccount,
      }),
      { timeout: UPSTREAM_TIMEOUT_MS },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw new AuthError("Sign in to Upwork to continue.");
    }
    throw error;
  }

  const payload = parseToolResult(result);
  if (payload.isError) {
    const detail =
      payload.text ||
      (typeof payload.data === "object"
        ? JSON.stringify(payload.data)
        : "Tool failed");
    const trace = payload.traceId ? ` Trace ID: ${payload.traceId}.` : "";
    if (looksLikeAuthFailure(payload)) {
      throw new AuthError(`${detail}${trace}`);
    }
    const rateLimited =
      ["rate_limited", "rate_limit", "too_many_requests", "throttled"].includes(
        (payload.errorCode ?? "").toLowerCase(),
      ) ||
      (Number.isFinite(payload.retryAfterSeconds) &&
        (payload.retryAfterSeconds ?? 0) > 0);
    if (rateLimited) {
      const retryAfterSeconds =
        Number.isFinite(payload.retryAfterSeconds) &&
        (payload.retryAfterSeconds ?? 0) > 0
          ? payload.retryAfterSeconds
          : undefined;
      throw new RateLimitError(
        `${detail}${trace}${retryAfterSeconds ? ` Retry after ${retryAfterSeconds}s.` : ""}`,
        retryAfterSeconds,
      );
    }
    throw new UpstreamError(`${detail}${trace}`);
  }
  return payload;
}

export async function callUpwork(
  toolName: string,
  args: Record<string, unknown> = {},
  options?: { skipAccount?: boolean; accountId?: string },
): Promise<ToolPayload> {
  const live = await getLiveSession();
  try {
    return await callToolOn(live, toolName, args, options);
  } catch (error) {
    if (error instanceof AuthError) {
      await resetLiveSession(live, true);
      throw error;
    }
    if (!isRetryableTransportFailure(error)) throw error;

    // Transport or protocol failure: the cached session is suspect, so drop it.
    await resetLiveSession(live);

    // Never replay a write automatically; only reads get one fresh attempt.
    if (!READ_ONLY_TOOLS.has(toolName)) {
      const verificationUrl =
        toolName === "confirm_preview" && args.type === "proposal"
          ? "https://www.upwork.com/nx/proposals/"
          : toolName === "send_message"
            ? "https://www.upwork.com/messages/"
            : toolName.includes("offer") || toolName.includes("milestone")
              ? "https://www.upwork.com/nx/wm/workroom/"
              : "https://www.upwork.com/";
      throw new DeliveryUncertainError(verificationUrl);
    }

    const fresh = await getLiveSession();
    try {
      return await callToolOn(fresh, toolName, args, options);
    } catch (retryError) {
      if (retryError instanceof AuthError) {
        await resetLiveSession(fresh, true);
        throw retryError;
      }
      if (!isRetryableTransportFailure(retryError)) {
        throw retryError;
      }
      await resetLiveSession(fresh);
      throw transportFailure(retryError);
    }
  }
}

export async function refreshAccounts(): Promise<UpworkAccount[]> {
  if (!state().live) return (await getLiveSession()).accounts;
  const payload = await callUpwork("list_accounts", {}, { skipAccount: true });
  const accounts = parseAccounts(payload.data);
  const live = state().live;
  if (live) live.accounts = accounts;
  return accounts;
}
