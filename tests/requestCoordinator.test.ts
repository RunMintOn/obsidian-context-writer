import { describe, expect, it } from "vitest";
import {
  RequestAlreadyRunningError,
  RequestCoordinator
} from "../src/llm/RequestCoordinator";
import type { LlmClient, LlmRequest, LlmStreamEvent } from "../src/types";

const request: LlmRequest = { model: "test", messages: [] };

const client: LlmClient = {
  async *stream(_request, signal): AsyncGenerator<LlmStreamEvent> {
    yield { type: "content", text: "started" };
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    await new Promise<void>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
        once: true
      });
    });
  }
};

describe("RequestCoordinator", () => {
  it("allows different sessions concurrently while preventing duplicate work per session", async () => {
    const coordinator = new RequestCoordinator();
    const first = coordinator.run("a", client, request);
    const second = coordinator.run("b", client, request);
    await first.next();
    await second.next();

    expect(() => coordinator.run("a", client, request)).toThrow(RequestAlreadyRunningError);
    expect(coordinator.runningSessionIds().sort()).toEqual(["a", "b"]);

    coordinator.stop("a");
    await expect(first.next()).rejects.toMatchObject({ name: "AbortError" });
    expect(coordinator.runningSessionIds()).toEqual(["b"]);

    coordinator.stop("b");
    await expect(second.next()).rejects.toMatchObject({ name: "AbortError" });
    expect(coordinator.runningSessionIds()).toEqual([]);
  });
});
