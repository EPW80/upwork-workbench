import { useMemo, useRef, useState } from "react";
import { isRecord, pickNumber, pickString } from "@/lib/json";
import { extractPreview } from "@/lib/mcp/parse";
import { ApiError, requestJson } from "@/components/shared/api";
import { useRateLimit } from "@/components/hooks/useRateLimit";

export type SessionStatus = {
  connected: boolean;
  live: boolean;
  mode: string | null;
  error?: string;
  accounts: Array<{
    name: string;
    roleLabel: string;
    role: string;
    suspended: boolean;
    orgUid: string;
  }>;
  selectedAccount: {
    name: string;
    roleLabel: string;
    role: string;
    orgUid: string;
  } | null;
  drafting?: {
    anthropic: boolean;
    openai: boolean;
  };
};

export type View =
  | "jobs"
  | "saved"
  | "proposals"
  | "invitations"
  | "offers"
  | "contracts"
  | "messages"
  | "profile";

type SessionOptions = {
  authError?: string;
  initialStatus: SessionStatus;
  initialDashboard: unknown;
  // Wired by the coordinating component so an account reset also clears the
  // sibling hooks (jobs, work lists, draft/approval state).
  onAccountReset: () => void;
  // A write that ends "unknown" revokes the message and save approvals.
  onUncertainWrite: () => void;
  // Re-run the desk load after connect/choose; provided by useJobSearch.
  loadDesk: () => Promise<void>;
};

export function useWorkbenchSession(options: SessionOptions) {
  const [status, setStatus] = useState<SessionStatus | null>(
    options.initialStatus,
  );
  const [view, setView] = useState<View>("jobs");
  const [error, setError] = useState(options.authError ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dashboard, setDashboard] = useState(options.initialDashboard);
  const [choosingAccount, setChoosingAccount] = useState(false);
  const [writeFinalizeUrl, setWriteFinalizeUrl] = useState<string>();
  const accountGeneration = useRef(0);
  const writing = useRef(false);
  const { rateLimit, waitForRetry, clearRateLimitRetry } =
    useRateLimit();

  function resetAccountState() {
    accountGeneration.current += 1;
    clearRateLimitRetry();
    setView("jobs");
    setBusy(false);
    setError("");
    setNotice("");
    setDashboard(null);
    setWriteFinalizeUrl(undefined);
    options.onAccountReset();
  }

  async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const generation = accountGeneration.current;
    try {
      const read = !init?.method || init.method === "GET";
      for (let attempt = 0; ; attempt++) {
        try {
          return await requestJson<T>(path, init);
        } catch (error) {
          if (generation !== accountGeneration.current ||
              !(error instanceof ApiError) || error.status !== 429) throw error;
          const retry = await waitForRetry(error, read && attempt === 0);
          if (!retry || generation !== accountGeneration.current) throw error;
        }
      }
    } catch (err) {
      // A late 401 from another account must not sign the current account out.
      if (
        generation === accountGeneration.current &&
        err instanceof ApiError &&
        err.status === 401
      ) {
        resetAccountState();
        setStatus(null);
        setChoosingAccount(false);
        setError(err.message);
      }
      throw err;
    }
  }

  async function refreshSession() {
    const generation = accountGeneration.current;
    const next = await api<SessionStatus>("/api/session");
    if (generation !== accountGeneration.current) return;
    setStatus(next);
    if (next.error) setError(next.error);
    return next;
  }

  // Shared wrapper for writes: one in-flight action at a time, a clean
  // error/notice pair, and a success notice when the call resolves.
  async function runAction<T>(
    work: () => Promise<T>,
    successNotice?: string,
    onError?: (error: unknown) => void,
  ): Promise<T | undefined> {
    // The ref closes the same-tick double-click gap before React disables buttons.
    if (writing.current) return undefined;
    writing.current = true;
    setWriteFinalizeUrl(undefined);
    const generation = accountGeneration.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await work();
      if (generation !== accountGeneration.current) return undefined;
      if (successNotice) setNotice(successNotice);
      if (!onError) setWriteFinalizeUrl(extractPreview(result).finalizeUrl);
      return result;
    } catch (err) {
      if (generation === accountGeneration.current) {
        // A rate-limited write is never replayed automatically; the countdown
        // gates a fresh human confirmation.
        if (
          !onError &&
          err instanceof ApiError &&
          err.previewState === "unknown"
        ) {
          options.onUncertainWrite();
        }
        setError(err instanceof Error ? err.message : "Action failed");
        onError?.(err);
      }
      return undefined;
    } finally {
      writing.current = false;
      if (generation === accountGeneration.current) setBusy(false);
    }
  }

  async function connect() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{
        connected: boolean;
        authorizationUrl?: string;
      }>("/api/oauth/start", { method: "POST" });
      if (result.connected) {
        const next = await refreshSession();
        if (next?.selectedAccount) await options.loadDesk();
        return;
      }
      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    resetAccountState();
    setBusy(true);
    try {
      await api("/api/session", { method: "DELETE" });
      setStatus(null);
      setChoosingAccount(false);
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect");
    } finally {
      setBusy(false);
    }
  }

  async function chooseAccount(orgUid: string) {
    resetAccountState();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/account", {
        method: "POST",
        body: JSON.stringify({ orgUid }),
      });
      const next = await refreshSession();
      setChoosingAccount(false);
      if (next?.selectedAccount) await options.loadDesk();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not select account");
    } finally {
      setBusy(false);
    }
  }

  // Manual dashboard refresh: clears the server-side cache, then reloads with
  // the same generation guards as every other loader.
  async function refreshDashboard() {
    const generation = accountGeneration.current;
    setBusy(true);
    setError("");
    try {
      const dash = await api<{ dashboard: unknown }>("/api/dashboard?refresh=1");
      if (generation !== accountGeneration.current) return;
      setDashboard(dash.dashboard);
    } catch (err) {
      if (generation === accountGeneration.current) {
        setError(
          err instanceof Error ? err.message : "Could not load the desk",
        );
      }
    } finally {
      if (generation === accountGeneration.current) setBusy(false);
    }
  }

  const connects = useMemo(() => {
    const dash = isRecord(dashboard) ? dashboard : undefined;
    const data = isRecord(dash?.data) ? dash.data : dash;
    const summary = isRecord(data?.dashboard) ? data.dashboard : data;
    const nested = isRecord(summary?.connects) ? summary.connects : summary;
    return (
      pickNumber(nested, ["connects", "connects_balance", "balance"]) ??
      pickString(nested, ["balance", "connects_balance", "connects"])
    );
  }, [dashboard]);

  return {
    status,
    setStatus,
    view,
    setView,
    error,
    setError,
    notice,
    setNotice,
    busy,
    setBusy,
    dashboard,
    setDashboard,
    connects,
    choosingAccount,
    setChoosingAccount,
    writeFinalizeUrl,
    setWriteFinalizeUrl,
    writing,
    accountGeneration,
    api,
    refreshSession,
    runAction,
    resetAccountState,
    connect,
    disconnect,
    chooseAccount,
    refreshDashboard,
    rateLimit,
    clearRateLimitRetry,
  };
}

export type WorkbenchSession = ReturnType<typeof useWorkbenchSession>;
