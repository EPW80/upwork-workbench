"use client";

import { useMemo, useState } from "react";
import { firstArray, isRecord, pickNumber, pickString } from "@/lib/json";
import { jobRows } from "@/lib/ui-jobs";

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

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

function jobTitle(job: Record<string, unknown>): string {
  return pickString(job, ["title", "job_title", "name"]) ?? "Untitled job";
}

function jobId(job: Record<string, unknown>): string {
  return (
    pickString(job, ["id", "job_id", "ciphertext", "uid"]) ??
    pickString(isRecord(job.job) ? job.job : undefined, ["id", "ciphertext"]) ??
    ""
  );
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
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
}: {
  authError?: string;
  justConnected?: boolean;
  initialStatus: SessionStatus;
  initialDashboard: unknown;
  initialJobs: Record<string, unknown>[];
}) {
  const [status, setStatus] = useState<SessionStatus | null>(initialStatus);
  const [view, setView] = useState<View>("jobs");
  const [error, setError] = useState(authError ?? "");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [jobs, setJobs] = useState<Record<string, unknown>[]>(initialJobs);
  const [selectedJob, setSelectedJob] = useState<Record<string, unknown> | null>(
    null,
  );
  const [jobDetail, setJobDetail] = useState<unknown>(null);
  const [dashboard, setDashboard] = useState<unknown>(initialDashboard);
  const [profile, setProfile] = useState<unknown>(null);
  const [workItems, setWorkItems] = useState<unknown>(null);
  const [coverLetter, setCoverLetter] = useState("");
  const [bid, setBid] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [preview, setPreview] = useState<{
    previewId?: string;
    type?: string;
    data: unknown;
  } | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [roomId, setRoomId] = useState("");
  const [selectedItem, setSelectedItem] = useState<Record<string, unknown> | null>(
    null,
  );
  const [actionNote, setActionNote] = useState("");
  const [milestones, setMilestones] = useState<unknown>(null);

  const connects = useMemo(() => {
    const dash = isRecord(dashboard) ? dashboard : undefined;
    const nested = isRecord(dash?.dashboard) ? dash?.dashboard : dash;
    return (
      pickNumber(nested, ["connects", "connects_balance", "balance"]) ??
      pickString(nested, ["connects_balance", "connects"])
    );
  }, [dashboard]);

  async function refreshSession() {
    const next = await api<SessionStatus>("/api/session");
    setStatus(next);
    if (next.error) setError(next.error);
    return next;
  }

  async function loadDesk() {
    setBusy(true);
    setError("");
    try {
      const [dash, jobPayload] = await Promise.all([
        api<{ dashboard: unknown }>("/api/dashboard"),
        api<{ jobs: unknown }>("/api/jobs?mode=smart_search"),
      ]);
      setDashboard(dash.dashboard);
      setJobs(jobRows(jobPayload.jobs));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the desk");
    } finally {
      setBusy(false);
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
        if (next.selectedAccount) await loadDesk();
        return;
      }
      if (result.authorizationUrl) {
        window.location.href = result.authorizationUrl;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    await api("/api/session", { method: "DELETE" });
    setStatus(null);
    setDashboard(null);
    setJobs([]);
    await refreshSession();
  }

  async function chooseAccount(orgUid: string) {
    setBusy(true);
    try {
      await api("/api/account", {
        method: "POST",
        body: JSON.stringify({ orgUid }),
      });
      const next = await refreshSession();
      if (next.selectedAccount) await loadDesk();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not select account");
    } finally {
      setBusy(false);
    }
  }

  async function runSearch(mode: "smart_search" | "search" | "most_recent") {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ mode });
      if (query) params.set("q", query);
      const payload = await api<{ jobs: unknown }>(`/api/jobs?${params}`);
      setJobs(jobRows(payload.jobs));
      setView(mode === "smart_search" ? "jobs" : "jobs");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setBusy(false);
    }
  }

  async function openJob(job: Record<string, unknown>) {
    const id = jobId(job);
    setSelectedJob(job);
    setPreview(null);
    setReviewed(false);
    setConfirmReady(false);
    if (!id) {
      setJobDetail(job);
      return;
    }
    setBusy(true);
    try {
      const payload = await api<{ job: unknown }>(
        `/api/jobs?id=${encodeURIComponent(id)}`,
      );
      setJobDetail(payload.job);
      const detail = isRecord(payload.job) ? payload.job : job;
      setSelectedJob(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open job");
      setJobDetail(job);
    } finally {
      setBusy(false);
    }
  }

  async function loadView(next: View) {
    setView(next);
    setError("");
    setSelectedItem(null);
    setPreview(null);
    setBusy(true);
    try {
      if (next === "saved") {
        const payload = await api<{ jobs: unknown }>("/api/jobs?saved=1");
        setJobs(jobRows(payload.jobs));
      } else if (next === "jobs") {
        await runSearch("smart_search");
      } else if (next === "profile") {
        setProfile(await api("/api/profile"));
      } else if (next === "proposals") {
        setWorkItems(await api("/api/proposals"));
      } else if (
        next === "invitations" ||
        next === "offers" ||
        next === "contracts" ||
        next === "messages"
      ) {
        setWorkItems(await api(`/api/work?view=${next}`));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load that view");
    } finally {
      setBusy(false);
    }
  }

  async function draftLetter() {
    const id =
      pickString(selectedJob ?? undefined, ["id", "job_id"]) ??
      (selectedJob ? jobId(selectedJob) : "");
    setBusy(true);
    setError("");
    try {
      const result = await api<{ coverLetter: string; provider: string }>(
        "/api/proposals/draft",
        {
          method: "POST",
          body: JSON.stringify({ jobId: id }),
        },
      );
      setCoverLetter(result.coverLetter);
      setReviewed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Draft failed");
    } finally {
      setBusy(false);
    }
  }

  async function createPreview() {
    const id =
      pickString(selectedJob ?? undefined, ["id", "job_id"]) ??
      (selectedJob ? jobId(selectedJob) : "");
    setBusy(true);
    setError("");
    try {
      const result = await api<{
        data: unknown;
        preview: { previewId?: string; type?: string };
      }>("/api/proposals", {
        method: "POST",
        body: JSON.stringify({
          intent: "preview",
          jobId: id,
          coverLetter,
          chargedAmount: Number(bid),
          confirmed: reviewed,
        }),
      });
      setPreview({
        previewId: result.preview.previewId,
        type: result.preview.type,
        data: result.data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setBusy(false);
    }
  }

  async function submitPreview() {
    if (!preview?.previewId || !preview.type) {
      setError("Create a preview before submitting.");
      return;
    }
    setBusy(true);
    try {
      const result = await api("/api/proposals", {
        method: "POST",
        body: JSON.stringify({
          intent: "confirm",
          previewId: preview.previewId,
          type: preview.type,
          confirmed: confirmReady,
        }),
      });
      setPreview({ data: result, previewId: preview.previewId, type: preview.type });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submit failed");
    } finally {
      setBusy(false);
    }
  }

  if (!status?.connected || !status.live) {
    return (
      <main className="connect">
        <section className="connect-card stack">
          <p className="fine">Local loopback desk · Upwork MCP</p>
          <h1>Workbench for finding and winning work.</h1>
          <p>
            Sign in with your Upwork account. This app talks to the official
            server at mcp.upwork.com and never stores your password. Writes stay
            behind a preview and a second confirmation.
          </p>
          {justConnected ? (
            <div className="notice">Upwork sign-in completed. Restoring the desk…</div>
          ) : null}
          {error ? <div className="error">{error}</div> : null}
          <button className="solid" onClick={() => void connect()} disabled={busy}>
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

  if (!status.selectedAccount) {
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
            talent.map((account) => (
              <button
                key={account.orgUid}
                className="ghost"
                onClick={() => void chooseAccount(account.orgUid)}
              >
                {account.name} · {account.roleLabel}
                {account.suspended ? " · suspended" : ""}
              </button>
            ))
          )}
          {error ? <div className="error">{error}</div> : null}
        </section>
      </main>
    );
  }

  const detail = isRecord(jobDetail) ? jobDetail : selectedJob;
  const client = detail && isRecord(detail.client) ? detail.client : undefined;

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
          <button className="ghost" onClick={() => void disconnect()}>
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
              onClick={() => void loadView(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <section className="queue">
          <div className="queue-head">
            <div className="search">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search jobs"
              />
              <button className="solid" onClick={() => void runSearch("search")}>
                Search
              </button>
            </div>
            <div className="row">
              <button className="ghost" onClick={() => void runSearch("smart_search")}>
                Best match
              </button>
              <button className="ghost" onClick={() => void runSearch("most_recent")}>
                Most recent
              </button>
            </div>
            {busy ? <p className="help">Working…</p> : null}
            {error ? <div className="error">{error}</div> : null}
          </div>
          {(view === "jobs" || view === "saved" ? jobs : []).map((job) => (
            <button
              key={jobId(job) || jobTitle(job)}
              className={`job-item ${selectedJob && jobId(selectedJob) === jobId(job) ? "active" : ""}`}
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
          {view !== "jobs" && view !== "saved" && view !== "profile"
            ? itemRows(workItems).map((item) => (
                <button
                  key={itemId(item) || itemTitle(item)}
                  className={`job-item ${selectedItem && itemId(selectedItem) === itemId(item) ? "active" : ""}`}
                  onClick={() => {
                    setSelectedItem(item);
                    setPreview(null);
                    setReviewed(false);
                    setConfirmReady(false);
                    if (view === "messages") {
                      setRoomId(itemId(item));
                    }
                    if (view === "contracts" && itemId(item)) {
                      void api<{ items: unknown }>(
                        `/api/work?view=milestones&contractId=${encodeURIComponent(itemId(item))}`,
                      )
                        .then((payload) => setMilestones(payload.items))
                        .catch((err: unknown) =>
                          setError(
                            err instanceof Error
                              ? err.message
                              : "Could not load milestones",
                          ),
                        );
                    }
                  }}
                >
                  <strong>{itemTitle(item)}</strong>
                  <span>
                    {pickString(item, ["status_label", "status", "client_name"]) ??
                      "Open for details"}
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
                <input value={roomId} onChange={(event) => setRoomId(event.target.value)} />
              </label>
              <label className="field">
                Message
                <textarea
                  value={messageText}
                  onChange={(event) => setMessageText(event.target.value)}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                I reviewed this message and want to send it.
              </label>
              <button
                className="solid"
                onClick={() =>
                  void api("/api/work", {
                    method: "POST",
                    body: JSON.stringify({
                      intent: "message",
                      roomId,
                      text: messageText,
                      confirmed: reviewed,
                    }),
                  }).catch((err: unknown) =>
                    setError(err instanceof Error ? err.message : "Send failed"),
                  )
                }
              >
                Send message
              </button>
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
                          onChange={(event) => setCoverLetter(event.target.value)}
                        />
                      </label>
                      <label className="field">
                        Bid amount
                        <input
                          value={bid}
                          onChange={(event) => setBid(event.target.value)}
                        />
                      </label>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={reviewed}
                          onChange={(event) => setReviewed(event.target.checked)}
                        />
                        I reviewed this invitation response.
                      </label>
                      <div className="row">
                        <button
                          className="solid"
                          onClick={() =>
                            void api("/api/work", {
                              method: "POST",
                              body: JSON.stringify({
                                intent: "invitation",
                                invitationId: itemId(selectedItem),
                                action: "accept_invitation",
                                coverLetter,
                                chargedAmount: Number(bid) || undefined,
                                confirmed: reviewed,
                              }),
                            })
                              .then((result) => setPreview({ data: result }))
                              .catch((err: unknown) =>
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Invitation response failed",
                                ),
                              )
                          }
                        >
                          Preview accept
                        </button>
                        <button
                          className="ghost"
                          onClick={() =>
                            void api("/api/work", {
                              method: "POST",
                              body: JSON.stringify({
                                intent: "invitation",
                                invitationId: itemId(selectedItem),
                                action: "decline_invitation",
                                confirmed: reviewed,
                              }),
                            })
                              .then((result) => setPreview({ data: result }))
                              .catch((err: unknown) =>
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Decline failed",
                                ),
                              )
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
                          onChange={(event) => setReviewed(event.target.checked)}
                        />
                        I reviewed this offer action.
                      </label>
                      <div className="row">
                        {["accept", "decline", "request_changes"].map((action) => (
                          <button
                            key={action}
                            className={action === "accept" ? "solid" : "ghost"}
                            onClick={() =>
                              void api<{ data?: unknown; preview?: unknown }>(
                                "/api/work",
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    intent: "offer",
                                    offerId: itemId(selectedItem),
                                    action,
                                    confirmed: reviewed,
                                  }),
                                },
                              )
                                .then((result) => setPreview({ data: result }))
                                .catch((err: unknown) =>
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : "Offer action failed",
                                  ),
                                )
                            }
                          >
                            {action.replace("_", " ")}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}
                  {view === "contracts" ? (
                    <>
                      <h3>Milestones</h3>
                      <pre className="preview">{pretty(milestones)}</pre>
                      {itemRows(milestones).map((milestone) => (
                        <div key={itemId(milestone) || itemTitle(milestone)} className="stack">
                          <strong>{itemTitle(milestone)}</strong>
                          <label className="field">
                            Submission note
                            <textarea
                              value={actionNote}
                              onChange={(event) => setActionNote(event.target.value)}
                            />
                          </label>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={reviewed}
                              onChange={(event) =>
                                setReviewed(event.target.checked)
                              }
                            />
                            I reviewed this milestone submission.
                          </label>
                          <button
                            className="solid"
                            onClick={() =>
                              void api("/api/work", {
                                method: "POST",
                                body: JSON.stringify({
                                  intent: "milestone",
                                  milestoneId: itemId(milestone),
                                  note: actionNote,
                                  confirmed: reviewed,
                                }),
                              })
                                .then((result) => setPreview({ data: result }))
                                .catch((err: unknown) =>
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : "Milestone submit failed",
                                  ),
                                )
                            }
                          >
                            Preview milestone submit
                          </button>
                        </div>
                      ))}
                    </>
                  ) : null}
                  {preview ? (
                    <div className="stack">
                      <h3>Preview</h3>
                      <pre className="preview">{pretty(preview.data)}</pre>
                      {(() => {
                        const record = isRecord(preview.data)
                          ? preview.data
                          : undefined;
                        const nested =
                          record && isRecord(record.data) ? record.data : record;
                        const finalize = pickString(nested, ["finalize_url"]);
                        const extracted =
                          nested && isRecord(nested.preview)
                            ? nested.preview
                            : nested;
                        const previewId =
                          preview.previewId ??
                          pickString(extracted, ["preview_id", "previewId"]);
                        const type =
                          preview.type ?? pickString(extracted, ["type"]);
                        return (
                          <>
                            {finalize ? (
                              <a href={finalize} target="_blank" rel="noreferrer">
                                Finish this action on upwork.com
                              </a>
                            ) : null}
                            {previewId && type ? (
                              <>
                                <label className="check">
                                  <input
                                    type="checkbox"
                                    checked={confirmReady}
                                    onChange={(event) =>
                                      setConfirmReady(event.target.checked)
                                    }
                                  />
                                  I reviewed the preview and want to confirm it.
                                </label>
                                <button
                                  className="danger"
                                  onClick={() =>
                                    void api("/api/proposals", {
                                      method: "POST",
                                      body: JSON.stringify({
                                        intent: "confirm",
                                        previewId,
                                        type,
                                        confirmed: confirmReady,
                                      }),
                                    })
                                      .then((result) =>
                                        setPreview({
                                          data: result,
                                          previewId,
                                          type,
                                        }),
                                      )
                                      .catch((err: unknown) =>
                                        setError(
                                          err instanceof Error
                                            ? err.message
                                            : "Confirm failed",
                                        ),
                                      )
                                  }
                                >
                                  Confirm preview
                                </button>
                              </>
                            ) : null}
                          </>
                        );
                      })()}
                    </div>
                  ) : null}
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
                      onChange={(event) => setCoverLetter(event.target.value)}
                      placeholder="Write from the job and your real profile. Do not invent results."
                    />
                  </label>
                  <label className="field">
                    Bid amount
                    <input
                      value={bid}
                      onChange={(event) => setBid(event.target.value)}
                      inputMode="decimal"
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      onChange={(event) => setReviewed(event.target.checked)}
                    />
                    I reviewed this draft and want Upwork to create a preview.
                  </label>
                  <div className="row">
                    <button
                      className="ghost"
                      disabled={busy || !(status.drafting?.anthropic || status.drafting?.openai)}
                      onClick={() => void draftLetter()}
                    >
                      {status.drafting?.anthropic || status.drafting?.openai
                        ? "Draft cover letter"
                        : "Add a model key to draft"}
                    </button>
                    <button className="solid" onClick={() => void createPreview()}>
                      Create proposal preview
                    </button>
                    <button
                      className="ghost"
                      onClick={() =>
                        void api("/api/jobs", {
                          method: "POST",
                          body: JSON.stringify({
                            jobId:
                              pickString(detail, ["id", "job_id"]) ?? jobId(detail),
                            confirmed: true,
                          }),
                        }).catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : "Save failed"),
                        )
                      }
                    >
                      Save job
                    </button>
                  </div>
                  {preview ? (
                    <div className="stack">
                      <h3>Preview</h3>
                      <pre className="preview">{pretty(preview.data)}</pre>
                      {isRecord(preview.data) &&
                      pickString(preview.data, ["finalize_url"]) ? (
                        <a
                          href={pickString(preview.data, ["finalize_url"])}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Finish this action on upwork.com
                        </a>
                      ) : null}
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={confirmReady}
                          onChange={(event) =>
                            setConfirmReady(event.target.checked)
                          }
                        />
                        I reviewed the preview, Connects cost, and bid. Submit
                        this proposal.
                      </label>
                      <button className="danger" onClick={() => void submitPreview()}>
                        Confirm submit
                      </button>
                    </div>
                  ) : null}
                  <details>
                    <summary>Raw job payload</summary>
                    <pre className="preview">{pretty(detail)}</pre>
                  </details>
                </>
              ) : (
                <p className="help">
                  Matched jobs appear in the queue. Open one to inspect Connects,
                  client history, and draft a proposal.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
