import { test, expect } from "@playwright/test";
import { openDesk } from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("Refresh re-fetches the dashboard bypassing the cache", async ({
  page,
}) => {
  const asked = page.waitForRequest((request) =>
    request.url().includes("/api/dashboard?refresh=1"),
  );

  await page.getByRole("button", { name: "Refresh" }).click();

  await asked;
  await expect(page.locator(".error")).toHaveCount(0);
  // The Connects chip still renders after the fresh load.
  await expect(page.locator(".chip").filter({ hasText: /^Connects 12$/ })).toBeVisible();
});
