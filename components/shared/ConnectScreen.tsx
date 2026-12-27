type ConnectScreenProps = {
  justConnected?: boolean;
  error: string;
  busy: boolean;
  onConnect: () => void;
};

export function ConnectScreen({
  justConnected,
  error,
  busy,
  onConnect,
}: ConnectScreenProps) {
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
        <button className="solid" onClick={onConnect} disabled={busy}>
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
