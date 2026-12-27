import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  chmod,
  lstat,
  link,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type {
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { VaultError } from "@/lib/errors";

export type SelectedAccount = {
  orgUid: string;
  role: string;
  name: string;
  roleLabel: string;
};

export type VaultData = {
  clients: Record<string, StoredOAuthClientInformation>;
  tokens?: StoredOAuthTokens;
  lastIssuer?: string;
  codeVerifier?: string;
  oauthState?: string;
  redeeming?: string;
  discovery?: OAuthDiscoveryState;
  selectedAccount?: SelectedAccount;
  // One pending OAuth flow: the state Upwork must echo back and the moment
  // Connect started. Written by startOAuth, consumed once by finishOAuth.
  pendingAuth?: { state: string; startedAt: number };
};

type EncryptedBlob = {
  iv: string;
  tag: string;
  data: string;
};

// WORKBENCH_DATA_DIR exists so tests can point the vault at a temp directory.
// Normal runs use .data/ in the repo root, as before.
function dataDir(): string {
  return process.env.WORKBENCH_DATA_DIR || path.join(process.cwd(), ".data");
}

function keyPath(): string {
  return path.join(dataDir(), "vault.key");
}

function vaultPath(): string {
  return path.join(dataDir(), "vault.bin");
}

function errno(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

async function privatePath(target: string, mode: number): Promise<void> {
  if (process.platform === "win32") return;
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink())
      throw new VaultError("The vault must use dedicated local paths.");
    if ((info.mode & 0o7777) !== mode) await chmod(target, mode);
  } catch (error) {
    if (errno(error) === "ENOENT") return;
    if (error instanceof VaultError) throw error;
    throw new VaultError(
      "Could not secure the local vault. Check its permissions.",
    );
  }
}

async function ensureDir(): Promise<void> {
  await mkdir(dataDir(), { recursive: true, mode: 0o700 });
  await privatePath(dataDir(), 0o700);
}

async function loadKey(create = false): Promise<Buffer> {
  await ensureDir();
  try {
    const existing = await readFile(keyPath());
    await privatePath(keyPath(), 0o600);
    if (existing.length === 32) return existing;
    // Never overwrite a damaged key: that would make the existing vault
    // permanently undecryptable without telling anyone.
    throw new VaultError(
      "The local vault key is damaged. Move .data/ aside and sign in again.",
    );
  } catch (error) {
    if (error instanceof VaultError) throw error;
    if (errno(error) !== "ENOENT") {
      throw new VaultError(
        "The local vault key could not be read. Check .data/ permissions.",
      );
    }
  }

  if (!create)
    throw new VaultError("The key for the existing local vault is missing.");
  const key = randomBytes(32);
  try {
    await writeFile(keyPath(), key, { mode: 0o600, flag: "wx" });
    await privatePath(keyPath(), 0o600);
    return key;
  } catch (error) {
    // Another request created the key first; use theirs.
    if (errno(error) === "EEXIST") {
      const created = await readFile(keyPath());
      if (created.length === 32) return created;
    }
    throw new VaultError("The local vault key could not be created.");
  }
}

function encrypt(key: Buffer, plaintext: string): EncryptedBlob {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: encrypted.toString("base64"),
  };
}

function decrypt(key: Buffer, blob: EncryptedBlob): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(blob.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(blob.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(blob.data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export async function readVault(): Promise<VaultData> {
  let raw: string;
  await privatePath(dataDir(), 0o700);
  await privatePath(vaultPath(), 0o600);
  await privatePath(keyPath(), 0o600);
  try {
    raw = await readFile(vaultPath(), "utf8");
  } catch (error) {
    // No vault yet is a normal signed-out state.
    if (errno(error) === "ENOENT") return { clients: {} };
    throw new VaultError(
      "The local vault could not be read. Check .data/ permissions.",
    );
  }

  const key = await loadKey();
  try {
    const blob = JSON.parse(raw) as EncryptedBlob;
    return JSON.parse(decrypt(key, blob)) as VaultData;
  } catch {
    throw new VaultError(
      "The local vault is damaged. Move .data/ aside and sign in again.",
    );
  }
}

async function writeVault(data: VaultData): Promise<void> {
  const key = await loadKey(true);
  const blob = encrypt(key, JSON.stringify(data));
  const target = vaultPath();
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, JSON.stringify(blob), { mode: 0o600 });
  // Rename is atomic on the same filesystem, so a crash cannot leave a
  // half-written vault behind.
  await rename(temporary, target);
  await privatePath(target, 0o600);
}

const globalVault = globalThis as typeof globalThis & {
  __upworkWorkbenchVaultQueue?: Promise<unknown>;
};

// Only a dead owner can lose its lock. A slow refresh may legitimately
// outlive the wait budget of a second caller.
async function recoverLock(target: string) {
  const info = await lstat(target);
  const owner = await readFile(target, "utf8");
  const pid = Number(owner.split(":")[0]);
  if (Number.isSafeInteger(pid) && pid > 0) {
    try {
      process.kill(pid, 0);
      return;
    } catch (error) {
      if (errno(error) !== "ESRCH") return;
    }
  } else if (Date.now() - info.mtimeMs < 30_000) {
    return;
  }
  // Elect one reaper per abandoned inode. A concurrent waiter must never
  // unlink the successor that acquired the path after our initial read.
  const guard = target + ".reap." + info.ino;
  await link(target, guard);
  try {
    if ((await lstat(guard)).ino === info.ino &&
        (await readFile(target, "utf8")) === owner) await unlink(target);
  } finally {
    await unlink(guard);
  }
}

async function withFileLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  await ensureDir();
  const target = name === "vault.lock" ? path.join(dataDir(), "vault.lock") : path.join(dataDir(), "refresh.lock");
  const owner = process.pid + ":" + randomBytes(16).toString("hex");
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await writeFile(target, owner, { flag: "wx", mode: 0o600 });
      break;
    } catch (error) {
      if (errno(error) !== "EEXIST") throw new VaultError("Could not lock the local vault.");
    }
    if (Date.now() >= deadline) throw new VaultError("The local vault is busy. Try again.");
    try {
      await recoverLock(target);
    } catch (error) {
      if (!["ENOENT", "EEXIST"].includes(errno(error) ?? "")) {
        throw new VaultError("Could not recover the local vault lock.");
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  try {
    return await work();
  } finally {
    if (await readFile(target, "utf8").catch(() => "") === owner) await unlink(target);
  }
}

function withVaultLock<T>(work: () => Promise<T>) {
  return withFileLock("vault.lock", work);
}

export function withRefreshLock<T>(work: () => Promise<T>) {
  return withFileLock("refresh.lock", work);
}

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const previous = globalVault.__upworkWorkbenchVaultQueue ?? Promise.resolve();
  const next = previous.then(work, work);
  globalVault.__upworkWorkbenchVaultQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function updateVault(
  mutator: (current: VaultData) => VaultData | void,
): Promise<VaultData> {
  // Serialize read-modify-write cycles so token refreshes and OAuth state
  // updates cannot overwrite each other. The in-process queue orders this
  // process; the lockfile orders every process sharing the vault directory,
  // and the mutator always runs against the freshest on-disk state.
  return enqueue(() =>
    withVaultLock(async () => {
      const current = await readVault();
      const next = mutator(current) ?? current;
      await writeVault(next);
      return next;
    }),
  );
}

export async function clearVaultSecrets(): Promise<void> {
  await enqueue(() =>
    withVaultLock(() => writeVault({ clients: {} })),
  );
}
