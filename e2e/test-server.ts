import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createFakeUpwork } from "./fake-upwork";

async function main() {
  const fake = createFakeUpwork(3911);
  const temp = await mkdtemp(path.join(os.tmpdir(), "workbench-e2e-vault-"));
  let child: ChildProcess | undefined;
  let stopping = false;
  function stop() {
    stopping = true;
    child?.kill("SIGTERM");
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  try {
    await fake.listen();
    process.env.WORKBENCH_DATA_DIR = temp;
    const { updateVault } = await import("../lib/mcp/vault");
    await updateVault((vault) => {
      vault.tokens = {
        access_token: "local-test-token",
        token_type: "Bearer",
      } as never;
      vault.selectedAccount = {
        orgUid: "org_a",
        role: "TALENT",
        name: "Account A",
        roleLabel: "Freelancer",
      };
    });
    if (stopping) return;
    child = spawn(
      process.execPath,
      [
        path.join("node_modules", "next", "dist", "bin", "next"),
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        "3110",
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          PORT: "3110",
          ANTHROPIC_API_KEY: "",
          OPENAI_API_KEY: "",
          WORKBENCH_TEST_MODE: "1",
          WORKBENCH_TEST_UPSTREAM_URL: "http://127.0.0.1:3911/mcp",
        },
      },
    );
    const server = child;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.once("exit", (code) => {
        if (!stopping && code !== 0) process.exitCode = code ?? 1;
        resolve();
      });
    });
  } finally {
    await fake.close();
    await rm(temp, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
