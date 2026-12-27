import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

test("a new process redeems the original SDK authorization and connects", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "workbench-oauth-"));
  const leg = (...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "tests/fixtures/oauth-leg.mts", ...args],
      {
        timeout: 15000,
        env: {
          ...process.env,
          WORKBENCH_DATA_DIR: dir,
          WORKBENCH_TEST_MODE: "1",
          WORKBENCH_TEST_UPSTREAM_URL: "http://127.0.0.1:3911/mcp",
        },
      },
    );
  try {
    const [state, challenge] = JSON.parse((await leg("start")).stdout);
    expect(state).toBeTruthy();
    expect(challenge).toBeTruthy();
    await leg("finish", state, challenge);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
