"use client";

import { isRecord, pickString } from "@/lib/json";
import { jobId, jobTitle } from "@/lib/ui-jobs";
import { itemId, itemTitle, itemStatus } from "@/components/shared/records";
import { PreviewPanel } from "@/components/shared/PreviewPanel";
import { RateLimitNotice } from "@/components/shared/RateLimitNotice";
import { DashboardHeader } from "@/components/shared/DashboardHeader";
import { ConnectScreen } from "@/components/shared/ConnectScreen";
import { AccountPicker } from "@/components/shared/AccountPicker";
import { JobsView } from "@/components/views/JobsView";
import { ProfileView } from "@/components/views/ProfileView";
import { MessagesView } from "@/components/views/MessagesView";
import { WorkListView } from "@/components/views/WorkListView";
import { useWorkbenchSession } from "@/components/hooks/useWorkbenchSession";
import type { SessionStatus, View } from "@/components/hooks/useWorkbenchSession";
import { useJobSearch } from "@/components/hooks/useJobSearch";
import { useWorkList } from "@/components/hooks/useWorkList";
import { useConfirmations } from "@/components/hooks/useConfirmations";

export type { SessionStatus } from "@/components/hooks/useWorkbenchSession";

const NAV: Array<[View, string]> = [
  ["jobs", "Matched jobs"],
  ["saved", "Saved jobs"],
  ["proposals", "Proposals"],
  ["invitations", "Invitations"],
  ["offers", "Offers"],
  ["contracts", "Contracts"],
  ["messages", "Messages"],
  ["profile", "Profile"],
];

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
  const session = useWorkbenchSession({
    authError,
    initialStatus,
    initialDashboard,
    onAccountReset: () => {
      search.reset();
      work.reset();
      confirmations.reset();
    },
    onUncertainWrite: () => confirmations.resetWriteApprovals(),
    loadDesk: () => search.loadDesk(),
  });
  const search = useJobSearch({
    session,
    clearDraft: () => confirmations.clearDraft(),
    initialJobs,
    initialNextCursor,
  });
  const work = useWorkList({
    session,
    search,
    clearDraft: () => confirmations.clearDraft(),
    resetMessageDrafts: () => confirmations.resetMessageDrafts(),
  });
  const confirmations = useConfirmations({ session, search, work });

  const { status, view, error, notice } = session;
  const busy = session.busy || Boolean(session.rateLimit);

  if (!status?.connected || !status.live) {
    return (
      <ConnectScreen
        justConnected={justConnected}
        error={error}
        busy={busy}
        onConnect={() => void session.connect()}
      />
    );
  }

  if (!status.selectedAccount || session.choosingAccount) {
    return (
      <AccountPicker
        status={status}
        error={error}
        busy={busy}
        onChooseAccount={(orgUid) => void session.chooseAccount(orgUid)}
        onBack={() => {
          session.setChoosingAccount(false);
          session.setError("");
        }}
        onDisconnect={() => void session.disconnect()}
      />
    );
  }

  const detail = isRecord(search.jobDetail)
    ? search.jobDetail
    : search.selectedJob;
  const visibleJobs =
    view === "saved" ? search.savedJobs : view === "jobs" ? search.jobs : [];
  const isJobView = view === "jobs" || view === "saved";
  const needsVerification =
    confirmations.preview?.state === "unknown" &&
    !confirmations.replacementVerified;
  const previewPanel = confirmations.preview && (
    <PreviewPanel
      preview={confirmations.preview}
      isJobView={isJobView}
      busy={busy}
      confirmReady={confirmations.confirmReady}
      onConfirmReadyChange={confirmations.setConfirmReady}
      replacementVerified={confirmations.replacementVerified}
      onReplacementVerifiedChange={confirmations.setReplacementVerified}
      verificationUrl={confirmations.verificationUrl}
      onSubmitPreview={() => void confirmations.submitPreview()}
    />
  );

  return (
    <div className="shell">
      <DashboardHeader
        status={status}
        connects={session.connects}
        busy={busy}
        rateLimited={Boolean(session.rateLimit)}
        onRefresh={() => void session.refreshDashboard()}
        onSwitchAccount={() => {
          session.clearRateLimitRetry();
          session.setChoosingAccount(true);
          session.setError("");
        }}
        onDisconnect={() => void session.disconnect()}
      />

      <div className="desk">
        <nav className="rail">
          {NAV.map(([id, label]) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              disabled={busy}
              onClick={() => void work.loadView(id)}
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
                if (!busy) void search.runSearch("search");
              }}
            >
              <input
                value={search.query}
                onChange={(event) => search.setQuery(event.target.value)}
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
                onClick={() => void search.runSearch("smart_search")}
              >
                Best match
              </button>
              <button
                className="ghost"
                disabled={busy}
                onClick={() => void search.runSearch("most_recent")}
              >
                Most recent
              </button>
            </div>
            {busy && !session.rateLimit ? <p className="help">Working…</p> : null}
            {session.rateLimit ? (
              <RateLimitNotice rateLimit={session.rateLimit} />
            ) : null}
            {notice ? <div className="notice">{notice}</div> : null}
            {error ? <div className="error">{error}</div> : null}
            {session.writeFinalizeUrl ? (
              <a
                href={session.writeFinalizeUrl}
                target="_blank"
                rel="noreferrer"
              >
                Finish this action on upwork.com
              </a>
            ) : null}
          </div>
          {isJobView && visibleJobs.length === 0 && !busy ? (
            <p className="help" style={{ padding: "0 1rem" }}>
              {view === "saved"
                ? "No saved jobs yet."
                : "No matched jobs yet. Try a search."}
            </p>
          ) : null}
          {visibleJobs.map((job) => (
            <button
              key={jobId(job) || jobTitle(job)}
              className={`job-item ${search.selectedJob && jobId(search.selectedJob) === jobId(job) ? "active" : ""}`}
              disabled={busy}
              onClick={() => void search.openJob(job)}
            >
              <strong>{jobTitle(job)}</strong>
              <span>
                {pickString(job, ["budget", "amount", "hourly_budget"]) ??
                  pickString(job, ["job_type", "type"]) ??
                  "Open for details"}
              </span>
            </button>
          ))}
          {view === "jobs" && search.nextCursor ? (
            <div className="row" style={{ padding: "0.75rem 1rem" }}>
              <button
                className="ghost"
                disabled={busy}
                onClick={() =>
                  void search.runSearch(search.submittedSearch.current.mode, {
                    more: true,
                  })
                }
              >
                Load more jobs
              </button>
            </div>
          ) : null}
          {view !== "jobs" && view !== "saved" && view !== "profile"
            ? work.workRows.map((item) => (
                <button
                  key={itemId(item) || itemTitle(item)}
                  className={`job-item ${work.selectedItem && itemId(work.selectedItem) === itemId(item) ? "active" : ""}`}
                  disabled={busy}
                  onClick={() => work.selectWorkItem(item)}
                >
                  <strong>{itemTitle(item)}</strong>
                  <span>
                    {itemStatus(item) ?? pickString(item, [
                      "status_label",
                      "status",
                      "client_name",
                    ]) ?? "Open for details"}
                  </span>
                </button>
              ))
            : null}
          {work.nextPage && (
            <button className="ghost" disabled={busy} onClick={() => void work.loadMore()}>
              Load more {view}
            </button>
          )}
          {view !== "jobs" && view !== "saved" && view !== "profile" &&
          work.workRows.length === 0 &&
          work.workItems !== null &&
          !busy ? (
            <p className="help" style={{ padding: "0 1rem" }}>
              No {view} yet.
            </p>
          ) : null}
        </section>

        <section className="panel stack">
          {view === "profile" ? (
            <ProfileView profile={work.profile} />
          ) : view === "messages" ? (
            <MessagesView
              busy={busy}
              roomId={work.roomId}
              messageText={confirmations.messageText}
              messageReviewed={confirmations.messageReviewed}
              roomMessages={work.roomMessages}
              workItems={work.workItems}
              onRoomIdChange={work.changeRoomId}
              onMessageChange={confirmations.changeMessageText}
              onMessageReviewedChange={confirmations.setMessageReviewed}
              onSend={() => void confirmations.sendMessage()}
              onLoadMessages={(roomId) => void work.loadRoomMessages(roomId)}
              onMissingRoomId={() =>
                session.setError("Enter a room id to load messages.")
              }
            />
          ) : view === "invitations" ||
            view === "offers" ||
            view === "contracts" ||
            view === "proposals" ? (
            <WorkListView
              view={view}
              busy={busy}
              workItems={work.workItems}
              selectedItem={work.selectedItem}
              milestones={work.milestones}
              milestoneReviewed={confirmations.milestoneReviewed}
              milestoneNotes={confirmations.milestoneNotes}
              reviewed={confirmations.reviewed}
              coverLetter={confirmations.coverLetter}
              bid={confirmations.bid}
              needsVerification={needsVerification}
              previewPanel={previewPanel}
              onCoverLetterChange={confirmations.changeCoverLetter}
              onBidChange={confirmations.changeBid}
              onReviewedChange={confirmations.setReviewed}
              onRespondInvitation={(action) =>
                void confirmations.respondInvitation(action)
              }
              onRespondOffer={(action) => void confirmations.respondOffer(action)}
              onMilestoneNoteChange={confirmations.changeMilestoneNote}
              onMilestoneReviewedChange={confirmations.changeMilestoneReviewed}
              onMilestoneSubmit={(milestone) =>
                void confirmations.submitMilestoneFor(milestone)
              }
            />
          ) : (
            <JobsView
              detail={detail}
              busy={busy}
              drafting={status.drafting}
              coverLetter={confirmations.coverLetter}
              bid={confirmations.bid}
              fixedTerms={confirmations.fixedTerms}
              onFixedTermsChange={confirmations.changeFixedTerms}
              reviewed={confirmations.reviewed}
              saveReviewed={confirmations.saveReviewed}
              needsVerification={needsVerification}
              previewPanel={previewPanel}
              onCoverLetterChange={confirmations.changeCoverLetter}
              onBidChange={confirmations.changeBid}
              onReviewedChange={confirmations.setReviewed}
              onSaveReviewedChange={confirmations.setSaveReviewed}
              onDraftLetter={() => void confirmations.draftLetter()}
              onCreatePreview={() => void confirmations.createPreview()}
              onSaveJob={() => void confirmations.saveSelectedJob()}
            />
          )}
        </section>
      </div>
    </div>
  );
}
