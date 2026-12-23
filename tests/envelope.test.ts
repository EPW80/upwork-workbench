import { describe, expect, it } from "vitest";
import { buildToolCall } from "../lib/mcp/envelope";

const tools = [
  "upwork__find_jobs",
  "upwork__save_job",
  "upwork__list_accounts",
  "upwork__get_tool_help",
  "upwork__execute_tool",
];
const account = { orgUid: "org_123", role: "TALENT" };

describe("Upwork tool-call params envelope (full mode)", () => {
  it("nests action-specific args under params", () => {
    // Regression: top-level id was silently dropped by the server, which
    // then failed with "id is required" on find_jobs action=get.
    expect(
      buildToolCall({
        mode: "full",
        tools,
        toolName: "find_jobs",
        args: { action: "get", id: "~021", job_id: "~021" },
        account,
      }),
    ).toEqual({
      name: "upwork__find_jobs",
      arguments: {
        action: "get",
        org_uid: "org_123",
        params: { id: "~021", job_id: "~021" },
      },
    });
  });

  it("keeps action and org_uid out of params, using the selected account", () => {
    const call = buildToolCall({
      mode: "full",
      tools,
      toolName: "find_jobs",
      args: { action: "search", org_uid: "caller_supplied", query: "react" },
      account,
    });
    expect(call.arguments).toEqual({
      action: "search",
      org_uid: "org_123",
      params: { query: "react" },
    });
  });

  it("merges an explicit params object with loose args", () => {
    const call = buildToolCall({
      mode: "full",
      tools,
      toolName: "find_jobs",
      args: { action: "search", params: { limit: 5 }, cursor: "abc" },
      account,
    });
    expect(call.arguments.params).toEqual({ limit: 5, cursor: "abc" });
  });

  it("omits params when there are no action-specific args", () => {
    const call = buildToolCall({
      mode: "full",
      tools,
      toolName: "find_jobs",
      args: { action: "smart_search" },
      account,
    });
    expect(call.arguments).toEqual({ action: "smart_search", org_uid: "org_123" });
  });

  it("omits org_uid when skipAccount is set", () => {
    const call = buildToolCall({
      mode: "full",
      tools,
      toolName: "save_job",
      args: { action: "save", job_id: "1" },
      account,
      skipAccount: true,
    });
    expect(call.arguments).toEqual({ action: "save", params: { job_id: "1" } });
  });

  it("passes meta tools through flat", () => {
    expect(
      buildToolCall({
        mode: "full",
        tools,
        toolName: "get_tool_help",
        args: { tool_name: "find_jobs" },
        account,
      }),
    ).toEqual({
      name: "upwork__get_tool_help",
      arguments: { tool_name: "find_jobs" },
    });
    expect(
      buildToolCall({
        mode: "full",
        tools,
        toolName: "list_accounts",
        args: {},
        account,
        skipAccount: true,
      }).arguments,
    ).toEqual({});
  });
});

describe("Upwork tool-call params envelope (compact mode)", () => {
  it("routes through execute_tool with args nested under params", () => {
    expect(
      buildToolCall({
        mode: "compact",
        tools,
        toolName: "find_jobs",
        args: { action: "get", id: "~021", org_uid: "x", role: "y" },
        account,
      }),
    ).toEqual({
      name: "upwork__execute_tool",
      arguments: {
        tool_name: "upwork__find_jobs",
        action: "get",
        org_uid: "org_123",
        role: "TALENT",
        params: { id: "~021" },
      },
    });
  });

  it("does not wrap meta tools in execute_tool", () => {
    expect(
      buildToolCall({
        mode: "compact",
        tools,
        toolName: "list_accounts",
        args: {},
        skipAccount: true,
      }),
    ).toEqual({ name: "upwork__list_accounts", arguments: {} });
  });
});
