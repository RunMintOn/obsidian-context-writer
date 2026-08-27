import { assembleContext } from "../context/assembleContext";
import { LlmStreamInterruptedError, OpenAICompatibleClient } from "../llm/OpenAICompatibleClient";
import { RequestCoordinator } from "../llm/RequestCoordinator";
import { advanceDocumentVersion } from "../session/documentVersion";
import type { SessionStore } from "../session/SessionStore";
import type {
  LlmRequest,
  SelectionQuote,
  SessionId,
  WritingSession
} from "../types";
import { createId } from "../utils/ids";

export class ChatService {
  public constructor(
    private readonly sessions: SessionStore,
    private readonly requests: RequestCoordinator
  ) {}

  public isStreaming(sessionId: SessionId): boolean {
    return this.requests.isRunning(sessionId);
  }

  public stop(sessionId: SessionId): void {
    this.requests.stop(sessionId);
  }

  public stopAll(): void {
    this.requests.stopAll();
  }

  public prepareRequest(
    session: WritingSession,
    manuscriptContent: string,
    currentUserMessage: string,
    selectionQuote?: SelectionQuote
  ): { request: LlmRequest; documentVersion: number; documentHash: string; callIndex: number } {
    const version = advanceDocumentVersion(
      { version: session.documentVersion, lastHash: session.lastDocumentHash },
      manuscriptContent
    );
    const callIndex = session.callIndex + 1;
    const settings = this.sessions.getSettings();
    return {
      documentVersion: version.version,
      documentHash: version.lastHash,
      callIndex,
      request: {
        model: settings.model,
        messages: assembleContext({
          systemPrompt: settings.systemPrompt,
          session,
          manuscriptPath: session.manuscriptPath,
          manuscriptContent,
          documentVersion: version.version,
          callIndex,
          selectionQuote,
          currentUserMessage
        }),
        ...(settings.reasoningEffort === "none"
          ? {}
          : { reasoningEffort: settings.reasoningEffort })
      }
    };
  }

  public async send(
    sessionId: SessionId,
    manuscriptContent: string,
    currentUserMessage: string,
    selectionQuote?: SelectionQuote
  ): Promise<void> {
    const session = this.sessions.getSession(sessionId);
    if (!session) throw new Error("写作会话不存在");
    if (session.bindingStatus !== "linked") throw new Error("该会话尚未绑定到现存文稿");
    if (!currentUserMessage.trim()) throw new Error("请输入问题");

    const prepared = this.prepareRequest(
      session,
      manuscriptContent,
      currentUserMessage,
      selectionQuote
    );
    const callIndex = prepared.callIndex;
    this.sessions.updateSession(sessionId, {
      documentVersion: prepared.documentVersion,
      lastDocumentHash: prepared.documentHash,
      callIndex,
      title: session.messages.length === 0 ? titleFrom(currentUserMessage) : session.title
    });

    const userMessageId = createId();
    const assistantMessageId = createId();
    this.sessions.appendMessage(sessionId, {
      id: userMessageId,
      role: "user",
      content: currentUserMessage,
      callIndex,
      basedOnDocumentVersion: prepared.documentVersion,
      status: "complete",
      selectionQuote,
      createdAt: Date.now()
    });
    this.sessions.appendMessage(sessionId, {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      callIndex,
      basedOnDocumentVersion: prepared.documentVersion,
      status: "pending",
      createdAt: Date.now()
    });

    const settings = this.sessions.getSettings();
    const client = new OpenAICompatibleClient({
      baseUrl: settings.apiBaseUrl,
      apiKey: settings.apiKey
    });

    let content = "";
    let reasoningContent = "";
    try {
      for await (const event of this.requests.run(sessionId, client, {
        ...prepared.request
      })) {
        if (event.type === "reasoning") {
          reasoningContent += event.text;
          this.sessions.updateMessage(sessionId, assistantMessageId, {
            reasoningContent,
            status: "streaming"
          });
        } else if (event.type === "content") {
          content += event.text;
          this.sessions.updateMessage(sessionId, assistantMessageId, {
            content,
            reasoningContent,
            status: "streaming"
          });
        }
      }
      this.sessions.updateMessage(sessionId, assistantMessageId, {
        content,
        reasoningContent,
        status: "complete"
      });
    } catch (error) {
      if (isAbortError(error)) {
        this.sessions.updateMessage(sessionId, assistantMessageId, {
          content,
          reasoningContent,
          status: "aborted"
        });
        return;
      }
      const interrupted =
        error instanceof LlmStreamInterruptedError ||
        content.length > 0 ||
        reasoningContent.length > 0;
      this.sessions.updateMessage(sessionId, assistantMessageId, {
        content,
        reasoningContent,
        status: interrupted ? "interrupted" : "error",
        error: errorMessage(error)
      });
      throw error;
    }
  }
}

function titleFrom(message: string): string {
  const title = message.trim().replace(/\s+/g, " ");
  return title.length > 24 ? `${title.slice(0, 24)}…` : title;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
