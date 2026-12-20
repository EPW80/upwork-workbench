import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";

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
  discovery?: OAuthDiscoveryState;
  selectedAccount?: SelectedAccount;
};

type EncryptedBlob = {
  iv: string;
  tag: string;
  data: string;
};

const DATA_DIR = path.join(process.cwd(), ".data");
const KEY_PATH = path.join(DATA_DIR, "vault.key");
const VAULT_PATH = path.join(DATA_DIR, "vault.bin");

async function ensureDir(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
}

async function loadKey(): Promise<Buffer> {
  await ensureDir();
  try {
    const existing = await readFile(KEY_PATH);
    if (existing.length === 32) return existing;
  } catch {
    // First run creates a local key.
  }
  const key = randomBytes(32);
  await writeFile(KEY_PATH, key, { mode: 0o600 });
  return key;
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
  try {
    const key = await loadKey();
    const raw = await readFile(VAULT_PATH, "utf8");
    const blob = JSON.parse(raw) as EncryptedBlob;
    return JSON.parse(decrypt(key, blob)) as VaultData;
  } catch {
    return { clients: {} };
  }
}

export async function writeVault(data: VaultData): Promise<void> {
  const key = await loadKey();
  const blob = encrypt(key, JSON.stringify(data));
  await writeFile(VAULT_PATH, JSON.stringify(blob), { mode: 0o600 });
}

export async function updateVault(
  mutator: (current: VaultData) => VaultData | void,
): Promise<VaultData> {
  const current = await readVault();
  const next = mutator(current) ?? current;
  await writeVault(next);
  return next;
}

export async function clearVaultSecrets(): Promise<void> {
  await writeVault({ clients: {} });
}
