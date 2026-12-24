import { jsonError, jsonOk } from "@/lib/http";
import { accountSelectionSchema, validatedJson } from "@/lib/validation";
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
    const body = await validatedJson(request, accountSelectionSchema);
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
