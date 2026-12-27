"use client";

import { useEffect } from "react";

// Next.js 16 error boundary props: { error, retry }. The component is not
// named `Error` so `instanceof Error` still refers to the built-in.
export default function WorkbenchError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Something went wrong.";

  return (
    <main className="connect">
      <section className="connect-card stack">
        <p className="fine">Local loopback desk · Upwork MCP</p>
        <h1>The workbench hit an error.</h1>
        <div className="error">{message}</div>
        <button className="solid" onClick={() => retry()}>
          Try again
        </button>
      </section>
    </main>
  );
}
