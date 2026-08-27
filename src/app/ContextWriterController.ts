import { Notice, TFile } from "obsidian";
import type { App } from "obsidian";
import type { ChatService } from "../chat/ChatService";
import { errorMessage } from "../chat/ChatService";
import type { MarkdownEditorTracker } from "../editor/MarkdownEditorTracker";
import type { SessionStore } from "../session/SessionStore";
import {
  chatCompletionsEndpoint,
  createChatCompletionBody
} from "../llm/OpenAICompatibleClient";
import type {
  ManuscriptPath,
  ReasoningEffort,
  SelectionQuote,
  SessionId,
  WritingSession
} from "../types";

type Listener = () => void;

export class ContextWriterController {
  private readonly listeners = new Set<Listener>();
  private readonly drafts = new Map<ManuscriptPath, string>();
  private readonly quotes = new Map<ManuscriptPath, SelectionQuote>();
  private version = 0;

  public constructor(
    private readonly app: App,
    public readonly sessions: SessionStore,
    private readonly tracker: MarkdownEditorTracker,
    public readonly chat: ChatService,
    private readonly confirmPrivacy: () => Promise<boolean>
  ) {
    sessions.subscribe(() => this.emit());
    tracker.subscribe(() => this.emit());
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  public getVersion = (): number => this.version;

  public getCurrentPath(): ManuscriptPath | null {
    return this.tracker.getCurrentPath();
  }

  public getReasoningEffort(): ReasoningEffort {
    return this.sessions.getSettings().reasoningEffort;
  }

  public setReasoningEffort(reasoningEffort: ReasoningEffort): void {
    this.sessions.updateSettings({ reasoningEffort });
  }

  public getApp(): App {
    return this.app;
  }

  public getCurrentSessions(): WritingSession[] {
    const path = this.getCurrentPath();
    return path ? this.sessions.listForManuscript(path) : [];
  }

  public getCurrentSession(): WritingSession | null {
    const path = this.getCurrentPath();
    return path ? this.sessions.getSelectedSession(path) : null;
  }

  public getDraft(): string {
    const path = this.getCurrentPath();
    return path ? this.drafts.get(path) ?? "" : "";
  }

  public setDraft(value: string): void {
    const path = this.getCurrentPath();
    if (!path) return;
    this.drafts.set(path, value);
    this.emit();
  }

  public getQuote(): SelectionQuote | undefined {
    const path = this.getCurrentPath();
    return path ? this.quotes.get(path) : undefined;
  }

  public captureQuote(path: ManuscriptPath, text: string): void {
    this.quotes.set(path, { text, sourcePath: path });
    this.emit();
  }

  public removeQuote(): void {
    const path = this.getCurrentPath();
    if (!path) return;
    this.quotes.delete(path);
    this.emit();
  }

  public createSession(): void {
    const path = this.getCurrentPath();
    if (path) this.sessions.createSession(path);
  }

  public selectSession(sessionId: SessionId): void {
    const path = this.getCurrentPath();
    if (path) this.sessions.selectSession(path, sessionId);
  }

  public async send(): Promise<void> {
    const path = this.getCurrentPath();
    const draft = this.getDraft().trim();
    if (!path || !draft) return;
    if (!this.sessions.getSettings().privacyNoticeAccepted) {
      if (!(await this.confirmPrivacy())) return;
      this.sessions.updateSettings({ privacyNoticeAccepted: true });
    }

    let session = this.getCurrentSession();
    if (!session) session = this.sessions.createSession(path);
    const quote = this.quotes.get(path);
    const content = await this.tracker.readCurrent(path);
    this.drafts.set(path, "");
    this.quotes.delete(path);
    this.emit();

    try {
      await this.chat.send(session.id, content, draft, quote);
    } catch (error) {
      new Notice(`Context Writer：${errorMessage(error)}`);
    }
  }

  public async getNextRequestPreview(): Promise<string> {
    const path = this.getCurrentPath();
    if (!path) throw new Error("请先打开 Markdown 文稿");
    const currentUserMessage = this.getDraft().trim();
    if (!currentUserMessage) throw new Error("请先输入本次问题");
    const manuscriptContent = await this.tracker.readCurrent(path);
    const session = this.getCurrentSession() ?? previewSession(path);
    const prepared = this.chat.prepareRequest(
      session,
      manuscriptContent,
      currentUserMessage,
      this.quotes.get(path)
    );
    const settings = this.sessions.getSettings();
    return JSON.stringify({
      endpoint: chatCompletionsEndpoint(settings.apiBaseUrl),
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer ••••••"
      },
      body: createChatCompletionBody(prepared.request)
    }, null, 2);
  }

  public retry(callIndex: number): void {
    const session = this.getCurrentSession();
    const path = this.getCurrentPath();
    if (!session || !path || this.chat.isStreaming(session.id)) return;
    const original = session.messages.find(
      (message) => message.role === "user" && message.callIndex === callIndex
    );
    if (!original) return;
    this.drafts.set(path, original.content);
    if (original.selectionQuote) this.quotes.set(path, original.selectionQuote);
    this.emit();
    void this.send();
  }

  public stopCurrent(): void {
    const session = this.getCurrentSession();
    if (session) this.chat.stop(session.id);
  }

  public clearCurrent(): void {
    const session = this.getCurrentSession();
    if (session) this.sessions.clearSession(session.id);
  }

  public listOrphaned(): WritingSession[] {
    return this.sessions.listOrphaned();
  }

  public listMarkdownPaths(): ManuscriptPath[] {
    return this.app.vault
      .getMarkdownFiles()
      .map(({ path }) => path)
      .sort((a, b) => a.localeCompare(b));
  }

  public rebindSession(sessionId: SessionId, path: ManuscriptPath): void {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") {
      new Notice("请选择现存的 Markdown 文稿");
      return;
    }
    this.sessions.rebindSession(sessionId, path);
  }

  public deleteSession(sessionId: SessionId): void {
    this.sessions.deleteSession(sessionId);
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

function previewSession(manuscriptPath: ManuscriptPath): WritingSession {
  return {
    id: "__request_preview__",
    manuscriptPath,
    bindingStatus: "linked",
    title: "预览",
    documentVersion: 0,
    callIndex: 0,
    lastDocumentHash: null,
    messages: [],
    createdAt: 0,
    updatedAt: 0
  };
}
