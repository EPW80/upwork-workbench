import { test, expect } from "@playwright/test";
import { openDesk } from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("profile and proposals render nested fields with raw data collapsed", async ({ page }) => {
  await page.getByRole("button", { name: "Profile" }).click();
  const panel = page.locator(".panel");
  for (const text of ["Local Freelancer", "Engineer", "Local portfolio", "$55/hr", "TypeScript"]) {
    await expect(panel.getByText(text, { exact: false }).first()).toBeVisible();
  }
  await expect(panel.locator("pre")).toBeHidden();
  await page.getByRole("button", { name: "Proposals" }).click();
  await expect(page.getByRole("button", { name: /Local proposal Submitted/ })).toBeVisible();
  await expect(panel.getByText(/Bid: \$25\/hr/)).toBeVisible();
  await expect(panel.locator("details[open]")).toHaveCount(0);
  await panel.getByText("Raw list data").click();
  await expect(panel.locator("pre").first()).toContainText("vendorProposals");
});

for (const view of ["Proposals", "Invitations", "Offers"]) {
  test(view + " append one unique page and stop", async ({ page }) => {
    const name = view.toLowerCase();
    const item = name.slice(0, -1);
    await page.getByRole("button", { name: view, exact: true }).click();
    const more = page.getByRole("button", { name: "Load more " + name });
    await more.click();
    await expect(page.getByRole("button", { name: new RegExp("Second " + item) })).toBeVisible();
    await expect(page.locator(".job-item")).toHaveCount(2);
    await expect(more).toHaveCount(0);
    await page.getByRole("button", { name: "Matched jobs" }).click();
    await page.getByRole("button", { name: view, exact: true }).click();
    await expect(page.locator(".job-item")).toHaveCount(1);
    await expect(more).toBeVisible();
  });
}
