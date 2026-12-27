import { test, expect } from "@playwright/test";
import { openDesk } from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("a short rate limit shows a countdown and retries the read once", async ({
  page,
}) => {
  let limited = true;
  let hits = 0;
  await page.route("**/api/jobs?**", async (route) => {
    hits += 1;
    if (limited) {
      limited = false;
      await route.fulfill({
        status: 429,
        json: {
          error: "Upwork rate limit reached. Wait, then try again.",
          retryAfterSeconds: 2,
        },
      });
    } else {
      await route.fallback();
    }
  });

  await page.getByRole("button", { name: "Best match" }).click();

  await expect(page.getByText(/Retrying in [12]s/)).toBeVisible();
  // The automatic retry goes through and the desk recovers on its own.
  await expect(page.getByText(/Retrying in/)).toBeHidden({ timeout: 8000 });
  await expect(page.locator(".error")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /A first job/ })).toBeVisible();
  expect(hits).toBe(2);
});

test("a long rate limit keeps the request manual", async ({ page }) => {
  let hits = 0;
  await page.route("**/api/jobs?**", async (route) => {
    hits += 1;
    await route.fulfill({
      status: 429,
      json: { error: "slow down", retryAfterSeconds: 120 },
    });
  });

  await page.getByRole("button", { name: "Best match" }).click();

  await expect(page.getByText(/Wait about 120s/)).toBeVisible();
  await page.waitForTimeout(1500);
  expect(hits).toBe(1);
  await expect(page.getByText(/Wait about 11[89]s/)).toBeVisible();
});

for (const limitedReads of [1, 3]) {
  test("the MCP fixture limits reads " + limitedReads + " time(s)", async ({ page, request }) => {
    const upstream = "http://127.0.0.1:3911";
    await request.post(upstream + "/__control", { data: { limitedReads } });
    const button = page.getByRole("button", { name: "Best match" });
    await button.click();
    await expect(page.getByText(/Retrying in 1s/)).toBeVisible();
    await expect(button).toBeDisabled();
    if (limitedReads > 1) await expect(page.getByText(/Wait about 1s/)).toBeVisible();
    await expect(button).toBeEnabled();
    expect((await (await request.get(upstream + "/__stats")).json()).jobReads).toBe(2);
    await expect(page.locator(".error")).toHaveCount(limitedReads > 1 ? 1 : 0);
  });
}

test("a rate-limited write waits for a human", async ({ page }) => {
  await page.getByRole("button", { name: /A first job/ }).click();
  await page.getByLabel(/I reviewed this job/).check();
  let calls = 0;
  await page.route("**/api/jobs", route => {
    calls++;
    return route.fulfill({ status: 429, json: { error: "wait", retryAfterSeconds: 1 } });
  });
  await page.getByRole("button", { name: "Save job" }).click();
  const notice = page.getByText(/Wait about 1s/);
  await expect(notice).toBeVisible();
  await expect(notice).toBeHidden();
  expect(calls).toBe(1);
});
