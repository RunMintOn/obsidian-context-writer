import type { LlmClient, LlmRequest, LlmStreamEvent } from "../types";
import { parseSse, readableStreamChunks } from "./parseSse";

interface OpenAICompatibleClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImplementation?: typeof fetch;
}

export interface ChatCompletionRequestBody {
  model: string;
  messages: LlmRequest["messages"];
  stream: true;
  reasoning_effort?: LlmRequest["reasoningEffort"];
}

interface ChatCompletionChunk {
  choices?: Array<{
    delta?: { content?: string | null; reasoning_content?: string | null };
    finish_reason?: string | null;
  }>;
  error?: { message?: string };
}

export class LlmHttpError extends Error {
  public constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

export class LlmProtocolError extends Error {}
export class LlmStreamInterruptedError extends Error {}

export class OpenAICompatibleClient implements LlmClient {
  private readonly fetchImplementation: typeof fetch;

  public constructor(private readonly options: OpenAICompatibleClientOptions) {
    this.fetchImplementation = options.fetchImplementation ?? globalThis.fetch.bind(globalThis);
  }

  public async *stream(
    request: LlmRequest,
    signal?: AbortSignal
  ): AsyncGenerator<LlmStreamEvent> {
    const response = await this.fetchImplementation(chatCompletionsEndpoint(this.options.baseUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream"
      },
      body: JSON.stringify(createChatCompletionBody(request)),
      signal
    });

    if (!response.ok) {
      const body = await response.text();
      throw new LlmHttpError(extractErrorMessage(body) || `模型服务返回 HTTP ${response.status}`, response.status);
    }
    if (!response.body) throw new LlmProtocolError("模型服务没有返回可读取的响应流");

    let finished = false;
    for await (const event of parseSse(readableStreamChunks(response.body))) {
      if (event.data.trim() === "[DONE]") {
        finished = true;
        break;
      }

      let chunk: ChatCompletionChunk;
      try {
        chunk = JSON.parse(event.data) as ChatCompletionChunk;
      } catch {
        throw new LlmProtocolError("模型服务返回了无效的 SSE JSON");
      }
      if (chunk.error) {
        throw new LlmProtocolError(chunk.error.message ?? "模型服务在流中返回错误");
      }

      for (const choice of chunk.choices ?? []) {
        if (
          typeof choice.delta?.reasoning_content === "string" &&
          choice.delta.reasoning_content.length > 0
        ) {
          yield { type: "reasoning", text: choice.delta.reasoning_content };
        }
        if (typeof choice.delta?.content === "string" && choice.delta.content.length > 0) {
          yield { type: "content", text: choice.delta.content };
        }
        if (choice.finish_reason != null) {
          finished = true;
          yield { type: "finish", reason: choice.finish_reason };
        }
      }
    }

    if (!finished && !signal?.aborted) {
      throw new LlmStreamInterruptedError("模型响应在完成前中断");
    }
  }

}

export function chatCompletionsEndpoint(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

export function createChatCompletionBody(request: LlmRequest): ChatCompletionRequestBody {
  return {
    model: request.model,
    messages: request.messages,
    stream: true,
    ...(request.reasoningEffort
      ? { reasoning_effort: request.reasoningEffort }
      : {})
  };
}

function extractErrorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string }; message?: string };
    return parsed.error?.message ?? parsed.message ?? body;
  } catch {
    return body;
  }
}
