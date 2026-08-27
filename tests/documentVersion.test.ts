import { describe, expect, it } from "vitest";
import { advanceDocumentVersion } from "../src/session/documentVersion";

describe("advanceDocumentVersion", () => {
  it("assigns version one to the first manuscript snapshot", () => {
    expect(advanceDocumentVersion({ version: 0, lastHash: null }, "初稿")).toEqual({
      version: 1,
      lastHash: expect.any(String),
      changed: true
    });
  });

  it("keeps the version when the manuscript is unchanged", () => {
    const first = advanceDocumentVersion({ version: 0, lastHash: null }, "正文");
    expect(advanceDocumentVersion(first, "正文")).toEqual({
      version: 1,
      lastHash: first.lastHash,
      changed: false
    });
  });

  it("increments once when Unicode or line endings change", () => {
    const first = advanceDocumentVersion({ version: 0, lastHash: null }, "第一行\n第二行");
    const second = advanceDocumentVersion(first, "第一行\r\n第二行");
    expect(second.version).toBe(2);
    expect(second.changed).toBe(true);
  });
});
