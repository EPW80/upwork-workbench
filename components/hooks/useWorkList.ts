import { useMemo, useRef, useState } from "react";
import { jobRows } from "@/lib/ui-jobs";
import { itemId, itemRows, record } from "@/components/shared/records";
import type { JobSearch } from "@/components/hooks/useJobSearch";
import type { View, WorkbenchSession } from "@/components/hooks/useWorkbenchSession";

type WorkListOptions = {
  session: WorkbenchSession;
  search: JobSearch;
  // Shared draft clearing, provided by the coordinating component.
  clearDraft: () => void;
  // Clears message approval plus per-milestone approvals and notes.
  resetMessageDrafts: () => void;
};

function continuation(view: View, response: unknown) {
  const wrapper = record(response);
  const result = record(wrapper.proposals ?? wrapper.items);
  if (result.hasMore === false) return;
  if (view === "offers") {
    const page = Number(result.next_page);
    if (Number.isSafeInteger(page) && page > 1) return "/api/work?view=offers&page=" + page;
  }
  if (view !== "invitations" && view !== "proposals") return;
  const data = record(result.data);
  const info = record(record(data.vendorProposals).pageInfo ?? data.pageInfo ?? result.pageInfo);
  if (info.hasNextPage === false) return;
  const cursor = result.next_cursor ?? info.endCursor;
  if (typeof cursor !== "string" || !cursor.trim()) return;
  const prefix = view === "proposals" ? "/api/proposals?" : "/api/work?view=invitations&";
  return prefix + new URLSearchParams({ cursor });
}

export function useWorkList({
  session,
  search,
  clearDraft,
  resetMessageDrafts,
}: WorkListOptions) {
  const [pages, setPages] = useState<unknown[]>([]);
  const workItems = useMemo(() => pages.length > 1 ? { pages } : pages[0] ?? null, [pages]);
  const candidate = continuation(session.view, pages.at(-1));
  const nextPage = candidate && !pages.slice(0, -1).some(page =>
    continuation(session.view, page) === candidate) ? candidate : undefined;
  const [profile, setProfile] = useState<unknown>(null);
  const [selectedItem, setSelectedItem] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [milestones, setMilestones] = useState<unknown>(null);
  const [roomId, setRoomId] = useState("");
  const [roomMessages, setRoomMessages] = useState<unknown>(null);
  const roomRequest = useRef(0);
  const milestoneRequest = useRef(0);
  const viewRequest = useRef(0);

  const workRows = useMemo(() => itemRows(workItems), [workItems]);

  async function loadMore() {
    if (!nextPage || session.busy) return;
    const request = ++viewRequest.current;
    session.setBusy(true);
    session.setError("");
    try {
      const payload = await session.api(nextPage);
      if (viewRequest.current === request) setPages(previous => [...previous, payload]);
    } catch (error) {
      if (viewRequest.current === request) {
        session.setError(error instanceof Error ? error.message : "Could not load more items.");
      }
    } finally {
      if (viewRequest.current === request) session.setBusy(false);
    }
  }

  async function loadView(next: View) {
    const generation = session.accountGeneration.current;
    const request = ++viewRequest.current;
    // A new view supersedes any pending automatic retry.
    session.clearRateLimitRetry();
    roomRequest.current += 1;
    session.setView(next);
    session.setError("");
    session.setNotice("");
    setSelectedItem(null);
    search.setSelectedJob(null);
    search.setJobDetail(null);
    clearDraft();
    setPages([]);
    resetMessageDrafts();
    milestoneRequest.current += 1;
    setMilestones(null);
    setRoomMessages(null);
    session.setBusy(true);
    try {
      let payload: unknown;
      if (next === "saved") {
        payload = await session.api<{ jobs: unknown }>("/api/jobs?saved=1");
      } else if (next === "jobs") {
        if (!search.jobsLoaded) {
          await search.runSearch("smart_search");
          return;
        }
      } else if (next === "profile") {
        payload = await session.api("/api/profile");
      } else if (next === "proposals") {
        payload = await session.api("/api/proposals");
      } else if (
        next === "invitations" ||
        next === "offers" ||
        next === "contracts" ||
        next === "messages"
      ) {
        payload = await session.api(`/api/work?view=${next}`);
      }
      if (
        generation !== session.accountGeneration.current ||
        request !== viewRequest.current
      ) {
        return;
      }
      if (next === "saved") {
        search.setSavedJobs(jobRows((payload as { jobs: unknown }).jobs));
      } else if (next === "profile") {
        setProfile(payload);
      } else if (
        next === "proposals" ||
        next === "invitations" ||
        next === "offers" ||
        next === "contracts" ||
        next === "messages"
      ) {
        setPages([payload]);
      }
    } catch (err) {
      if (
        generation === session.accountGeneration.current &&
        request === viewRequest.current
      ) {
        session.setError(
          err instanceof Error ? err.message : "Could not load that view",
        );
      }
    } finally {
      if (
        generation === session.accountGeneration.current &&
        request === viewRequest.current
      ) {
        session.setBusy(false);
      }
    }
  }

  async function refreshWorkList(target: View) {
    if (session.view !== target) return;
    const request = ++viewRequest.current;
    try {
      const payload = await session.api(
        target === "proposals" ? "/api/proposals" : `/api/work?view=${target}`,
      );
      if (request === viewRequest.current) setPages([payload]);
    } catch (err) {
      if (request === viewRequest.current) {
        session.setError(
          err instanceof Error ? err.message : "Could not refresh the list",
        );
      }
    }
  }

  async function refreshMilestones(contractId: string) {
    const request = ++milestoneRequest.current;
    if (!contractId) return;
    try {
      const payload = await session.api<{ items: unknown }>(
        `/api/work?view=milestones&contractId=${encodeURIComponent(contractId)}`,
      );
      if (request === milestoneRequest.current) setMilestones(payload.items);
    } catch (err) {
      if (request === milestoneRequest.current) {
        session.setError(
          err instanceof Error ? err.message : "Could not load milestones",
        );
      }
    }
  }

  async function loadRoomMessages(id: string) {
    const generation = session.accountGeneration.current;
    const request = ++roomRequest.current;
    setRoomMessages(null);
    resetMessageDrafts();
    try {
      const payload = await session.api<{ items: unknown }>(
        `/api/work?view=messages&roomId=${encodeURIComponent(id)}`,
      );
      if (
        generation === session.accountGeneration.current &&
        request === roomRequest.current
      ) {
        setRoomMessages(payload.items);
      }
    } catch (err) {
      if (
        generation === session.accountGeneration.current &&
        request === roomRequest.current
      ) {
        session.setError(
          err instanceof Error ? err.message : "Could not load messages",
        );
      }
    }
  }

  function selectWorkItem(item: Record<string, unknown>) {
    setSelectedItem(item);
    clearDraft();
    session.setNotice("");
    session.setError("");
    resetMessageDrafts();
    setRoomMessages(null);
    roomRequest.current += 1;
    const id = itemId(item);
    if (session.view === "messages") {
      setRoomId(id);
      if (id) void loadRoomMessages(id);
    }
    if (session.view === "contracts") {
      setMilestones(null);
      void refreshMilestones(id);
    }
  }

  // Typing a room id supersedes any in-flight room history and approvals.
  function changeRoomId(value: string) {
    session.clearRateLimitRetry();
    roomRequest.current += 1;
    setRoomId(value);
    setSelectedItem(null);
    session.setWriteFinalizeUrl(undefined);
    setRoomMessages(null);
    resetMessageDrafts();
  }

  // Account-bound reset: supersede in-flight requests and drop all list state.
  function reset() {
    roomRequest.current += 1;
    milestoneRequest.current += 1;
    viewRequest.current += 1;
    setPages([]);
    setProfile(null);
    setSelectedItem(null);
    setMilestones(null);
    setRoomId("");
    setRoomMessages(null);
  }

  return {
    workItems,
    nextPage,
    loadMore,
    workRows,
    profile,
    setProfile,
    selectedItem,
    setSelectedItem,
    milestones,
    setMilestones,
    roomId,
    setRoomId,
    roomMessages,
    setRoomMessages,
    loadView,
    refreshWorkList,
    refreshMilestones,
    loadRoomMessages,
    selectWorkItem,
    changeRoomId,
    reset,
  };
}

export type WorkList = ReturnType<typeof useWorkList>;
