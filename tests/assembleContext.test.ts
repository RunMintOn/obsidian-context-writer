import { describe, expect, it } from "vitest";
import { assembleContext } from "../src/context/assembleContext";
import type { WritingSession } from "../src/types";

const session: WritingSession = {
  id: "session-a",
  manuscriptPath: "Writing/文章.md",
  bindingStatus: "linked",
  title: "结构讨论",
  documentVersion: 2,
  callIndex: 3,
  lastDocumentHash: "hash",
  messages: [
    {
      id: "u1",
      role: "user",
      content: "第一问",
      callIndex: 1,
      basedOnDocumentVersion: 1,
      status: "complete",
      createdAt: 1
    },
    {
      id: "a1",
      role: "assistant",
      content: "第一答",
      callIndex: 1,
      basedOnDocumentVersion: 1,
      status: "complete",
      createdAt: 2
    },
    {
      id: "current",
      role: "user",
      content: "当前问题",
      callIndex: 3,
      basedOnDocumentVersion: 2,
      status: "complete",
      createdAt: 3
    }
  ],
  createdAt: 1,
  updatedAt: 3
};

describe("assembleContext", () => {
  it("places prior history before the authoritative manuscript and current request", () => {
    const messages = assembleContext({
      systemPrompt: "SYSTEM",
      session,
      manuscriptPath: session.manuscriptPath,
      manuscriptContent: "# 最新正文\n内容",
      documentVersion: 2,
      callIndex: 3,
      selectionQuote: { text: "内容", sourcePath: session.manuscriptPath },
      currentUserMessage: "当前问题"
    });

    expect(messages.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user"
    ]);
    expect(messages[0]?.content).toBe("SYSTEM");
    expect(messages[1]?.content).toContain("第一问");
    expect(messages[2]?.content).toContain("第一答");
    expect(messages[3]?.content).toContain("--- BEGIN CURRENT DOCUMENT ---\n# 最新正文\n内容\n--- END CURRENT DOCUMENT ---");
    expect(messages[3]?.content).toContain("[SELECTED_QUOTE]\n内容");
    expect(messages[3]?.content.endsWith("[CURRENT_REQUEST]\n当前问题")).toBe(true);
    expect(messages.filter((message) => message.content.includes("当前问题"))).toHaveLength(1);
  });
});
