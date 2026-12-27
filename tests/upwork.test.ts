import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cacheClear } from "../lib/mcp/cache";
import { DeliveryUncertainError, ValidationError } from "../lib/errors";
import { ConfirmationRequiredError } from "../lib/security/confirm-gate";

const mocks = vi.hoisted(() => ({
  callUpwork: vi.fn(),
  sessionStatus: vi.fn(),
  refreshAccounts: vi.fn(),
  ledger: {
    remember: vi.fn(),
    reserve: vi.fn(),
    restorePending: vi.fn(),
    markConfirmed: vi.fn(),
    markUnknown: vi.fn(),
    checkReplacement: vi.fn(),
    peek: vi.fn(),
    clear: vi.fn(),
  },
}));

vi.mock("@/lib/mcp/session", () => ({
  callUpwork: mocks.callUpwork,
  sessionStatus: mocks.sessionStatus,
  refreshAccounts: mocks.refreshAccounts,
  previewLedger: () => mocks.ledger,
}));

import {
  confirmPendingPreview,
  getDashboard,
  getProfileBundle,
  respondToInvitation,
  respondToOffer,
  saveJob,
} from "../lib/mcp/upwork";

beforeEach(() => {
  vi.clearAllMocks();
  cacheClear();
  mocks.sessionStatus.mockResolvedValue({
    live: true,
    connected: true,
    selectedAccount: {
      orgUid: "org_a",
      role: "TALENT",
      name: "A",
      roleLabel: "Freelancer",
    },
  });
});

afterEach(() => {
  cacheClear();
});

describe("account-scoped cache", () => {
  it("does not serve the previous account's cached dashboard", async () => {
    mocks.callUpwork.mockResolvedValue({ data: { connects: 1 } });
    await getDashboard();
    await getDashboard();
    expect(mocks.callUpwork).toHaveBeenCalledTimes(1);

    mocks.sessionStatus.mockResolvedValue({
      live: true,
      connected: true,
      selectedAccount: {
        orgUid: "org_b",
        role: "TALENT",
        name: "B",
        roleLabel: "Freelancer",
      },
    });
    mocks.callUpwork.mockResolvedValue({ data: { connects: 9 } });

    const switched = await getDashboard();
    expect(switched.dashboard).toEqual({ connects: 9 });
    expect(mocks.callUpwork).toHaveBeenCalledTimes(2);
  });
});

describe("preview confirmation lifecycle", () => {
  const input = {
    previewId: "p1",
    type: "proposal",
    confirmed: true,
    accountId: "org_a",
  };

  it("restores a pending preview after an explicit Upwork rejection", async () => {
    mocks.callUpwork.mockRejectedValueOnce(new ValidationError("rejected"));
    await expect(confirmPendingPreview(input)).rejects.toThrow("rejected");
    expect(mocks.ledger.reserve).toHaveBeenCalledWith(
      "p1",
      "proposal",
      "org_a",
      true,
    );
    expect(mocks.ledger.restorePending).toHaveBeenCalledWith("p1");
    expect(mocks.ledger.markUnknown).not.toHaveBeenCalled();

    mocks.callUpwork.mockResolvedValueOnce({ data: { ok: true } });
    await expect(confirmPendingPreview(input)).resolves.toEqual({ ok: true });
    expect(mocks.ledger.markConfirmed).toHaveBeenCalledWith("p1");
  });

  it("marks a dispatched transport failure unknown and never retries it", async () => {
    mocks.callUpwork.mockRejectedValueOnce(new DeliveryUncertainError());
    await expect(confirmPendingPreview(input)).rejects.toBeInstanceOf(
      DeliveryUncertainError,
    );
    expect(mocks.ledger.markUnknown).toHaveBeenCalledWith("p1");
    expect(mocks.ledger.restorePending).not.toHaveBeenCalled();
    expect(mocks.callUpwork).toHaveBeenCalledTimes(1);
  });

  it("rejects an account-mismatched write before contacting Upwork", async () => {
    await expect(
      saveJob("job_1", true, "org_b"),
    ).rejects.toThrow("selected Upwork account changed");
    expect(mocks.callUpwork).not.toHaveBeenCalled();
  });
});

describe("write validation", () => {
  it("requires explicit confirmation and a job id before saving", async () => {
    await expect(saveJob("job_1", false)).rejects.toBeInstanceOf(
      ConfirmationRequiredError,
    );
    await expect(saveJob("   ", true)).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.callUpwork).not.toHaveBeenCalled();
  });

  it("rejects an offer action outside the allowlist", async () => {
    await expect(
      respondToOffer({ offerId: "o1", action: "accept_everything", confirmed: true }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.callUpwork).not.toHaveBeenCalled();
  });

  it("rejects a non-positive invitation bid", async () => {
    await expect(
      respondToInvitation({
        invitationId: "i1",
        action: "accept_invitation",
        chargedAmount: -5,
        confirmed: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(mocks.callUpwork).not.toHaveBeenCalled();
  });
});

describe("profile bundle resilience", () => {
  it("keeps partial profile data when one sub-call fails", async () => {
    mocks.callUpwork.mockImplementation(
      (tool: string, args?: Record<string, unknown>) => {
        if (tool === "get_profile" && args?.action === "get") {
          return Promise.resolve({ data: { title: "Engineer" } });
        }
        if (tool === "get_profile" && args?.action === "list_highlights") {
          return Promise.resolve({ data: [] });
        }
        if (tool === "get_profile" && args?.action === "connects_balance") {
          return Promise.resolve({ data: { connects: 7 } });
        }
        return Promise.reject(new Error("financials unavailable"));
      },
    );

    const bundle = await getProfileBundle();
    expect(bundle.profile).toEqual({ title: "Engineer" });
    expect(bundle.connects).toEqual({ connects: 7 });
    expect(bundle.financials).toBeNull();
    expect(bundle.warnings).toBeTruthy();

    // Cached for the same account.
    const calls = mocks.callUpwork.mock.calls.length;
    await getProfileBundle();
    expect(mocks.callUpwork.mock.calls.length).toBe(calls);
  });
});
