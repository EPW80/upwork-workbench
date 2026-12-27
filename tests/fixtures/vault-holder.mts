// Test helper: create the vault lockfile directly and hold it briefly so a
// parent process can verify bounded waiting. Signals acquire/release through
// the WORKBENCH_GATE file.
import { open, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const dir = process.env.WORKBENCH_DATA_DIR!;
const gate = process.env.WORKBENCH_GATE!;
const holdMs = Number(process.env.WORKBENCH_HOLD_MS ?? "400");

const handle = await open(path.join(dir, "vault.lock"), "wx");
await handle.write(`holder:${Date.now()}`);
await handle.close();
await writeFile(gate, "acquired");
await new Promise((resolve) => setTimeout(resolve, holdMs));
await unlink(path.join(dir, "vault.lock"));
await writeFile(gate, "released");
