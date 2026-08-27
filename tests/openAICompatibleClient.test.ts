import { describe, expect, it } from "vitest";
import { OpenAICompatibleClient } from "../src/llm/OpenAICompatibleClient";
import type { LlmStreamEvent } from "../src/types";

function streamResponse(body: string): Response {
  const bytes = new TextEncoder().encode(body);
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, 31));
      controller.enqueue(bytes.slice(31));
      controller.close();
    }
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

describe("OpenAICompatibleClient", () => {
  it("streams model reasoning separately from the final answer", async () => {
    let requestBody: Record<string, unknown> = {};
    const client = new OpenAICompatibleClient({
      baseUrl: "http://local/v1",
      apiKey: "key",
      fetchImplementation: async (_input, init) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return streamResponse([
          'data: {"choices":[{"delta":{"reasoning_content":"分析"},"finish_reason":null}]}\n\n',
          'data: {"choices":[{"delta":{"content":"结论"},"finish_reason":null}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
          "data: [DONE]\n\n"
        ].join(""));
      }
    });
    const events: LlmStreamEvent[] = [];
    for await (const event of client.stream({
      model: "model",
      messages: [],
      reasoningEffort: "xhigh"
    })) events.push(event);

    expect(events).toEqual([
      { type: "reasoning", text: "分析" },
      { type: "content", text: "结论" },
      { type: "finish", reason: "stop" }
    ]);
    expect(requestBody.reasoning_effort).toBe("xhigh");
  });
});
