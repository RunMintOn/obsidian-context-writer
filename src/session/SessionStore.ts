import type {
  ChatMessage,
  ManuscriptPath,
  PluginData,
  SessionId,
  WritingSession
} from "../types";
import { createId } from "../utils/ids";

interface SessionStoreDependencies {
  createId: () => string;
  now: () => number;
}

type Listener = () => void;

const DEFAULT_DEPENDENCIES: SessionStoreDependencies = {
  createId,
  now: Date.now
};

export class SessionStore {
  private readonly listeners = new Set<Listener>();

  public constructor(
    private readonly data: PluginData,
    private readonly dependencies: SessionStoreDependencies = DEFAULT_DEPENDENCIES
  ) {}

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getData(): PluginData {
    const snapshot = structuredClone(this.data);
    for (const session of Object.values(snapshot.sessions)) {
      for (const message of session.messages) delete message.reasoningContent;
    }
    return snapshot;
  }

  public getSettings(): PluginData["settings"] {
    return this.data.settings;
  }

  public updateSettings(settings: Partial<PluginData["settings"]>): void {
    this.data.settings = { ...this.data.settings, ...settings };
    this.emit();
  }

  public createSession(manuscriptPath: ManuscriptPath, title = "新会话"): WritingSession {
    const now = this.dependencies.now();
    const session: WritingSession = {
      id: this.dependencies.createId(),
      manuscriptPath,
      bindingStatus: "linked",
      title,
      documentVersion: 0,
      callIndex: 0,
      lastDocumentHash: null,
      messages: [],
      createdAt: now,
      updatedAt: now
    };
    this.data.sessions[session.id] = session;
    const ids = this.data.sessionIndex.sessionIdsByPath[manuscriptPath] ?? [];
    this.data.sessionIndex.sessionIdsByPath[manuscriptPath] = [...ids, session.id];
    this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath] = session.id;
    this.emit();
    return session;
  }

  public listForManuscript(manuscriptPath: ManuscriptPath): WritingSession[] {
    return (this.data.sessionIndex.sessionIdsByPath[manuscriptPath] ?? [])
      .map((id) => this.data.sessions[id])
      .filter((session): session is WritingSession => session !== undefined);
  }

  public listOrphaned(): WritingSession[] {
    return Object.values(this.data.sessions).filter(
      (session) => session.bindingStatus === "orphaned"
    );
  }

  public getSession(sessionId: SessionId): WritingSession | null {
    return this.data.sessions[sessionId] ?? null;
  }

  public getSelectedSession(manuscriptPath: ManuscriptPath): WritingSession | null {
    const id = this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath];
    return id ? this.data.sessions[id] ?? null : null;
  }

  public selectSession(manuscriptPath: ManuscriptPath, sessionId: SessionId): void {
    const session = this.data.sessions[sessionId];
    if (!session || session.manuscriptPath !== manuscriptPath || session.bindingStatus !== "linked") {
      throw new Error("Writing session is not linked to this manuscript");
    }
    this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath] = sessionId;
    this.emit();
  }

  public updateSession(sessionId: SessionId, update: Partial<WritingSession>): void {
    const session = this.requireSession(sessionId);
    Object.assign(session, update, { id: session.id, updatedAt: this.dependencies.now() });
    this.emit();
  }

  public appendMessage(sessionId: SessionId, message: ChatMessage): void {
    const session = this.requireSession(sessionId);
    session.messages.push(message);
    session.updatedAt = this.dependencies.now();
    this.emit();
  }

  public updateMessage(
    sessionId: SessionId,
    messageId: string,
    update: Partial<ChatMessage>
  ): void {
    const session = this.requireSession(sessionId);
    const message = session.messages.find(({ id }) => id === messageId);
    if (!message) throw new Error("Chat message not found");
    Object.assign(message, update, { id: message.id });
    session.updatedAt = this.dependencies.now();
    this.emit();
  }

  public clearSession(sessionId: SessionId): void {
    const session = this.requireSession(sessionId);
    session.messages = [];
    session.documentVersion = 0;
    session.callIndex = 0;
    session.lastDocumentHash = null;
    session.updatedAt = this.dependencies.now();
    this.emit();
  }

  public renamePath(oldPath: ManuscriptPath, newPath: ManuscriptPath): void {
    const ids = this.data.sessionIndex.sessionIdsByPath[oldPath] ?? [];
    if (ids.length === 0) return;
    const targetIds = this.data.sessionIndex.sessionIdsByPath[newPath] ?? [];
    this.data.sessionIndex.sessionIdsByPath[newPath] = [...targetIds, ...ids];
    delete this.data.sessionIndex.sessionIdsByPath[oldPath];
    const selected = this.data.sessionIndex.selectedSessionIdByPath[oldPath];
    if (selected) this.data.sessionIndex.selectedSessionIdByPath[newPath] = selected;
    delete this.data.sessionIndex.selectedSessionIdByPath[oldPath];
    for (const id of ids) {
      const session = this.data.sessions[id];
      if (session) {
        session.manuscriptPath = newPath;
        session.bindingStatus = "linked";
      }
    }
    this.emit();
  }

  public renamePathPrefix(oldPath: ManuscriptPath, newPath: ManuscriptPath): void {
    const paths = Object.keys(this.data.sessionIndex.sessionIdsByPath).filter(
      (path) => path === oldPath || path.startsWith(`${oldPath}/`)
    );
    for (const path of paths) {
      this.renamePath(path, `${newPath}${path.slice(oldPath.length)}`);
    }
  }

  public markOrphaned(manuscriptPath: ManuscriptPath): void {
    const ids = this.data.sessionIndex.sessionIdsByPath[manuscriptPath] ?? [];
    for (const id of ids) {
      const session = this.data.sessions[id];
      if (session) session.bindingStatus = "orphaned";
    }
    delete this.data.sessionIndex.sessionIdsByPath[manuscriptPath];
    delete this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath];
    if (ids.length > 0) this.emit();
  }

  public markOrphanedPrefix(pathPrefix: ManuscriptPath): void {
    const paths = Object.keys(this.data.sessionIndex.sessionIdsByPath).filter(
      (path) => path === pathPrefix || path.startsWith(`${pathPrefix}/`)
    );
    for (const path of paths) this.markOrphaned(path);
  }

  public reconcileExistingPaths(paths: ReadonlySet<ManuscriptPath>): void {
    const linkedPaths = Object.keys(this.data.sessionIndex.sessionIdsByPath);
    for (const path of linkedPaths) {
      if (!paths.has(path)) this.markOrphaned(path);
    }
  }

  public rebindSession(sessionId: SessionId, manuscriptPath: ManuscriptPath): void {
    const session = this.requireSession(sessionId);
    this.removeFromIndex(session.manuscriptPath, sessionId);
    session.manuscriptPath = manuscriptPath;
    session.bindingStatus = "linked";
    session.updatedAt = this.dependencies.now();
    const ids = this.data.sessionIndex.sessionIdsByPath[manuscriptPath] ?? [];
    this.data.sessionIndex.sessionIdsByPath[manuscriptPath] = [...ids, sessionId];
    this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath] = sessionId;
    this.emit();
  }

  public deleteSession(sessionId: SessionId): void {
    const session = this.requireSession(sessionId);
    this.removeFromIndex(session.manuscriptPath, sessionId);
    delete this.data.sessions[sessionId];
    this.emit();
  }

  private removeFromIndex(manuscriptPath: ManuscriptPath, sessionId: SessionId): void {
    const ids = this.data.sessionIndex.sessionIdsByPath[manuscriptPath] ?? [];
    const remaining = ids.filter((id) => id !== sessionId);
    if (remaining.length > 0) {
      this.data.sessionIndex.sessionIdsByPath[manuscriptPath] = remaining;
      if (this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath] === sessionId) {
        this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath] = remaining[0] ?? null;
      }
    } else {
      delete this.data.sessionIndex.sessionIdsByPath[manuscriptPath];
      delete this.data.sessionIndex.selectedSessionIdByPath[manuscriptPath];
    }
  }

  private requireSession(sessionId: SessionId): WritingSession {
    const session = this.data.sessions[sessionId];
    if (!session) throw new Error("Writing session not found");
    return session;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
