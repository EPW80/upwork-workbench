import { test, expect } from "@playwright/test";
import {
  checkProposalConfirmation,
  control,
  openDesk,
  prepareProposal,
} from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("duplicate confirmation produces one upstream confirmation and one conflict", async ({
  page,
  request,
}) => {
  await prepareProposal(page);
  await control(request, { delayConfirm: true });
  const previewId = (
    await (await request.get("http://127.0.0.1:3911/__stats")).json()
  ).lastPreviewId as string;
  const statuses = await page.evaluate(async (id) => {
    const confirm = () =>
      fetch("/api/proposals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          intent: "confirm",
          accountId: "org_a",
          previewId: id,
          type: "proposal",
          confirmed: true,
        }),
      }).then((response) => response.status);
    return Promise.all([confirm(), confirm()]);
  }, previewId);
  expect(statuses.sort()).toEqual([200, 409]);
  const stats = await (
    await request.get("http://127.0.0.1:3911/__stats")
  ).json();
  expect(stats.confirmCalls).toBe(1);
});

test("a definitive rejection allows a fresh manual confirmation", async ({
  page,
  request,
}) => {
  await prepareProposal(page);
  await control(request, { confirmation: "reject-once" });
  await checkProposalConfirmation(page);
  await page.getByRole("button", { name: "Confirm submit" }).click();
  await expect(page.getByText("Definitive local rejection")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Preview", exact: true }),
  ).toBeVisible();
  await checkProposalConfirmation(page);
  await page.getByRole("button", { name: "Confirm submit" }).click();
  await expect(
    page.getByRole("heading", { name: "Submitted", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Proposal submitted.", { exact: true }),
  ).toBeVisible();
});

test("uncertain submission blocks reconfirmation until Upwork is checked", async ({
  page,
  request,
}) => {
  await prepareProposal(page);
  await control(request, { confirmation: "disconnect-once" });
  await checkProposalConfirmation(page);
  await page.getByRole("button", { name: "Confirm submit" }).click();
  await expect(
    page.getByRole("heading", { name: "Submission needs verification" }),
  ).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Upwork" }),
  ).toContainText("Upwork did not confirm whether this action completed");
  await expect(
    page.getByRole("button", { name: "Confirm submit" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Verify this action on Upwork" }),
  ).toHaveAttribute("href", /^https:\/\/www\.upwork\.com\//);
  await expect(
    page.getByRole("button", { name: "Create proposal preview" }),
  ).toBeDisabled();
  await page
    .getByLabel("I checked Upwork and need to create a replacement preview.")
    .check();
  await page
    .getByLabel("I reviewed this draft and want Upwork to create a preview.")
    .check();
  await page.getByRole("button", { name: "Create proposal preview" }).click();
  await expect(
    page.getByRole("heading", { name: "Preview", exact: true }),
  ).toBeVisible();
  const stats = await (
    await request.get("http://127.0.0.1:3911/__stats")
  ).json();
  expect(stats.confirmCalls).toBe(1);
});

test("initial search cursor loads more results and deduplicates appended jobs", async ({
  page,
}) => {
  await expect(
    page.getByRole("button", { name: "Load more jobs" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /A duplicate job/ }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Load more jobs" }).click();
  await expect(
    page.getByRole("button", { name: /A second job/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /A duplicate job/ }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Load more jobs" }),
  ).toHaveCount(0);
});
