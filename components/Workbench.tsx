"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { firstArray, isRecord, pickNumber, pickString } from "@/lib/json";
import { extractPreview, upworkFinalizeUrl } from "@/lib/mcp/parse";
import { UNCERTAIN_SUBMISSION_MESSAGE } from "@/lib/security/confirm-gate";
import { jobCursor, jobId, jobRows, jobTitle } from "@/lib/ui-jobs";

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

type View =
  | "jobs"
  | "saved"
  | "proposals"
  | "invitations"
  | "offers"
  | "contracts"
  | "messages"
  | "profile";

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly verificationUrl?: string,
    readonly previewState?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await response.text();
  let data: (T & { error?: string }) | undefined;
  if (text) {
    try {
      data = JSON.parse(text) as T & { error?: string };
    } catch {
      data = undefined;
    }
  }
  if (!response.ok) {
    const payload = data as
      | (T & {
          error?: string;
          verificationUrl?: string;
          previewState?: string;
          retryAfterSeconds?: number;
        })
      | undefined;
    throw new ApiError(
      payload?.error || `Request failed (${response.status})`,
      response.status,
      payload?.verificationUrl,
      payload?.previewState,
      payload?.retryAfterSeconds,
    );
  }
  if (!isRecord(data)) {
    throw new Error("The server returned an empty response.");
  }
  return data;
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

// A confirm response can arrive wrapped as { result }, a work action as
// { data, preview }, or as the raw Upwork payload. Normalize all three so the
// preview id, type, and finalize_url read the same everywhere.
function previewInfo(data: unknown) {
  return extractPreview(data);
}

function itemRows(payload: unknown): Record<string, unknown>[] {
  if (isRecord(payload) && "items" in payload) {
    return firstArray(payload.items, [
      "invitations",
      "offers",
      "contracts",
      "milestones",
      "proposals",
      "rooms",
      "messages",
      "results",
      "items",
      "data",
    ]).filter(isRecord);
  }
  return firstArray(payload, [
    "invitations",
    "offers",
    "contracts",
    "milestones",
    "proposals",
    "rooms",
    "messages",
    "results",
    "items",
    "data",
  ]).filter(isRecord);
}

function itemId(item: Record<string, unknown>): string {
  return (
    pickString(item, [
      "id",
      "invitation_id",
      "offer_id",
      "contract_id",
      "milestone_id",
      "proposal_id",
      "room_id",
      "uid",
    ]) ?? ""
  );
}

function itemTitle(item: Record<string, unknown>): string {
  return (
    pickString(item, [
      "title",
      "job_title",
      "name",
      "subject",
      "status_label",
      "status",
    ]) ?? "Untitled"
  );
}

export function Workbench({
  authError,
  justConnected,
  initialStatus,
  initialDashboard,
  initialJobs,
  initialNextCursor,
}: {
  authError?: string;
  justConnected?: boolean;
  initialStatus: SessionStatus;
  initialDashboard: unknown;
  initialJobs: Record<string, unknown>[];
  initialNextCursor: string;
}) {
  const [status, setStatus] = useState<SessionStatus | null>(initialStatus);
  const [view, setView] = useState<View>("jobs");
  const [error, setError] = useState(authError ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [jobs, setJobs] = useState<Record<string, unknown>[]>(initialJobs);
  const [savedJobs, setSavedJobs] = useState<Record<string, unknown>[]>([]);
  const [jobsLoaded, setJobsLoaded] = useState(initialJobs.length > 0);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [selectedJob, setSelectedJob] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [jobDetail, setJobDetail] = useState<unknown>(null);
  const [dashboard, setDashboard] = useState<unknown>(initialDashboard);
  const [profile, setProfile] = useState<unknown>(null);
  const [workItems, setWorkItems] = useState<unknown>(null);
  const [coverLetter, setCoverLetter] = useState("");
  const [bid, setBid] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [saveReviewed, setSaveReviewed] = useState(false);
  const [preview, setPreview] = useState<{
    previewId?: string;
    type?: string;
    data: unknown;
    state: "pending" | "confirmed" | "unknown";
    milestoneId?: string;
  } | null>(null);

  const [confirmReady, setConfirmReady] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [roomId, setRoomId] = useState("");
  const [roomMessages, setRoomMessages] = useState<unknown>(null);
  const [messageReviewed, setMessageReviewed] = useState(false);
  const [milestoneReviewed, setMilestoneReviewed] = useState<
    Record<string, boolean>
  >({});
  const [replacementVerified, setReplacementVerified] = useState(false);
  const [verificationUrl, setVerificationUrl] = useState("");
  const [writeFinalizeUrl, setWriteFinalizeUrl] = useState<string>();
  const [rateLimit, setRateLimit] = useState<{
    remaining: number;
    auto: boolean;
  } | null>(null);
  const [selectedItem, setSelectedItem] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [milestoneNotes, setMilestoneNotes] = useState<Record<string, string>>(
    {},
  );
  const [milestones, setMilestones] = useState<unknown>(null);
  const [choosingAccount, setChoosingAccount] = useState(false);
  const accountGeneration = useRef(0);
  const roomRequest = useRef(0);
  const milestoneRequest = useRef(0);
  const searchRequest = useRef(0);
  const jobRequest = useRef(0);
  const viewRequest = useRef(0);
  const writing = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittedSearch = useRef<{
    mode: "smart_search" | "search" | "most_recent";
    query: string;
  }>({ mode: "smart_search", query: "" });

  function clearRateLimitRetry() {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    setRateLimit(null);
  }

  // Show a countdown after a 429 and, for reads only, retry the same request
  // exactly once when the wait is short. Writes always wait for a human.
  function scheduleRateLimitRecovery(
    error: unknown,
    retry?: () => void,
  ): boolean {
    if (!(error instanceof ApiError) || error.status !== 429) return false;
    const seconds =
      error.retryAfterSeconds && error.retryAfterSeconds > 0
        ? error.retryAfterSeconds
        : 30;
    const auto = Boolean(retry) && seconds <= 60;
    clearRateLimitRetry();
    setRateLimit({ remaining: seconds, auto });
    setError("");
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      setRateLimit(null);
      retry?.();
    }, seconds * 1000);
    return true;
  }

  // Drive the countdown text while a rate limit is showing.
  const rateLimited = rateLimit !== null;
  useEffect(() => {
    if (!rateLimited) return;
    const id = setInterval(() => {
      setRateLimit((current) =>
        current && current.remaining > 1
          ? { ...current, remaining: current.remaining - 1 }
          : current,
      );
    }, 1000);
    return () => clearInterval(id);
  }, [rateLimited]);

  function resetAccountState() {
    accountGeneration.current += 1;
    clearRateLimitRetry();
    milestoneRequest.current += 1;
    roomRequest.current += 1;
    searchRequest.current += 1;
    jobRequest.current += 1;
    viewRequest.current += 1;
    setView("jobs");
    setBusy(false);
    setError("");
    setNotice("");
    setQuery("");
    setJobs([]);
    setSavedJobs([]);
    setJobsLoaded(false);
    submittedSearch.current = { mode: "smart_search", query: "" };
    setNextCursor("");
    setSelectedJob(null);
    setJobDetail(null);
    setDashboard(null);
    setProfile(null);
    setWorkItems(null);
    setCoverLetter("");
    setBid("");
    setReviewed(false);
    setSaveReviewed(false);
    setPreview(null);
    setConfirmReady(false);
    setMessageText("");
    setMessageReviewed(false);
    setRoomId("");
    setRoomMessages(null);
    setSelectedItem(null);
    setMilestoneNotes({});
    setMilestoneReviewed({});
    setMilestones(null);
    setReplacementVerified(false);
    setVerificationUrl("");
    setWriteFinalizeUrl(undefined);
  }

  const workRows = useMemo(() => itemRows(workItems), [workItems]);

  const connects = useMemo(() => {
    const dash = isRecord(dashboard) ? dashboard : undefined;
    const nested = isRecord(dash?.dashboard) ? dash?.dashboard : dash;
    return (
      pickNumber(nested, ["connects", "connects_balance", "balance"]) ??
      pickString(nested, ["connects_balance", "connects"])
    );
  }, [dashboard]);

  async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const generation = accountGeneration.current;
    try {
      return await requestJson<T>(path, init);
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
        if (scheduleRateLimitRecovery(err)) return undefined;
        if (
          !onError &&
          err instanceof ApiError &&
          err.previewState === "unknown"
        ) {
          setMessageReviewed(false);
          setSaveReviewed(false);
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

  async function loadDesk() {
    const generation = accountGeneration.current;
    setBusy(true);
    setError("");
    submittedSearch.current = { mode: "smart_search", query: "" };
    try {
      const [dash, jobPayload] = await Promise.all([
        api<{ dashboard: unknown }>("/api/dashboard"),
        api<{ jobs: unknown }>("/api/jobs?mode=smart_search"),
      ]);
      if (generation !== accountGeneration.current) return;
      setDashboard(dash.dashboard);
      setJobs(jobRows(jobPayload.jobs));
      setNextCursor(jobCursor(jobPayload.jobs));
      setJobsLoaded(true);
      setView("jobs");
    } catch (err) {
      if (generation === accountGeneration.current) {
        if (scheduleRateLimitRecovery(err, () => void loadDesk())) return;
        setError(
          err instanceof Error ? err.message : "Could not load the desk",
        );
      }
    } finally {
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
        if (next?.selectedAccount) await loadDesk();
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
      if (next?.selectedAccount) await loadDesk();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not select account");
    } finally {
      setBusy(false);
    }
  }

  async function runSearch(
    mode: "smart_search" | "search" | "most_recent",
    options?: { more?: boolean },
  ) {
    const generation = accountGeneration.current;
    const request = ++searchRequest.current;
    // A new search supersedes any pending automatic retry.
    clearRateLimitRetry();
    const submitted = options?.more ? submittedSearch.current : { mode, query };
    if (!options?.more) submittedSearch.current = submitted;
    setBusy(true);
    setError("");
    setNotice("");
    if (!options?.more) {
      setNextCursor("");
      setSelectedJob(null);
      setJobDetail(null);
      clearDraft();
    }
    try {
      const params = new URLSearchParams({ mode: submitted.mode });
      if (submitted.query) params.set("q", submitted.query);
      if (options?.more && nextCursor) params.set("cursor", nextCursor);
      const payload = await api<{ jobs: unknown }>(`/api/jobs?${params}`);
      if (
        generation !== accountGeneration.current ||
        request !== searchRequest.current
      ) {
        return;
      }
      const rows = jobRows(payload.jobs);
      if (options?.more) {
        setJobs((previous) => {
          const seen = new Set(
            previous.map((job) => jobId(job)).filter(Boolean),
          );
          return [
            ...previous,
            ...rows.filter((job) => {
              const id = jobId(job);
              if (!id) return true;
              if (seen.has(id)) return false;
              seen.add(id);
              return true;
            }),
          ];
        });
      } else {
        setJobs(rows);
      }
      setNextCursor(jobCursor(payload.jobs));
      setJobsLoaded(true);
      setView("jobs");
    } catch (err) {
      if (
        generation === accountGeneration.current &&
        request === searchRequest.current
      ) {
        if (
          scheduleRateLimitRecovery(err, () =>
            void runSearch(submitted.mode, options),
          )
        ) {
          return;
        }
        setError(err instanceof Error ? err.message : "Search failed");
      }
    } finally {
      if (
        generation === accountGeneration.current &&
        request === searchRequest.current
      ) {
        setBusy(false);
      }
    }
  }

  function invalidateDraft() {
    setReviewed(false);
    setPreview((current) => (current?.state === "unknown" ? current : null));
    setConfirmReady(false);
    setWriteFinalizeUrl(undefined);
    setNotice("");
  }

  function clearDraft() {
    setCoverLetter("");
    setBid("");
    setReviewed(false);
    setSaveReviewed(false);
    setConfirmReady(false);
    setPreview(null);
    setReplacementVerified(false);
    setVerificationUrl("");
    setWriteFinalizeUrl(undefined);
  }

  async function openJob(job: Record<string, unknown>) {
    const id = jobId(job);
    const generation = accountGeneration.current;
    const request = ++jobRequest.current;
    setSelectedJob(job);
    setJobDetail(null);
    clearDraft();
    setError("");
    setNotice("");
    if (!id) {
      setJobDetail(job);
      return;
    }
    setBusy(true);
    try {
      const payload = await api<{ job: unknown }>(
        `/api/jobs?id=${encodeURIComponent(id)}`,
      );
      if (
        generation !== accountGeneration.current ||
        request !== jobRequest.current
      ) {
        return;
      }
      setJobDetail(payload.job);
      const opened = isRecord(payload.job) ? payload.job : job;
      setSelectedJob(jobId(opened) ? opened : { ...opened, id });
    } catch (err) {
      if (
        generation === accountGeneration.current &&
        request === jobRequest.current
      ) {
        if (
          scheduleRateLimitRecovery(err, () =>
            openJob(job).then(() => undefined),
          )
        ) {
          return;
        }
        setError(err instanceof Error ? err.message : "Could not open job");
        setJobDetail(job);
      }
    } finally {
      if (
        generation === accountGeneration.current &&
        request === jobRequest.current
      ) {
        setBusy(false);
      }
    }
  }

  async function loadView(next: View) {
    const generation = accountGeneration.current;
    const request = ++viewRequest.current;
    // A new view supersedes any pending automatic retry.
    clearRateLimitRetry();
    roomRequest.current += 1;
    setView(next);
    setError("");
    setNotice("");
    setSelectedItem(null);
    setSelectedJob(null);
    setJobDetail(null);
    clearDraft();
    setWorkItems(null);
    setMessageReviewed(false);
    setMilestoneReviewed({});
    milestoneRequest.current += 1;
    setMilestones(null);
    setMilestoneNotes({});
    setRoomMessages(null);
    setBusy(true);
    try {
      let payload: unknown;
      if (next === "saved") {
        payload = await api<{ jobs: unknown }>("/api/jobs?saved=1");
      } else if (next === "jobs") {
        if (!jobsLoaded) {
          await runSearch("smart_search");
          return;
        }
      } else if (next === "profile") {
        payload = await api("/api/profile");
      } else if (next === "proposals") {
        payload = await api("/api/proposals");
      } else if (
        next === "invitations" ||
        next === "offers" ||
        next === "contracts" ||
        next === "messages"
      ) {
        payload = await api(`/api/work?view=${next}`);
      }
      if (
        generation !== accountGeneration.current ||
        request !== viewRequest.current
      ) {
        return;
      }
      if (next === "saved") {
        setSavedJobs(jobRows((payload as { jobs: unknown }).jobs));
      } else if (next === "profile") {
        setProfile(payload);
      } else if (
        next === "proposals" ||
        next === "invitations" ||
        next === "offers" ||
        next === "contracts" ||
        next === "messages"
      ) {
        setWorkItems(payload);
      }
    } catch (err) {
      if (
        generation === accountGeneration.current &&
        request === viewRequest.current
      ) {
        if (scheduleRateLimitRecovery(err, () => void loadView(next))) return;
        setError(
          err instanceof Error ? err.message : "Could not load that view",
        );
      }
    } finally {
      if (
        generation === accountGeneration.current &&
        request === viewRequest.current
      ) {
        setBusy(false);
      }
    }
  }

  async function refreshWorkList(target: View) {
    const request = viewRequest.current;
    try {
      const payload = await api(
        target === "proposals" ? "/api/proposals" : `/api/work?view=${target}`,
      );
      if (request === viewRequest.current) setWorkItems(payload);
    } catch (err) {
      if (request === viewRequest.current) {
        if (
          scheduleRateLimitRecovery(err, () => void refreshWorkList(target))
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : "Could not refresh the list",
        );
      }
    }
  }

  async function refreshMilestones(contractId: string) {
    const request = ++milestoneRequest.current;
    if (!contractId) return;
    try {
      const payload = await api<{ items: unknown }>(
        `/api/work?view=milestones&contractId=${encodeURIComponent(contractId)}`,
      );
      if (request === milestoneRequest.current) setMilestones(payload.items);
    } catch (err) {
      if (request === milestoneRequest.current) {
        if (
          scheduleRateLimitRecovery(err, () => void refreshMilestones(contractId))
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : "Could not load milestones",
        );
      }
    }
  }

  async function loadRoomMessages(id: string) {
    const generation = accountGeneration.current;
    const request = ++roomRequest.current;
    setRoomMessages(null);
    setMessageReviewed(false);
    try {
      const payload = await api<{ items: unknown }>(
        `/api/work?view=messages&roomId=${encodeURIComponent(id)}`,
      );
      if (
        generation === accountGeneration.current &&
        request === roomRequest.current
      ) {
        setRoomMessages(payload.items);
      }
    } catch (err) {
      if (
        generation === accountGeneration.current &&
        request === roomRequest.current
      ) {
        if (
          scheduleRateLimitRecovery(err, () => void loadRoomMessages(id))
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : "Could not load messages",
        );
      }
    }
  }

  function selectWorkItem(item: Record<string, unknown>) {
    setSelectedItem(item);
    clearDraft();
    setNotice("");
    setError("");
    setMilestoneNotes({});
    setMilestoneReviewed({});
    setRoomMessages(null);
    setMessageReviewed(false);
    roomRequest.current += 1;
    const id = itemId(item);
    if (view === "messages") {
      setRoomId(id);
      if (id) void loadRoomMessages(id);
    }
    if (view === "contracts") {
      setMilestones(null);
      void refreshMilestones(id);
    }
  }

  async function draftLetter() {
    const generation = accountGeneration.current;
    const id = selectedJob ? jobId(selectedJob) : "";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{ coverLetter: string; provider: string }>(
        "/api/proposals/draft",
        {
          method: "POST",
          body: JSON.stringify({ jobId: id }),
        },
      );
      if (generation !== accountGeneration.current) return;
      invalidateDraft();
      setCoverLetter(result.coverLetter);
      setNotice(
        `Draft ready from ${result.provider === "openai" ? "OpenAI" : "Claude"}. Edit it before preview.`,
      );
    } catch (err) {
      if (generation === accountGeneration.current)
        setError(err instanceof Error ? err.message : "Draft failed");
    } finally {
      if (generation === accountGeneration.current) setBusy(false);
    }
  }

  async function createPreview() {
    const id = selectedJob ? jobId(selectedJob) : "";
    if (!id || !reviewed) {
      setError("Review a complete proposal before creating a preview.");
      return;
    }
    const result = await runAction(
      () =>
        api<{
          data: unknown;
          preview: { previewId?: string; type?: string };
        }>("/api/proposals", {
          method: "POST",
          body: JSON.stringify({
            intent: "preview",
            accountId: status?.selectedAccount?.orgUid,
            jobId: id,
            coverLetter,
            chargedAmount: Number(bid),
            confirmed: reviewed,
            replacementVerified,
          }),
        }),
      "Proposal preview created.",
      handleConfirmationError,
    );
    if (!result) return;
    setConfirmReady(false);
    setReplacementVerified(false);
    setVerificationUrl("");
    setReviewed(false);
    setPreview({
      previewId: result.preview.previewId,
      type: result.preview.type,
      data: result.data,
      state: "pending",
    });
  }

  function handleConfirmationError(error: unknown, milestoneId?: string) {
    setConfirmReady(false);
    if (!(error instanceof ApiError) || error.previewState === "unknown") {
      const url = error instanceof ApiError ? error.verificationUrl : undefined;
      setVerificationUrl(upworkFinalizeUrl(url) ?? "https://www.upwork.com/");
      setError("");
      setReviewed(false);
      setReplacementVerified(false);
      setPreview((current) => ({
        data: current?.data ?? null,
        state: "unknown",
        milestoneId: milestoneId ?? current?.milestoneId,
      }));
    }
  }

  async function submitPreview() {
    if (!preview?.previewId || !preview.type || preview.state !== "pending") {
      setError("Create a preview before submitting.");
      return;
    }
    if (!confirmReady) {
      setError("Confirm that you reviewed the preview before submitting.");
      return;
    }
    const submitted = await runAction(
      () =>
        api("/api/proposals", {
          method: "POST",
          body: JSON.stringify({
            intent: "confirm",
            accountId: status?.selectedAccount?.orgUid,
            previewId: preview.previewId,
            type: preview.type,
            confirmed: confirmReady,
          }),
        }),
      isJobView ? "Proposal submitted." : "Confirmed.",
      handleConfirmationError,
    );
    if (submitted === undefined) return;
    setConfirmReady(false);
    setPreview({
      data: submitted,
      previewId: preview.previewId,
      type: preview.type,
      state: "confirmed",
    });
    const milestoneId = preview.milestoneId;
    if (milestoneId)
      setMilestoneNotes((notes) => ({ ...notes, [milestoneId]: "" }));
    void refreshWorkList(isJobView ? "proposals" : view);
    if (view === "contracts" && selectedItem)
      void refreshMilestones(itemId(selectedItem));
  }

  async function saveSelectedJob() {
    const id = selectedJob ? jobId(selectedJob) : "";
    if (!id) {
      setError("This job has no id to save.");
      return;
    }
    if (!saveReviewed) {
      setError("Confirm that you reviewed this job before saving it.");
      return;
    }
    const result = await runAction(
      () =>
        api("/api/jobs", {
          method: "POST",
          body: JSON.stringify({
            accountId: status?.selectedAccount?.orgUid,
            jobId: id,
            confirmed: saveReviewed,
          }),
        }),
      "Job saved to your Upwork saved jobs.",
    );
    if (result !== undefined) setSaveReviewed(false);
  }

  async function sendMessage() {
    if (!roomId.trim()) {
      setError("A message room is required.");
      return;
    }
    if (!messageText.trim()) {
      setError("Write a message before sending.");
      return;
    }
    if (!messageReviewed) {
      setError("Confirm that you reviewed this message before sending it.");
      return;
    }
    const result = await runAction(
      () =>
        api("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "message",
            accountId: status?.selectedAccount?.orgUid,
            roomId: roomId.trim(),
            text: messageText,
            confirmed: messageReviewed,
          }),
        }),
      "Message sent.",
    );
    if (result === undefined) return;
    setMessageText("");
    setMessageReviewed(false);
    if (roomId.trim()) void loadRoomMessages(roomId.trim());
  }

  async function respondInvitation(
    action: "accept_invitation" | "decline_invitation",
  ) {
    if (!selectedItem) return;
    const id = itemId(selectedItem);
    if (!id) {
      setError("This invitation has no id.");
      return;
    }
    if (!reviewed) {
      setError("Confirm that you reviewed this invitation response.");
      return;
    }
    const result = await runAction(
      () =>
        api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "invitation",
            accountId: status?.selectedAccount?.orgUid,
            replacementVerified,
            invitationId: id,
            action,
            ...(action === "accept_invitation"
              ? {
                  coverLetter,
                  chargedAmount: bid.trim() ? Number(bid) : undefined,
                }
              : {}),
            confirmed: reviewed,
          }),
        }),
      undefined,
      handleConfirmationError,
    );
    if (!result) return;
    setReplacementVerified(false);
    setReviewed(false);
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
    });
    void refreshWorkList("invitations");
  }

  async function respondOffer(action: string) {
    if (!selectedItem) return;
    const id = itemId(selectedItem);
    if (!id) {
      setError("This offer has no id.");
      return;
    }
    if (!reviewed) {
      setError("Confirm that you reviewed this offer action.");
      return;
    }
    const result = await runAction(
      () =>
        api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "offer",
            accountId: status?.selectedAccount?.orgUid,
            replacementVerified,
            offerId: id,
            action,
            confirmed: reviewed,
          }),
        }),
      undefined,
      handleConfirmationError,
    );
    if (!result) return;
    setReplacementVerified(false);
    setReviewed(false);
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
    });
    void refreshWorkList("offers");
  }

  async function submitMilestoneFor(milestone: Record<string, unknown>) {
    const id = itemId(milestone);
    if (!id) {
      setError("This milestone has no id.");
      return;
    }
    if (!milestoneReviewed[id]) {
      setError("Confirm that you reviewed this milestone submission.");
      return;
    }
    const note = milestoneNotes[id] ?? "";
    const result = await runAction(
      () =>
        api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "milestone",
            accountId: status?.selectedAccount?.orgUid,
            replacementVerified:
              preview?.milestoneId === id && replacementVerified,
            milestoneId: id,
            note,
            confirmed: milestoneReviewed[id],
          }),
        }),
      undefined,
      (err) => handleConfirmationError(err, id),
    );
    if (!result) return;
    setReplacementVerified(false);
    setMilestoneReviewed((approvals) => ({ ...approvals, [id]: false }));
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
      milestoneId: id,
    });

    void refreshMilestones(selectedItem ? itemId(selectedItem) : "");
  }

  if (!status?.connected || !status.live) {
    return (
      <main className="connect">
        <section className="connect-card stack">
          <p className="fine">Local loopback desk · Upwork MCP</p>
          <h1>Workbench for finding and winning work.</h1>
          <p>
            Sign in with your Upwork account. This app talks to the official
            server at mcp.upwork.com and never stores your password. Review each
            write and confirm proposal previews before submission.
          </p>
          {justConnected && !error ? (
            <div className="notice">
              Upwork sign-in completed. Restoring the desk…
            </div>
          ) : null}
          {error ? <div className="error">{error}</div> : null}
          <button
            className="solid"
            onClick={() => void connect()}
            disabled={busy}
          >
            {busy ? "Contacting Upwork…" : "Connect Upwork"}
          </button>
          <p className="fine">
            Open this app on the loopback URL from the dev server so the OAuth
            callback stays on 127.0.0.1. After sign-in, local agents can use
            /api/mcp. Cover-letter drafting uses a Claude or OpenAI key and
            still waits for your review.
          </p>
        </section>
      </main>
    );
  }

  if (!status.selectedAccount || choosingAccount) {
    const talent = status.accounts.filter(
      (account) => account.role === "TALENT" || account.role === "FL_AGENCY",
    );
    return (
      <main className="connect">
        <section className="connect-card stack">
          <h1>Choose a freelancer account</h1>
          {talent.length === 0 ? (
            <p>No freelancer or agency account was returned for this login.</p>
          ) : (
            talent.map((account) => {
              const selected =
                status.selectedAccount?.orgUid === account.orgUid;
              return (
                <button
                  key={account.orgUid}
                  className={selected ? "solid" : "ghost"}
                  disabled={busy}
                  onClick={() => void chooseAccount(account.orgUid)}
                >
                  {account.name} · {account.roleLabel}
                  {account.suspended ? " · suspended" : ""}
                  {selected ? " · selected" : ""}
                </button>
              );
            })
          )}
          {error ? <div className="error">{error}</div> : null}
          <div className="row">
            {status.selectedAccount ? (
              <button
                className="ghost"
                disabled={busy}
                onClick={() => {
                  setChoosingAccount(false);
                  setError("");
                }}
              >
                Back to desk
              </button>
            ) : null}
            <button
              className="ghost"
              disabled={busy}
              onClick={() => void disconnect()}
            >
              Disconnect Upwork
            </button>
          </div>
        </section>
      </main>
    );
  }

  const detail = isRecord(jobDetail) ? jobDetail : selectedJob;
  const client = detail && isRecord(detail.client) ? detail.client : undefined;
  const visibleJobs =
    view === "saved" ? savedJobs : view === "jobs" ? jobs : [];
  const talentAccounts = status.accounts.filter(
    (account) => account.role === "TALENT" || account.role === "FL_AGENCY",
  );
  const isJobView = view === "jobs" || view === "saved";
  const needsVerification =
    preview?.state === "unknown" && !replacementVerified;
  const uncertainNotice =
    preview?.state === "unknown" ? (
      <div className="notice" role="alert">
        <p>{UNCERTAIN_SUBMISSION_MESSAGE}</p>
        {verificationUrl ? (
          <a href={verificationUrl} target="_blank" rel="noreferrer">
            Verify this action on Upwork
          </a>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={replacementVerified}
            disabled={busy}
            onChange={(event) => setReplacementVerified(event.target.checked)}
          />
          I checked Upwork and need to create a replacement preview.
        </label>
      </div>
    ) : null;

  const finalize =
    preview &&
    preview.state !== "unknown" &&
    previewInfo(preview.data).finalizeUrl;
  const previewPanel = preview && (
    <div className="stack">
      <h3>
        {preview.state === "unknown"
          ? "Submission needs verification"
          : preview.state === "confirmed"
            ? isJobView
              ? "Submitted"
              : "Confirmed"
            : "Preview"}
      </h3>
      {preview.data != null && (
        <pre className="preview">{pretty(preview.data)}</pre>
      )}
      {finalize && (
        <a href={finalize} target="_blank" rel="noreferrer">
          Finish this action on upwork.com
        </a>
      )}
      {uncertainNotice}
      {preview.state === "pending" && preview.previewId && preview.type && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={confirmReady}
              disabled={busy}
              onChange={(event) => setConfirmReady(event.target.checked)}
            />
            {isJobView
              ? "I reviewed the preview, Connects cost, and bid. Submit this proposal."
              : "I reviewed the preview and want to confirm it."}
          </label>
          <button
            className="danger"
            disabled={busy || !confirmReady}
            onClick={() => void submitPreview()}
          >
            {isJobView ? "Confirm submit" : "Confirm preview"}
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <strong>Upwork Workbench</strong>
          <span>
            {status.selectedAccount.name} · {status.selectedAccount.roleLabel}
          </span>
        </div>
        <div className="top-actions">
          <span className="chip">Connects {connects ?? "—"}</span>
          <span className="chip">{status.mode ?? "mcp"} mode</span>
          <span className="chip">MCP /api/mcp</span>
          {talentAccounts.length > 1 ? (
            <button
              className="ghost"
              disabled={busy}
              onClick={() => {
                setChoosingAccount(true);
                setError("");
              }}
            >
              Switch account
            </button>
          ) : null}
          <button
            className="ghost"
            disabled={busy}
            onClick={() => void disconnect()}
          >
            Disconnect
          </button>
        </div>
      </header>

      <div className="desk">
        <nav className="rail">
          {(
            [
              ["jobs", "Matched jobs"],
              ["saved", "Saved jobs"],
              ["proposals", "Proposals"],
              ["invitations", "Invitations"],
              ["offers", "Offers"],
              ["contracts", "Contracts"],
              ["messages", "Messages"],
              ["profile", "Profile"],
            ] as Array<[View, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              disabled={busy}
              onClick={() => void loadView(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <section className="queue">
          <div className="queue-head">
            <form
              className="search"
              onSubmit={(event) => {
                event.preventDefault();
                if (!busy) void runSearch("search");
              }}
            >
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search jobs"
              />
              <button className="solid" type="submit" disabled={busy}>
                Search
              </button>
            </form>
            <div className="row">
              <button
                className="ghost"
                disabled={busy}
                onClick={() => void runSearch("smart_search")}
              >
                Best match
              </button>
              <button
                className="ghost"
                disabled={busy}
                onClick={() => void runSearch("most_recent")}
              >
                Most recent
              </button>
            </div>
            {busy ? <p className="help">Working…</p> : null}
            {rateLimit ? (
              <div className="notice" role="status">
                Upwork rate limit reached.{" "}
                {rateLimit.auto
                  ? `Retrying in ${rateLimit.remaining}s…`
                  : `Wait about ${rateLimit.remaining}s, then try again.`}
              </div>
            ) : null}
            {notice ? <div className="notice">{notice}</div> : null}
            {error ? <div className="error">{error}</div> : null}
            {writeFinalizeUrl ? (
              <a href={writeFinalizeUrl} target="_blank" rel="noreferrer">
                Finish this action on upwork.com
              </a>
            ) : null}
          </div>
          {(view === "jobs" || view === "saved") &&
          visibleJobs.length === 0 &&
          !busy ? (
            <p className="help" style={{ padding: "0 1rem" }}>
              {view === "saved"
                ? "No saved jobs yet."
                : "No matched jobs yet. Try a search."}
            </p>
          ) : null}
          {visibleJobs.map((job) => (
            <button
              key={jobId(job) || jobTitle(job)}
              className={`job-item ${selectedJob && jobId(selectedJob) === jobId(job) ? "active" : ""}`}
              disabled={busy}
              onClick={() => void openJob(job)}
            >
              <strong>{jobTitle(job)}</strong>
              <span>
                {pickString(job, ["budget", "amount", "hourly_budget"]) ??
                  pickString(job, ["job_type", "type"]) ??
                  "Open for details"}
              </span>
            </button>
          ))}
          {view === "jobs" && nextCursor ? (
            <div className="row" style={{ padding: "0.75rem 1rem" }}>
              <button
                className="ghost"
                disabled={busy}
                onClick={() =>
                  void runSearch(submittedSearch.current.mode, { more: true })
                }
              >
                Load more jobs
              </button>
            </div>
          ) : null}
          {view !== "jobs" && view !== "saved" && view !== "profile"
            ? workRows.map((item) => (
                <button
                  key={itemId(item) || itemTitle(item)}
                  className={`job-item ${selectedItem && itemId(selectedItem) === itemId(item) ? "active" : ""}`}
                  disabled={busy}
                  onClick={() => selectWorkItem(item)}
                >
                  <strong>{itemTitle(item)}</strong>
                  <span>
                    {pickString(item, [
                      "status_label",
                      "status",
                      "client_name",
                    ]) ?? "Open for details"}
                  </span>
                </button>
              ))
            : null}
        </section>

        <section className="panel stack">
          {view === "profile" ? (
            <>
              <h2>Profile and earnings</h2>
              <pre className="preview">{pretty(profile)}</pre>
            </>
          ) : view === "messages" ? (
            <>
              <h2>Messages</h2>
              <p className="help">
                A freelancer can reply only in a room the client already opened.
              </p>
              <label className="field">
                Room id
                <input
                  value={roomId}
                  disabled={busy}
                  onChange={(event) => {
                    roomRequest.current += 1;
                    setRoomId(event.target.value);
                    setSelectedItem(null);
                    setWriteFinalizeUrl(undefined);
                    setRoomMessages(null);
                    setMessageReviewed(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && roomId.trim() && !busy) {
                      event.preventDefault();
                      void loadRoomMessages(roomId.trim());
                    }
                  }}
                />
              </label>
              <label className="field">
                Message
                <textarea
                  value={messageText}
                  disabled={busy}
                  onChange={(event) => {
                    setMessageText(event.target.value);
                    setMessageReviewed(false);
                  }}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={messageReviewed}
                  disabled={busy || !roomId.trim() || !messageText.trim()}
                  onChange={(event) => setMessageReviewed(event.target.checked)}
                />
                I reviewed this message and want to send it.
              </label>
              <div className="row">
                <button
                  className="solid"
                  disabled={
                    busy ||
                    !messageReviewed ||
                    !roomId.trim() ||
                    !messageText.trim()
                  }
                  onClick={() => void sendMessage()}
                >
                  Send message
                </button>
                <button
                  className="ghost"
                  disabled={busy || !roomId.trim()}
                  onClick={() => {
                    if (roomId.trim()) void loadRoomMessages(roomId.trim());
                    else setError("Enter a room id to load messages.");
                  }}
                >
                  Load room messages
                </button>
              </div>
              {roomMessages ? (
                <>
                  <h3>Room messages</h3>
                  <pre className="preview">{pretty(roomMessages)}</pre>
                </>
              ) : null}
              <pre className="preview">{pretty(workItems)}</pre>
            </>
          ) : view === "invitations" ||
            view === "offers" ||
            view === "contracts" ||
            view === "proposals" ? (
            <>
              <h2>{selectedItem ? itemTitle(selectedItem) : view}</h2>
              <p className="help">
                Binding offer acceptance finishes on upwork.com if a finalize
                link is returned. Every write still needs your confirmation.
              </p>
              {selectedItem ? (
                <>
                  <pre className="preview">{pretty(selectedItem)}</pre>
                  {view === "invitations" ? (
                    <>
                      <label className="field">
                        Cover letter for invitation
                        <textarea
                          value={coverLetter}
                          disabled={busy}
                          onChange={(event) => {
                            setCoverLetter(event.target.value);
                            invalidateDraft();
                          }}
                        />
                      </label>
                      <label className="field">
                        Bid amount
                        <input
                          value={bid}
                          disabled={busy}
                          onChange={(event) => {
                            setBid(event.target.value);
                            invalidateDraft();
                          }}
                        />
                      </label>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={reviewed}
                          disabled={busy}
                          onChange={(event) =>
                            setReviewed(event.target.checked)
                          }
                        />
                        I reviewed this invitation response.
                      </label>
                      <div className="row">
                        <button
                          className="solid"
                          disabled={busy || !reviewed || needsVerification}
                          onClick={() =>
                            void respondInvitation("accept_invitation")
                          }
                        >
                          Preview accept
                        </button>
                        <button
                          className="ghost"
                          disabled={busy || !reviewed || needsVerification}
                          onClick={() =>
                            void respondInvitation("decline_invitation")
                          }
                        >
                          Preview decline
                        </button>
                      </div>
                    </>
                  ) : null}
                  {view === "offers" ? (
                    <>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={reviewed}
                          disabled={busy}
                          onChange={(event) =>
                            setReviewed(event.target.checked)
                          }
                        />
                        I reviewed this offer action.
                      </label>
                      <div className="row">
                        {["accept", "decline", "request_changes"].map(
                          (action) => (
                            <button
                              key={action}
                              className={
                                action === "accept" ? "solid" : "ghost"
                              }
                              disabled={busy || !reviewed || needsVerification}
                              onClick={() => void respondOffer(action)}
                            >
                              {action.replace("_", " ")}
                            </button>
                          ),
                        )}
                      </div>
                    </>
                  ) : null}
                  {view === "contracts" ? (
                    <>
                      <h3>Milestones</h3>
                      <pre className="preview">{pretty(milestones)}</pre>
                      {itemRows(milestones).map((milestone) => (
                        <div
                          key={itemId(milestone) || itemTitle(milestone)}
                          className="stack"
                        >
                          <strong>{itemTitle(milestone)}</strong>
                          <label className="field">
                            Submission note
                            <textarea
                              value={
                                itemId(milestone)
                                  ? (milestoneNotes[itemId(milestone)] ?? "")
                                  : ""
                              }
                              onChange={(event) => {
                                const id = itemId(milestone);
                                if (!id) return;
                                const value = event.target.value;
                                if (preview?.milestoneId === id)
                                  invalidateDraft();
                                setMilestoneNotes((notes) => ({
                                  ...notes,
                                  [id]: value,
                                }));
                                setMilestoneReviewed((approvals) => ({
                                  ...approvals,
                                  [id]: false,
                                }));
                              }}
                              disabled={busy}
                            />
                          </label>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={Boolean(
                                itemId(milestone) &&
                                milestoneReviewed[itemId(milestone)],
                              )}
                              disabled={busy}
                              onChange={(event) => {
                                const id = itemId(milestone);
                                if (!id) return;
                                setMilestoneReviewed((approvals) => ({
                                  ...approvals,
                                  [id]: event.target.checked,
                                }));
                              }}
                            />
                            I reviewed this milestone submission.
                          </label>
                          <button
                            className="solid"
                            disabled={
                              busy ||
                              !milestoneReviewed[itemId(milestone)] ||
                              needsVerification
                            }
                            onClick={() => void submitMilestoneFor(milestone)}
                          >
                            Preview milestone submit
                          </button>
                        </div>
                      ))}
                    </>
                  ) : null}
                  {previewPanel}
                </>
              ) : (
                <pre className="preview">{pretty(workItems)}</pre>
              )}
            </>
          ) : (
            <>
              <h2>{detail ? jobTitle(detail) : "Select a job"}</h2>
              {detail ? (
                <>
                  <p className="help">
                    {pickString(detail, ["description", "snippet"]) ??
                      "Job details load from Upwork MCP."}
                  </p>
                  <div className="row">
                    <span className="chip" style={{ color: "var(--ink)" }}>
                      Connects cost{" "}
                      {pickNumber(detail, ["connects_cost", "connects"]) ?? "—"}
                    </span>
                    <span className="chip" style={{ color: "var(--ink)" }}>
                      Client rating{" "}
                      {pickNumber(client, ["rating"]) ??
                        pickString(detail, ["client_rating_basis"]) ??
                        "—"}
                    </span>
                  </div>
                  <label className="field">
                    Cover letter
                    <textarea
                      value={coverLetter}
                      disabled={busy}
                      onChange={(event) => {
                        setCoverLetter(event.target.value);
                        invalidateDraft();
                      }}
                      placeholder="Write from the job and your real profile. Do not invent results."
                    />
                  </label>
                  <label className="field">
                    Bid amount
                    <input
                      value={bid}
                      disabled={busy}
                      onChange={(event) => {
                        setBid(event.target.value);
                        invalidateDraft();
                      }}
                      inputMode="decimal"
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy}
                      onChange={(event) => setReviewed(event.target.checked)}
                    />
                    I reviewed this draft and want Upwork to create a preview.
                  </label>
                  <div className="row">
                    <button
                      className="ghost"
                      disabled={
                        busy ||
                        !(status.drafting?.anthropic || status.drafting?.openai)
                      }
                      onClick={() => void draftLetter()}
                    >
                      {status.drafting?.anthropic || status.drafting?.openai
                        ? "Draft cover letter"
                        : "Add a model key to draft"}
                    </button>
                    <button
                      className="solid"
                      disabled={
                        busy ||
                        !reviewed ||
                        !bid.trim() ||
                        !coverLetter.trim() ||
                        needsVerification
                      }
                      onClick={() => void createPreview()}
                    >
                      Create proposal preview
                    </button>
                  </div>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={saveReviewed}
                      disabled={busy}
                      onChange={(event) =>
                        setSaveReviewed(event.target.checked)
                      }
                    />
                    I reviewed this job and want to save it to Upwork.
                  </label>
                  <div className="row">
                    <button
                      className="ghost"
                      disabled={busy || !saveReviewed || !jobId(detail)}
                      onClick={() => void saveSelectedJob()}
                    >
                      Save job
                    </button>
                  </div>
                  {previewPanel}
                  <details>
                    <summary>Raw job payload</summary>
                    <pre className="preview">{pretty(detail)}</pre>
                  </details>
                </>
              ) : (
                <p className="help">
                  Matched jobs appear in the queue. Open one to inspect
                  Connects, client history, and draft a proposal.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
