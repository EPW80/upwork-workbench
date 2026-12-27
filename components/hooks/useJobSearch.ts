import { useRef, useState } from "react";
import { isRecord } from "@/lib/json";
import { jobCursor, jobId, jobRows } from "@/lib/ui-jobs";
import type { WorkbenchSession } from "@/components/hooks/useWorkbenchSession";

type JobSearchOptions = {
  session: WorkbenchSession;
  // Editing context is dropped whenever a search supersedes it.
  clearDraft: () => void;
  initialJobs: Record<string, unknown>[];
  initialNextCursor: string;
};

export function useJobSearch({
  session,
  clearDraft,
  initialJobs,
  initialNextCursor,
}: JobSearchOptions) {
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
  const searchRequest = useRef(0);
  const jobRequest = useRef(0);
  const submittedSearch = useRef<{
    mode: "smart_search" | "search" | "most_recent";
    query: string;
  }>({ mode: "smart_search", query: "" });

  async function loadDesk() {
    const generation = session.accountGeneration.current;
    session.setBusy(true);
    session.setError("");
    submittedSearch.current = { mode: "smart_search", query: "" };
    try {
      const [dash, jobPayload] = await Promise.all([
        session.api<{ dashboard: unknown }>("/api/dashboard"),
        session.api<{ jobs: unknown }>("/api/jobs?mode=smart_search"),
      ]);
      if (generation !== session.accountGeneration.current) return;
      session.setDashboard(dash.dashboard);
      setJobs(jobRows(jobPayload.jobs));
      setNextCursor(jobCursor(jobPayload.jobs));
      setJobsLoaded(true);
      session.setView("jobs");
    } catch (err) {
      if (generation === session.accountGeneration.current) {
        if (
          session.scheduleRateLimitRecovery(err, () => void loadDesk())
        ) {
          return;
        }
        session.setError(
          err instanceof Error ? err.message : "Could not load the desk",
        );
      }
    } finally {
      if (generation === session.accountGeneration.current)
        session.setBusy(false);
    }
  }

  async function runSearch(
    mode: "smart_search" | "search" | "most_recent",
    options?: { more?: boolean },
  ) {
    const generation = session.accountGeneration.current;
    const request = ++searchRequest.current;
    // A new search supersedes any pending automatic retry.
    session.clearRateLimitRetry();
    const submitted = options?.more ? submittedSearch.current : { mode, query };
    if (!options?.more) submittedSearch.current = submitted;
    session.setBusy(true);
    session.setError("");
    session.setNotice("");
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
      const payload = await session.api<{ jobs: unknown }>(
        `/api/jobs?${params}`,
      );
      if (
        generation !== session.accountGeneration.current ||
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
      session.setView("jobs");
    } catch (err) {
      if (
        generation === session.accountGeneration.current &&
        request === searchRequest.current
      ) {
        if (
          session.scheduleRateLimitRecovery(err, () =>
            void runSearch(submitted.mode, options),
          )
        ) {
          return;
        }
        session.setError(
          err instanceof Error ? err.message : "Search failed",
        );
      }
    } finally {
      if (
        generation === session.accountGeneration.current &&
        request === searchRequest.current
      ) {
        session.setBusy(false);
      }
    }
  }

  async function openJob(job: Record<string, unknown>) {
    const id = jobId(job);
    const generation = session.accountGeneration.current;
    const request = ++jobRequest.current;
    setSelectedJob(job);
    setJobDetail(null);
    clearDraft();
    session.setError("");
    session.setNotice("");
    if (!id) {
      setJobDetail(job);
      return;
    }
    session.setBusy(true);
    try {
      const payload = await session.api<{ job: unknown }>(
        `/api/jobs?id=${encodeURIComponent(id)}`,
      );
      if (
        generation !== session.accountGeneration.current ||
        request !== jobRequest.current
      ) {
        return;
      }
      setJobDetail(payload.job);
      const opened = isRecord(payload.job) ? payload.job : job;
      setSelectedJob(jobId(opened) ? opened : { ...opened, id });
    } catch (err) {
      if (
        generation === session.accountGeneration.current &&
        request === jobRequest.current
      ) {
        if (
          session.scheduleRateLimitRecovery(err, () =>
            openJob(job).then(() => undefined),
          )
        ) {
          return;
        }
        session.setError(
          err instanceof Error ? err.message : "Could not open job",
        );
        setJobDetail(job);
      }
    } finally {
      if (
        generation === session.accountGeneration.current &&
        request === jobRequest.current
      ) {
        session.setBusy(false);
      }
    }
  }

  // Account-bound reset: supersede in-flight requests and drop all job state.
  function reset() {
    searchRequest.current += 1;
    jobRequest.current += 1;
    setQuery("");
    setJobs([]);
    setSavedJobs([]);
    setJobsLoaded(false);
    submittedSearch.current = { mode: "smart_search", query: "" };
    setNextCursor("");
    setSelectedJob(null);
    setJobDetail(null);
  }

  return {
    query,
    setQuery,
    jobs,
    setJobs,
    savedJobs,
    setSavedJobs,
    jobsLoaded,
    setJobsLoaded,
    nextCursor,
    setNextCursor,
    selectedJob,
    setSelectedJob,
    jobDetail,
    setJobDetail,
    submittedSearch,
    loadDesk,
    runSearch,
    openJob,
    reset,
  };
}

export type JobSearch = ReturnType<typeof useJobSearch>;
