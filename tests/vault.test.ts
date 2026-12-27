import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VaultError } from "../lib/errors";
import { clearVaultSecrets, readVault, updateVault } from "../lib/mcp/vault";

const execFileAsync = promisify(execFile);

let dir = "";
const originalDataDir = process.env.WORKBENCH_DATA_DIR;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "workbench-vault-"));
  process.env.WORKBENCH_DATA_DIR = dir;
});

afterEach(async () => {
  if (originalDataDir === undefined) delete process.env.WORKBENCH_DATA_DIR;
  else process.env.WORKBENCH_DATA_DIR = originalDataDir;
  await rm(dir, { recursive: true, force: true });
});

describe("local vault", () => {
  it("round-trips an encrypted vault and treats a missing vault as signed out", async () => {
    await expect(readVault()).resolves.toEqual({ clients: {} });
    // Reading a missing vault must not create a key on disk.
    await expect(readFile(path.join(dir, "vault.key"))).rejects.toThrow();

    await updateVault((vault) => {
      vault.lastIssuer = "issuer_1";
    });
    const stored = await readVault();
    expect(stored.lastIssuer).toBe("issuer_1");
    expect(stored.clients).toEqual({});
  });

  it.skipIf(process.platform === "win32")(
    "repairs existing directory/file permissions without replacing credentials",
    async () => {
      await updateVault((vault) => {
        vault.lastIssuer = "issuer_keep";
        vault.tokens = { access_token: "token_keep" } as never;
      });
      const key = await readFile(path.join(dir, "vault.key"));
      await chmod(dir, 0o755);
      await chmod(path.join(dir, "vault.key"), 0o644);
      await chmod(path.join(dir, "vault.bin"), 0o644);

      const stored = await readVault();
      expect(stored.lastIssuer).toBe("issuer_keep");
      expect(stored.tokens).toEqual({ access_token: "token_keep" });
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(path.join(dir, "vault.key"))).mode & 0o777).toBe(
        0o600,
      );
      expect((await stat(path.join(dir, "vault.bin"))).mode & 0o777).toBe(
        0o600,
      );
      expect(await readFile(path.join(dir, "vault.key"))).toEqual(key);
    },
  );

  it("does not lose fields when updates run at the same time", async () => {
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        updateVault((vault) => {
          vault.clients[`client_${index}`] = {
            client_id: `id_${index}`,
          } as never;
        }),
      ),
    );

    const stored = await readVault();
    expect(Object.keys(stored.clients)).toHaveLength(12);
  });
  it("does not manufacture a replacement key for an existing vault", async () => {
    await writeFile(path.join(dir, "vault.bin"), "existing");
    await expect(readVault()).rejects.toThrow(
      "key for the existing local vault is missing",
    );
    await expect(readFile(path.join(dir, "vault.key"))).rejects.toThrow();
  });

  it("reports a damaged vault instead of pretending to be signed out", async () => {
    await updateVault((vault) => {
      vault.lastIssuer = "issuer_1";
    });
    await writeFile(path.join(dir, "vault.bin"), "not-a-vault", "utf8");
    await expect(readVault()).rejects.toBeInstanceOf(VaultError);
  });

  it("refuses to overwrite a damaged key file", async () => {
    await updateVault((vault) => {
      vault.lastIssuer = "issuer_1";
    });
    await writeFile(path.join(dir, "vault.key"), Buffer.from("short"), {
      mode: 0o600,
    });

    await expect(readVault()).rejects.toBeInstanceOf(VaultError);
    const key = await readFile(path.join(dir, "vault.key"));
    expect(key.length).toBe(5);
  });

  it("clears secrets on disconnect", async () => {
    await updateVault((vault) => {
      vault.lastIssuer = "issuer_1";
    });
    await clearVaultSecrets();
    const stored = await readVault();
    expect(stored).toEqual({ clients: {} });
  });
});

describe("cross-process vault locking", () => {
  const isWin32 = process.platform === "win32";
  const itCrossProcess = isWin32 ? it.skip : it;

  function tsx(): string {
    return path.join("node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  }

  itCrossProcess(
    "two processes incrementing one vault lose no updates",
    async () => {
      const cycles = 10;
      const script = path.join("tests", "fixtures", "vault-counter.mts");
      const run = () =>
        execFileAsync(tsx(), [script, String(cycles)], {
          cwd: process.cwd(),
          env: { ...process.env, WORKBENCH_DATA_DIR: dir },
        }).then(({ stderr }) => {
          if (stderr) throw new Error(stderr);
        });
      await Promise.all([run(), run()]);

      const stored = (await readVault()) as { counter?: number };
      expect(stored.counter).toBe(cycles * 2);
    },
    20_000,
  );

  itCrossProcess("recovers a lock abandoned by a killed process", async () => {
    await updateVault((vault) => {
      vault.lastIssuer = "issuer_1";
    });
    // Simulate a crashed holder: a lock file nobody will release, old enough
    // to fall outside the staleness window.
    await writeFile(path.join(dir, "vault.lock"), "dead:0", "utf8");
    const past = new Date(Date.now() - 60_000);
    await utimes(path.join(dir, "vault.lock"), past, past);

    await updateVault((vault) => {
      vault.lastIssuer = "issuer_2";
    });
    await expect(readVault()).resolves.toMatchObject({ lastIssuer: "issuer_2" });
    await expect(stat(path.join(dir, "vault.lock"))).rejects.toThrow();
  });

  it("waits for a live lock held by another process", async () => {
    // A second process holds the lockfile for 400ms. This process must wait
    // for the release instead of failing or clobbering the holder.
    await updateVault((vault) => {
      vault.lastIssuer = "holder";
    });
    const gate = path.join(dir, "gate");
    const holder = execFileAsync(
      tsx(),
      [path.join("tests", "fixtures", "vault-holder.mts")],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          WORKBENCH_DATA_DIR: dir,
          WORKBENCH_GATE: gate,
          WORKBENCH_HOLD_MS: "400",
        },
      },
    );
    // Wait until the child actually holds the lock.
    for (let i = 0; i < 100; i += 1) {
      if (await stat(gate).then(() => true, () => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const started = Date.now();
    await updateVault((vault) => {
      vault.lastIssuer = "waiter";
    });

    expect(Date.now() - started).toBeGreaterThan(50);
    await expect(readVault()).resolves.toMatchObject({
      lastIssuer: "waiter",
    });
    await holder;
  }, 20_000);
});

describe("refresh ownership", () => {
  it("shares a rotation and skips the second exchange", async () => {
    const { WorkbenchOAuthProvider } = await import("../lib/mcp/oauth-provider");
    const before = await updateVault(v => {
      v.tokens = { access_token: "old", token_type: "Bearer" } as never;
    });
    let exchanges = 0;
    const rotate = () => {
      const provider = new WorkbenchOAuthProvider();
      return provider.refresh(before, async () => {
        exchanges++;
        await provider.saveTokens({ access_token: "new", token_type: "Bearer" } as never);
      });
    };
    await Promise.all([rotate(), rotate()]);
    expect(exchanges).toBe(1);
    expect((await readVault()).tokens?.access_token).toBe("new");
  });

  it.each(["disconnect", "switch"])("rejects a delayed rotation after %s", async action => {
    const { WorkbenchOAuthProvider } = await import("../lib/mcp/oauth-provider");
    const provider = new WorkbenchOAuthProvider();
    const before = await updateVault(v => {
      v.tokens = { access_token: "old", token_type: "Bearer" } as never;
    });
    await expect(provider.refresh(before, async () => {
      if (action === "disconnect") await clearVaultSecrets();
      else await updateVault(v => {
        v.selectedAccount = { orgUid: "other", name: "B", role: "TALENT", roleLabel: "Freelancer" };
      });
      await provider.saveTokens({ access_token: "late", token_type: "Bearer" } as never);
    })).rejects.toThrow("session changed");
    expect((await readVault()).tokens?.access_token).not.toBe("late");
  });
});
