import { describe, expect, it } from "vitest";
import { SessionStore } from "../src/session/SessionStore";
import { createEmptyPluginData } from "../src/session/defaults";

describe("SessionStore", () => {
  it("keeps multiple independent writing sessions for one manuscript", () => {
    let nextId = 0;
    const store = new SessionStore(createEmptyPluginData(), {
      createId: () => `session-${++nextId}`,
      now: () => 100
    });

    const first = store.createSession("Writing/a.md", "结构");
    const second = store.createSession("Writing/a.md", "语气");

    expect(store.listForManuscript("Writing/a.md").map(({ id }) => id)).toEqual([
      first.id,
      second.id
    ]);
    expect(store.getSelectedSession("Writing/a.md")?.id).toBe(second.id);
  });

  it("migrates every session when a manuscript moves", () => {
    const store = new SessionStore(createEmptyPluginData());
    store.createSession("Drafts/a.md");
    store.createSession("Drafts/a.md");

    store.renamePath("Drafts/a.md", "Writing/a.md");

    expect(store.listForManuscript("Drafts/a.md")).toEqual([]);
    expect(store.listForManuscript("Writing/a.md")).toHaveLength(2);
    expect(store.listForManuscript("Writing/a.md").every(({ manuscriptPath }) => manuscriptPath === "Writing/a.md")).toBe(true);
  });

  it("preserves a lost session and rebinds it as an additional target session", () => {
    const store = new SessionStore(createEmptyPluginData());
    const lost = store.createSession("Missing.md", "旧讨论");
    const existing = store.createSession("Current.md", "现有讨论");

    store.markOrphaned("Missing.md");
    expect(store.listOrphaned().map(({ id }) => id)).toEqual([lost.id]);

    store.rebindSession(lost.id, "Current.md");
    expect(store.listForManuscript("Current.md").map(({ id }) => id)).toEqual([
      existing.id,
      lost.id
    ]);
    expect(store.listOrphaned()).toEqual([]);
  });

  it("keeps streamed reasoning in runtime state but excludes it from persisted data", () => {
    const store = new SessionStore(createEmptyPluginData());
    const session = store.createSession("Writing/a.md");
    store.appendMessage(session.id, {
      id: "assistant-1",
      role: "assistant",
      content: "结论",
      reasoningContent: "内部思考",
      callIndex: 1,
      basedOnDocumentVersion: 1,
      status: "complete",
      createdAt: 1
    });

    expect(store.getSession(session.id)?.messages[0]?.reasoningContent).toBe("内部思考");
    expect(store.getData().sessions[session.id]?.messages[0]?.reasoningContent).toBeUndefined();
  });
});
