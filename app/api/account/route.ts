import { jsonError, jsonOk, readJson } from "@/lib/http";
import { refreshAccounts, selectAccount, sessionStatus } from "@/lib/mcp/session";

export async function GET() {
  try {
    const accounts = await refreshAccounts();
    return jsonOk({ accounts, status: await sessionStatus() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{ orgUid?: string }>(request);
    if (!body.orgUid) {
      return jsonError(new Error("Choose an account."), "Choose an account.");
    }
    const account = await selectAccount(body.orgUid);
    return jsonOk({
      account: {
        name: account.name,
        roleLabel: account.roleLabel,
        role: account.role,
        orgUid: account.orgUid,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
