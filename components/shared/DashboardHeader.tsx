import type { SessionStatus } from "@/components/hooks/useWorkbenchSession";

type DashboardHeaderProps = {
  status: SessionStatus;
  connects: string | number | undefined;
  busy: boolean;
  rateLimited: boolean;
  onRefresh: () => void;
  onSwitchAccount: () => void;
  onDisconnect: () => void;
};

export function DashboardHeader({
  status,
  connects,
  busy,
  rateLimited,
  onRefresh,
  onSwitchAccount,
  onDisconnect,
}: DashboardHeaderProps) {
  const talentAccounts = status.accounts.filter(
    (account) => account.role === "TALENT" || account.role === "FL_AGENCY",
  );
  return (
    <header className="topbar">
      <div className="brand">
        <strong>Upwork Workbench</strong>
        <span>
          {status.selectedAccount?.name} · {status.selectedAccount?.roleLabel}
        </span>
      </div>
      <div className="top-actions">
        <span className="chip">Connects {connects ?? "—"}</span>
        <button className="ghost" disabled={busy} onClick={onRefresh}>
          Refresh
        </button>
        <span className="chip">{status.mode ?? "mcp"} mode</span>
        <span className="chip">MCP /api/mcp</span>
        {talentAccounts.length > 1 ? (
          <button className="ghost" disabled={busy && !rateLimited} onClick={onSwitchAccount}>
            Switch account
          </button>
        ) : null}
        <button className="ghost" disabled={busy && !rateLimited} onClick={onDisconnect}>
          Disconnect
        </button>
      </div>
    </header>
  );
}
