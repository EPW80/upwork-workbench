import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VaultError } from "../lib/errors";
import { clearVaultSecrets, readVault, updateVault } from "../lib/mcp/vault";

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
