import { connection } from "next/server";
import { Suspense } from "react";
import { Workbench, type SessionStatus } from "@/components/Workbench";
import { ensureAccountsSafe } from "@/lib/api-session";
import { jobCursor, jobRows } from "@/lib/ui-jobs";
import { getDashboard, searchJobs } from "@/lib/mcp/upwork";

async function WorkbenchLoader({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string; connected?: string }>;
}) {
  // Never initialize a shared MCP transport from a speculative prerender.
  await connection();
  const params = await searchParams;
  const status = (await ensureAccountsSafe()) as SessionStatus;
  let dashboard: unknown = null;
  let jobs: Record<string, unknown>[] = [];
  let nextCursor = "";
  let deskError = "";

  if (status.live && status.selectedAccount) {
    try {
      const [dash, jobPayload] = await Promise.all([
        getDashboard(),
        searchJobs({ mode: "smart_search" }),
      ]);
      dashboard = dash.dashboard;
      jobs = jobRows(jobPayload);
      nextCursor = jobCursor(jobPayload);
    } catch (error) {
      deskError =
        error instanceof Error ? error.message : "Could not load the desk";
    }
  }

  return (
    <Workbench
      authError={params.auth_error || deskError || status.error}
      justConnected={params.connected === "1"}
      initialStatus={status}
      initialDashboard={dashboard}
      initialJobs={jobs}
      initialNextCursor={nextCursor}
    />
  );
}

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string; connected?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="connect">
          <section className="connect-card stack">
            <p className="fine">Local loopback desk · Upwork MCP</p>
            <h1>Opening the workbench…</h1>
          </section>
        </main>
      }
    >
      <WorkbenchLoader searchParams={searchParams} />
    </Suspense>
  );
}
