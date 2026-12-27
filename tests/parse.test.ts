import { describe, expect, it } from "vitest";
import { extractPreview } from "../lib/mcp/parse";
import { jobCursor } from "../lib/ui-jobs";

describe("preview extraction", () => {
  it("reads a flat preview payload", () => {
    expect(
      extractPreview({
        preview_id: "prev_1",
        type: "proposal",
        finalize_url: "https://www.upwork.com/x",
      }),
    ).toEqual({
      previewId: "prev_1",
      type: "proposal",
      finalizeUrl: "https://www.upwork.com/x",
    });
  });

  it("reads a preview nested under data.preview", () => {
    expect(
      extractPreview({
        data: { preview: { id: "prev_2", type: "offer" } },
      }),
    ).toEqual({ previewId: "prev_2", type: "offer" });
  });

  it("reads a top-level preview object", () => {
    expect(
      extractPreview({ preview: { id: "prev_3", preview_type: "invitation" } }),
    ).toEqual({ previewId: "prev_3", type: "invitation" });
  });

  it("does not treat a bare id as a preview id without a preview type", () => {
    // Regression guard: a job id must never be remembered as a preview id.
    expect(extractPreview({ id: "2135553798407415971" })).toEqual({});
  });

  it("keeps a legacy flat id when the payload also names a preview type", () => {
    expect(extractPreview({ id: "prev_4", type: "proposal" })).toEqual({
      previewId: "prev_4",
      type: "proposal",
    });
  });

  it("rejects unrelated types and never lets a nested id override an explicit preview id", () => {
    expect(extractPreview({ id: "job_4", type: "hourly" })).toEqual({});
    expect(extractPreview({ type: "proposal", data: { id: "job_4" } })).toEqual(
      {},
    );
    expect(
      extractPreview({
        previewId: "explicit_preview",
        type: "proposal",
        data: { id: "nested_job" },
      }),
    ).toEqual({ previewId: "explicit_preview", type: "proposal" });
  });

  it("only exposes valid HTTPS Upwork finalization links", () => {
    expect(
      extractPreview({ finalize_url: "https://www.upwork.com/nx/workroom/1" }),
    ).toEqual({
      finalizeUrl: "https://www.upwork.com/nx/workroom/1",
    });
    expect(extractPreview({ finalize_url: "https://evil.example/x" })).toEqual(
      {},
    );
    expect(extractPreview({ finalize_url: "http://www.upwork.com/x" })).toEqual(
      {},
    );
  });
});

describe("search cursor extraction", () => {
  it("reads a flat cursor", () => {
    expect(jobCursor({ jobs: [], next_cursor: "abc" })).toBe("abc");
  });

  it("reads a nested cursor", () => {
    expect(jobCursor({ data: { pagination: { cursor: "page_2" } } })).toBe(
      "page_2",
    );
  });

  it("returns an empty string when no cursor exists", () => {
    expect(jobCursor({ jobs: [] })).toBe("");
    expect(jobCursor(null)).toBe("");
  });
});
