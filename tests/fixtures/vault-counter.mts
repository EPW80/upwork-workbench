// Test helper: run N read-modify-write cycles against the vault in
// WORKBENCH_DATA_DIR. Spawned by tests/vault.test.ts as a separate process
// to exercise the cross-process lockfile.
import { updateVault } from "../../lib/mcp/vault";

const cycles = Number(process.argv[2] ?? "10");

for (let i = 0; i < cycles; i += 1) {
  await updateVault((vault) => {
    const previous = (vault as { counter?: number }).counter ?? 0;
    (vault as { counter?: number }).counter = previous + 1;
  });
}
