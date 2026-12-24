import { test, expect } from "@playwright/test";
import { openDesk, prepareProposal } from "./helpers";

test.beforeEach(async ({ page, request }) => openDesk(page, request));

test("switching account clears a reviewed selected job and all approvals", async ({
  page,
}) => {
  await page.getByRole("button", { name: /A first job/ }).click();
  await page
    .getByRole("textbox", { name: "Cover letter", exact: true })
    .fill("Private A draft");
  await page
    .getByLabel("I reviewed this draft and want Upwork to create a preview.")
    .check();
  await page
    .getByLabel("I reviewed this job and want to save it to Upwork.")
    .check();
  await expect(page.getByRole("button", { name: "Save job" })).toBeEnabled();
  await page.getByRole("button", { name: "Switch account" }).click();
  await page.getByRole("button", { name: /Account B · Freelancer/ }).click();
  await expect(page.locator(".brand")).toContainText("Account B");
  await expect(page.getByRole("button", { name: /B first job/ })).toBeVisible();
  await expect(page.getByText("Private A draft")).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Cover letter", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Select a job" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /B first job/ }).click();
  await expect(page.getByRole("button", { name: "Save job" })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Cover letter" })).toHaveValue(
    "",
  );
});

test("changing a message recipient clears history and requires fresh approval", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.getByRole("button", { name: /Room one/ }).click();
  await expect(page.getByText("History for room_1")).toBeVisible();
  await page.getByLabel("Message", { exact: true }).fill("Reviewed message");
  const review = page.getByLabel(
    "I reviewed this message and want to send it.",
  );
  await review.check();
  await page.getByLabel("Room id", { exact: true }).fill("room_2");
  await expect(review).not.toBeChecked();
  await expect(page.getByText("History for room_1")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeDisabled();
  await page.getByLabel("Room id", { exact: true }).press("Enter");
  await expect(page.getByText("History for room_2")).toBeVisible();
});

test("each milestone has independent review state and note edits revoke only its own approval", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Contracts", exact: true }).click();
  await page.getByRole("button", { name: /Local contract/ }).click();
  const reviews = page.getByLabel("I reviewed this milestone submission.");
  const buttons = page.getByRole("button", {
    name: "Preview milestone submit",
  });
  await expect(reviews).toHaveCount(2);
  await reviews.nth(0).check();
  await expect(reviews.nth(1)).not.toBeChecked();
  await expect(buttons.nth(0)).toBeEnabled();
  await expect(buttons.nth(1)).toBeDisabled();
  await page.getByLabel("Submission note").nth(0).fill("Changed after review");
  await expect(reviews.nth(0)).not.toBeChecked();
  await expect(reviews.nth(1)).not.toBeChecked();
});

test("editing a proposal invalidates its displayed preview and approval", async ({
  page,
}) => {
  await prepareProposal(page);
  await expect(
    page.getByRole("heading", { name: "Preview", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Cover letter", exact: true })
    .fill("Edited proposal");
  await expect(
    page.getByRole("heading", { name: "Preview", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Confirm submit" }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel(
      "I reviewed this draft and want Upwork to create a preview.",
    ),
  ).not.toBeChecked();
});

test("late room history cannot overwrite a new room or appear after an account switch", async ({
  page,
}) => {
  const delayed = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route("**/api/work?view=messages&roomId=room_1", async (route) => {
    started.resolve();
    await delayed.promise;
    await route.fulfill({
      json: { items: [{ text: "Delayed Account A history" }] },
    });
  });
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.getByRole("button", { name: /Room one/ }).click();
  await started.promise;
  await page.getByRole("button", { name: /Room two/ }).click();
  await expect(page.getByText("History for room_2")).toBeVisible();
  await page.getByRole("button", { name: "Switch account" }).click();
  await page.getByRole("button", { name: /Account B · Freelancer/ }).click();
  await expect(page.getByRole("button", { name: /B first job/ })).toBeVisible();
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.getByRole("button", { name: /Room two/ }).click();
  await expect(page.getByText("History for room_2")).toBeVisible();
  const received = page.waitForResponse((res) =>
    res.url().endsWith("roomId=room_1"),
  );
  delayed.resolve();
  await (await received).finished();
  await expect(page.getByText("History for room_2")).toBeVisible();
  await expect(page.getByText("Delayed Account A history")).toHaveCount(0);
});

test("pagination keeps the submitted query when the input changes", async ({
  page,
}) => {
  const query = page.getByPlaceholder("Search jobs");
  await query.fill("typescript");
  await query.press("Enter");
  await expect(
    page.getByRole("button", { name: "Load more jobs" }),
  ).toBeEnabled();
  await query.fill("unsubmitted");
  const next = page.waitForRequest((req) =>
    req.url().includes("cursor=page_2"),
  );
  await page.getByRole("button", { name: "Load more jobs" }).click();
  const url = new URL((await next).url());
  expect(url.searchParams.get("mode")).toBe("search");
  expect(url.searchParams.get("q")).toBe("typescript");
});

test("session expiration discards reviewed selections and private drafts", async ({
  page,
}) => {
  await prepareProposal(page);
  await page.route("**/api/profile", (route) =>
    route.fulfill({ status: 401, json: { error: "Session expired" } }),
  );
  await page.getByRole("button", { name: "Profile" }).click();
  await expect(
    page.getByRole("button", { name: "Connect Upwork" }),
  ).toBeVisible();
  await expect(page.getByText("Session expired")).toBeVisible();
  await page.getByRole("button", { name: "Connect Upwork" }).click();
  await page.getByRole("button", { name: /A first job/ }).click();
  await expect(page.getByRole("textbox", { name: "Cover letter" })).toHaveValue(
    "",
  );
  await expect(
    page.getByRole("button", { name: "Confirm submit" }),
  ).toHaveCount(0);
});
