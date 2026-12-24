import { expect, type APIRequestContext, type Page } from "@playwright/test";

export async function openDesk(page: Page, request: APIRequestContext) {
  await request.post("http://127.0.0.1:3911/__control", {
    data: { action: "reset" },
  });
  await page.goto("/");
  if (
    await page
      .getByRole("button", { name: "Connect Upwork", exact: true })
      .isVisible()
  ) {
    await page
      .getByRole("button", { name: "Connect Upwork", exact: true })
      .click();
  }
  if (
    await page
      .getByRole("heading", { name: "Choose a freelancer account" })
      .isVisible()
  ) {
    await page.getByRole("button", { name: /Account A · Freelancer/ }).click();
  } else if ((await page.locator(".brand").innerText()).includes("Account B")) {
    await page.getByRole("button", { name: "Switch account" }).click();
    await page.getByRole("button", { name: /Account A · Freelancer/ }).click();
  }
  await expect(page.getByRole("button", { name: /A first job/ })).toBeVisible();
}

export async function prepareProposal(
  page: Page,
  text = "A reviewed proposal letter",
) {
  await page.getByRole("button", { name: /A first job/ }).click();
  await expect(
    page.getByRole("heading", { name: "Detailed local job" }),
  ).toBeVisible();
  await page.getByLabel("Cover letter", { exact: true }).fill(text);
  await page.getByLabel("Bid amount", { exact: true }).fill("25");
  await page
    .getByLabel("I reviewed this draft and want Upwork to create a preview.")
    .check();
  await page.getByRole("button", { name: "Create proposal preview" }).click();
  await expect(
    page.getByRole("heading", { name: "Preview", exact: true }),
  ).toBeVisible();
}

export async function checkProposalConfirmation(page: Page) {
  await page
    .getByLabel(/I reviewed the preview, Connects cost, and bid/)
    .check();
}

export async function control(
  request: APIRequestContext,
  data: {
    confirmation?: "ok" | "reject-once" | "disconnect-once";
    delayConfirm?: boolean;
  },
) {
  await request.post("http://127.0.0.1:3911/__control", { data });
}
