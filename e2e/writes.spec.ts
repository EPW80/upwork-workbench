import { test, expect } from "@playwright/test";
import {
  checkProposalConfirmation,
  openDesk,
  prepareProposal,
} from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("successful writes show valid finalization links for proposal, save, and message", async ({
  page,
}) => {
  await prepareProposal(page);
  await checkProposalConfirmation(page);
  await page.getByRole("button", { name: "Confirm submit" }).click();
  await expect(
    page.getByRole("heading", { name: "Submitted", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm submit" }),
  ).toHaveCount(0);

  await page
    .getByLabel("I reviewed this job and want to save it to Upwork.")
    .check();
  await page.getByRole("button", { name: "Save job", exact: true }).click();
  await expect(
    page.getByText("Job saved to your Upwork saved jobs."),
  ).toBeVisible();
  await expect(
    page
      .getByRole("link", { name: "Finish this action on upwork.com" })
      .first(),
  ).toHaveAttribute("href", /^https:\/\/.*\.upwork\.com\//);

  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.getByRole("button", { name: /Room one/ }).click();
  await page
    .getByLabel("Message", { exact: true })
    .fill("Local simulated message");
  await page.getByLabel("I reviewed this message and want to send it.").check();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Message sent.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("");
  await expect(
    page.getByLabel("I reviewed this message and want to send it."),
  ).not.toBeChecked();
  await expect(
    page.getByRole("link", { name: "Finish this action on upwork.com" }),
  ).toHaveAttribute("href", "https://www.upwork.com/messages");
});

test("disconnect and reconnect retain neither previous account data nor approvals", async ({
  page,
}) => {
  await page.getByRole("button", { name: /A first job/ }).click();
  await page
    .getByLabel("Cover letter", { exact: true })
    .fill("Must not survive disconnect");
  await page
    .getByLabel("I reviewed this draft and want Upwork to create a preview.")
    .check();
  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Connect Upwork", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Must not survive disconnect")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Connect Upwork", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Choose a freelancer account" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Account A · Freelancer/ }).click();
  await expect(page.getByRole("button", { name: /A first job/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Select a job" }),
  ).toBeVisible();
  await expect(page.getByLabel("Cover letter", { exact: true })).toHaveCount(0);
});

for (const [view, item, action] of [
  ["Offers", "Local offer", "accept"],
  ["Invitations", "Local invitation", "Preview decline"],
  ["Contracts", "Local contract", "Preview milestone submit"],
]) {
  test(`${view} use the same review, confirmation and finalization flow`, async ({
    page,
  }) => {
    await page.getByRole("button", { name: view, exact: true }).click();
    await page.getByRole("button", { name: new RegExp(item) }).click();
    const button = page
      .getByRole("button", { name: action, exact: true })
      .first();
    await expect(button).toBeDisabled();
    await page
      .getByRole("checkbox", { name: /I reviewed this/ })
      .first()
      .check();
    await button.click();
    await page
      .getByLabel("I reviewed the preview and want to confirm it.")
      .check();
    await page.getByRole("button", { name: "Confirm preview" }).click();
    await expect(
      page.getByRole("heading", { name: "Confirmed", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Confirm preview" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Finish this action on upwork.com" }),
    ).toHaveAttribute("href", /^https:\/\/www\.upwork\.com\//);
  });
}
