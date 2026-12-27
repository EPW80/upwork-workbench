#!/usr/bin/env node
// Read-only smoke check for a running local workbench. Never writes to Upwork.
// Usage: npm run smoke   (set WORKBENCH_URL or PORT if not on 127.0.0.1:3000)

const base =
  process.env.WORKBENCH_URL ||
  `http://127.0.0.1:${process.env.PORT || 3000}`;

let failures = 0;

function check(label, ok, detail) {
  if (ok) {
    console.log(`ok   ${label}`);
  } else {
    failures += 1;
    console.error(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function getJson(path) {
  const response = await fetch(`${base}${path}`, {
    headers: { accept: "application/json" },
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (body === undefined) {
    throw new Error(`${path} returned ${response.status} with a non-JSON body`);
  }
  return { status: response.status, body };
}

async function main() {
  const draft = await getJson("/api/proposals/draft");
  check(
    "GET /api/proposals/draft reports drafting flags",
    draft.status === 200 &&
      typeof draft.body.drafting?.anthropic === "boolean" &&
      typeof draft.body.drafting?.openai === "boolean",
    `status ${draft.status}`,
  );

  const session = await getJson("/api/session");
  check(
    "GET /api/session reports a connection state",
    session.status === 200 && typeof session.body.connected === "boolean",
    `status ${session.status}`,
  );
  check("local vault is readable", !session.body.error, session.body.error);

  if (session.body.live && session.body.selectedAccount) {
    const jobs = await getJson("/api/jobs?mode=smart_search");
    check(
      "GET /api/jobs answers while signed in",
      jobs.status === 200 && typeof jobs.body.jobs === "object",
      `status ${jobs.status}`,
    );
  } else {
    console.log("skip signed-in checks (desk is signed out or not connected)");
  }

  console.log(
    failures === 0
      ? `\nsmoke passed against ${base}`
      : `\n${failures} smoke check(s) failed against ${base}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(
    `smoke failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  console.error("Is the desk running? Try: npm run dev");
  process.exit(1);
});
