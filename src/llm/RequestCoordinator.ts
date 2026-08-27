import type { LlmClient, LlmRequest, LlmStreamEvent, SessionId } from "../types";

export class RequestAlreadyRunningError extends Error {}

export class RequestCoordinator {
  private readonly controllers = new Map<SessionId, AbortController>();

  public isRunning(sessionId: SessionId): boolean {
    return this.controllers.has(sessionId);
  }

  public runningSessionIds(): SessionId[] {
    return [...this.controllers.keys()];
  }

  public run(
    sessionId: SessionId,
    client: LlmClient,
    request: LlmRequest
  ): AsyncGenerator<LlmStreamEvent> {
    if (this.controllers.has(sessionId)) {
      throw new RequestAlreadyRunningError("This writing session already has a running request");
    }
    const controller = new AbortController();
    this.controllers.set(sessionId, controller);
    return this.consume(sessionId, controller, client, request);
  }

  public stop(sessionId: SessionId): boolean {
    const controller = this.controllers.get(sessionId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  public stopAll(): void {
    for (const controller of this.controllers.values()) controller.abort();
  }

  private async *consume(
    sessionId: SessionId,
    controller: AbortController,
    client: LlmClient,
    request: LlmRequest
  ): AsyncGenerator<LlmStreamEvent> {
    try {
      yield* client.stream(request, controller.signal);
    } finally {
      if (this.controllers.get(sessionId) === controller) {
        this.controllers.delete(sessionId);
      }
    }
  }
}
