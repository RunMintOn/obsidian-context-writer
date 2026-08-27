export type SessionId = string;
export type ManuscriptPath = string;

export type SessionBindingStatus = "linked" | "orphaned";
export type ChatRole = "user" | "assistant";
export type ChatMessageStatus =
  | "pending"
  | "streaming"
  | "complete"
  | "aborted"
  | "interrupted"
  | "error";

export interface SelectionQuote {
  text: string;
  sourcePath: ManuscriptPath;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  callIndex: number;
  basedOnDocumentVersion: number;
  status: ChatMessageStatus;
  selectionQuote?: SelectionQuote;
  reasoningContent?: string; // runtime-only; stripped before persistence
  createdAt: number;
  error?: string;
}

export interface WritingSession {
  id: SessionId;
  manuscriptPath: ManuscriptPath;
  bindingStatus: SessionBindingStatus;
  title: string;
  documentVersion: number;
  callIndex: number;
  lastDocumentHash: string | null;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ManuscriptSessionIndex {
  sessionIdsByPath: Record<ManuscriptPath, SessionId[]>;
  selectedSessionIdByPath: Record<ManuscriptPath, SessionId | null>;
}

export interface PluginSettings {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  privacyNoticeAccepted: boolean;
}

export type ReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface PluginData {
  schemaVersion: number;
  settings: PluginSettings;
  sessions: Record<SessionId, WritingSession>;
  sessionIndex: ManuscriptSessionIndex;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmRequest {
  model: string;
  messages: LlmMessage[];
  reasoningEffort?: Exclude<ReasoningEffort, "none">;
}

export type LlmStreamEvent =
  | { type: "reasoning"; text: string }
  | { type: "content"; text: string }
  | { type: "finish"; reason: string | null };

export interface LlmClient {
  stream(request: LlmRequest, signal?: AbortSignal): AsyncGenerator<LlmStreamEvent>;
}
