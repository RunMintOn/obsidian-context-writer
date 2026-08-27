import type {
  LlmMessage,
  ManuscriptPath,
  SelectionQuote,
  WritingSession
} from "../types";

export interface AssembleContextInput {
  systemPrompt: string;
  session: WritingSession;
  manuscriptPath: ManuscriptPath;
  manuscriptContent: string;
  documentVersion: number;
  callIndex: number;
  selectionQuote?: SelectionQuote;
  currentUserMessage: string;
}

function formatHistoricalMessage(
  message: WritingSession["messages"][number]
): LlmMessage | null {
  if (!message.content || message.status === "pending" || message.status === "error") {
    return null;
  }

  const quote = message.selectionQuote
    ? `\n\n[SELECTED_QUOTE]\n${message.selectionQuote.text}`
    : "";
  return {
    role: message.role,
    content: `[CALL ${message.callIndex} | BASED_ON_DOCUMENT_VERSION ${message.basedOnDocumentVersion} | STATUS ${message.status.toUpperCase()}]\n\n${message.content}${quote}`
  };
}

function currentEnvelope(input: AssembleContextInput): string {
  const quote = input.selectionQuote
    ? `\n\n[SELECTED_QUOTE]\n${input.selectionQuote.text}`
    : "";

  return `[CURRENT_DOCUMENT]\n\nmanuscript_path: ${input.manuscriptPath}\ndocument_version: ${input.documentVersion}\ncall_index: ${input.callIndex}\n\n以下是当前文稿的最新完整内容。它是文稿当前状态的唯一权威来源；如果此前对话与它冲突，以此处内容为准。\n\n--- BEGIN CURRENT DOCUMENT ---\n${input.manuscriptContent}\n--- END CURRENT DOCUMENT ---${quote}\n\n[CURRENT_REQUEST]\n${input.currentUserMessage}`;
}

export function assembleContext(input: AssembleContextInput): LlmMessage[] {
  const history = input.session.messages
    .filter((message) => message.callIndex < input.callIndex)
    .map(formatHistoricalMessage)
    .filter((message): message is LlmMessage => message !== null);

  return [
    { role: "system", content: input.systemPrompt },
    ...history,
    { role: "user", content: currentEnvelope(input) }
  ];
}
