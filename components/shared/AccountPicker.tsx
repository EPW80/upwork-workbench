import type { SessionStatus } from "@/components/hooks/useWorkbenchSession";

type AccountPickerProps = {
  status: SessionStatus;
  error: string;
  busy: boolean;
  onChooseAccount: (orgUid: string) => void;
  onBack: () => void;
  onDisconnect: () => void;
};

export function AccountPicker({
  status,
  error,
  busy,
  onChooseAccount,
  onBack,
  onDisconnect,
}: AccountPickerProps) {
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
                onClick={() => onChooseAccount(account.orgUid)}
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
            <button className="ghost" disabled={busy} onClick={onBack}>
              Back to desk
            </button>
          ) : null}
          <button className="ghost" disabled={busy} onClick={onDisconnect}>
            Disconnect Upwork
          </button>
        </div>
      </section>
    </main>
  );
}
