import { describe, expect, it } from "vitest";
import { jobId, jobTitle } from "../lib/ui-jobs";

// Trimmed shape of a real find_jobs action=get response.
const detail = {
  can_apply: true,
  connects_cost: 20,
  data: {
    marketplaceJobPosting: {
      id: "2135553798407415971",
      content: { title: "Forward Deployed Engineer", description: "…" },
    },
  },
};

// Shape of a find_jobs search / smart_search row.
const searchRow = { id: "2135509208050969413", title: "Fractional AI & Systems Engineer" };

describe("job id and title extraction", () => {
  it("reads id and title from a search row", () => {
    expect(jobId(searchRow)).toBe("2135509208050969413");
    expect(jobTitle(searchRow)).toBe("Fractional AI & Systems Engineer");
  });

  it("reads id and title from a job detail response", () => {
    // Regression: these came back empty, so Draft, Create proposal preview
    // and Save job sent an empty job id after a job was opened.
    expect(jobId(detail)).toBe("2135553798407415971");
    expect(jobTitle(detail)).toBe("Forward Deployed Engineer");
  });

  it("still reads a legacy nested job object", () => {
    expect(jobId({ job: { ciphertext: "~02abc" } })).toBe("~02abc");
  });

  it("falls back cleanly when nothing is present", () => {
    expect(jobId({})).toBe("");
    expect(jobTitle({})).toBe("Untitled job");
  });
});
