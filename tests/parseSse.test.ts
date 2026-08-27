import { describe, expect, it } from "vitest";
import { parseSse } from "../src/llm/parseSse";

async function* chunks(...values: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const value of values) yield value;
}

async function collect(source: AsyncIterable<Uint8Array>): Promise<string[]> {
  const result: string[] = [];
  for await (const event of parseSse(source)) result.push(event.data);
  return result;
}

describe("parseSse", () => {
  it("parses UTF-8 and SSE lines split at arbitrary byte boundaries", async () => {
    const bytes = new TextEncoder().encode(
      "data: {\"text\":\"中文\"}\r\n\r\ndata: first\ndata: second\n\ndata: [DONE]\n\n"
    );

    const events = await collect(chunks(bytes.slice(0, 17), bytes.slice(17, 24), bytes.slice(24)));

    expect(events).toEqual(["{\"text\":\"中文\"}", "first\nsecond", "[DONE]"]);
  });
});
