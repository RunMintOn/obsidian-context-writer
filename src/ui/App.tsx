import { Component, MarkdownRenderer, Notice } from "obsidian";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import type { ContextWriterController } from "../app/ContextWriterController";
import type { ChatMessage, ReasoningEffort, WritingSession } from "../types";
import { RequestPreviewModal } from "./RequestPreviewModal";

interface AppProps {
  controller: ContextWriterController;
}

export function App({ controller }: AppProps) {
  useSyncExternalStore(controller.subscribe, controller.getVersion);
  const path = controller.getCurrentPath();
  const session = controller.getCurrentSession();
  const sessions = controller.getCurrentSessions();
  const quote = controller.getQuote();
  const streaming = session ? controller.chat.isStreaming(session.id) : false;
  const [showManager, setShowManager] = useState(false);
  const messagesRef = useRef<HTMLElement>(null);
  const followStreamRef = useRef(true);

  useEffect(() => {
    followStreamRef.current = true;
    const frame = window.requestAnimationFrame(() => scrollToLatest(messagesRef.current));
    return () => window.cancelAnimationFrame(frame);
  }, [session?.id, session?.callIndex]);

  useEffect(() => {
    const element = messagesRef.current;
    if (!element || !streaming) return;
    const observer = new MutationObserver(() => {
      if (followStreamRef.current) scrollToLatest(element);
    });
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [session?.id, streaming]);

  if (!path) {
    return (
      <main className="context-writer__empty">
        <h3>Context Writer</h3>
        <p>请先打开一篇 Markdown 文稿。</p>
      </main>
    );
  }

  return (
    <main className="context-writer__app">
      <header className="context-writer__header">
        <div className="context-writer__title" title={path}>{fileName(path)}</div>
        <div className="context-writer__session-row">
          <select
            aria-label="当前写作会话"
            value={session?.id ?? ""}
            onChange={(event) => controller.selectSession(event.target.value)}
          >
            {sessions.length === 0 && <option value="">尚无会话</option>}
            {sessions.map((item) => (
              <option key={item.id} value={item.id}>{item.title}</option>
            ))}
          </select>
          <button type="button" title="新建会话" onClick={() => controller.createSession()}>＋</button>
          <button type="button" title="会话管理" onClick={() => setShowManager(!showManager)}>☰</button>
        </div>
        {session && (
          <div className="context-writer__meta">
            文稿版本 v{session.documentVersion || 0} · 调用 {session.callIndex} 次
          </div>
        )}
      </header>

      {showManager && <SessionManager controller={controller} current={session} />}

      <section
        ref={messagesRef}
        className="context-writer__messages"
        aria-live="polite"
        onScroll={(event) => {
          const element = event.currentTarget;
          followStreamRef.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 48;
        }}
      >
        {!session || session.messages.length === 0 ? (
          <div className="context-writer__welcome">
            <p>围绕当前文稿讨论观点、逻辑和结构。</p>
            <p>你也可以先在编辑器选中文字，再执行“引用选文到 Context Writer”。</p>
          </div>
        ) : (
          session.messages.map((message) => (
            <MessageItem key={message.id} message={message} controller={controller} sourcePath={path} />
          ))
        )}
      </section>

      <footer className="context-writer__composer">
        {quote && (
          <div className="context-writer__quote">
            <div><strong>引用选文</strong><button type="button" onClick={() => controller.removeQuote()}>移除</button></div>
            <blockquote>{quote.text}</blockquote>
          </div>
        )}
        <textarea
          aria-label="写作讨论问题"
          placeholder="输入你的想法……"
          value={controller.getDraft()}
          disabled={streaming}
          onChange={(event) => controller.setDraft(event.target.value)}
          onKeyDown={(event) => handleComposerKey(event, controller, streaming)}
        />
        <div className="context-writer__actions">
          <label className="context-writer__reasoning">
            思考等级
            <select
              value={controller.getReasoningEffort()}
              disabled={streaming}
              onChange={(event) => controller.setReasoningEffort(event.target.value as ReasoningEffort)}
            >
              <option value="none">none</option>
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
              <option value="xhigh">超高</option>
              <option value="max">最大</option>
            </select>
          </label>
          <button
            type="button"
            disabled={streaming || !controller.getDraft().trim()}
            onClick={async () => {
              try {
                const preview = await controller.getNextRequestPreview();
                new RequestPreviewModal(controller.getApp(), preview).open();
              } catch (error) {
                new Notice(error instanceof Error ? error.message : String(error));
              }
            }}
          >预览请求</button>
          {session && session.messages.length > 0 && !streaming && (
            <button
              type="button"
              className="mod-warning"
              onClick={() => {
                if (window.confirm("清空后无法恢复。当前文稿内容不会被删除。")) controller.clearCurrent();
              }}
            >清空会话</button>
          )}
          <span />
          {streaming ? (
            <button type="button" className="mod-cta" onClick={() => controller.stopCurrent()}>停止</button>
          ) : (
            <button
              type="button"
              className="mod-cta"
              disabled={!controller.getDraft().trim()}
              onClick={() => void controller.send()}
            >发送</button>
          )}
        </div>
      </footer>
    </main>
  );
}

function MessageItem({
  message,
  controller,
  sourcePath
}: {
  message: ChatMessage;
  controller: ContextWriterController;
  sourcePath: string;
}) {
  const label = message.role === "user" ? "你" : "AI";
  return (
    <article className={`context-writer__message context-writer__message--${message.role}`}>
      <header>
        <strong>{label}</strong>
        {message.role === "assistant" && message.content && (
          <button type="button" onClick={() => void navigator.clipboard.writeText(message.content)}>复制</button>
        )}
      </header>
      {message.selectionQuote && <blockquote>{message.selectionQuote.text}</blockquote>}
      {message.reasoningContent && (
        <ReasoningContent content={message.reasoningContent} streaming={message.status === "streaming"} />
      )}
      {message.content ? (
        message.role === "assistant"
          ? <MarkdownContent controller={controller} content={message.content} sourcePath={sourcePath} />
          : <div className="context-writer__message-content">{message.content}</div>
      ) : (
        <div className="context-writer__pending">
          {message.status === "pending" || message.status === "streaming" ? "等待正文响应…" : "未生成正文"}
        </div>
      )}
      {message.status !== "complete" && message.status !== "pending" && (
        <div className={`context-writer__status context-writer__status--${message.status}`}>
          {statusLabel(message)}
        </div>
      )}
      {message.error && <div className="context-writer__error">{message.error}</div>}
      {(message.status === "error" || message.status === "interrupted") && (
        <button type="button" onClick={() => controller.retry(message.callIndex)}>重试</button>
      )}
    </article>
  );
}

function ReasoningContent({ content, streaming }: { content: string; streaming: boolean }) {
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (streaming && contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [content, streaming]);
  return (
    <details className="context-writer__reasoning-content" open={streaming}>
      <summary>{streaming ? "思考中…" : "思考过程"}</summary>
      <div ref={contentRef}>{content}</div>
    </details>
  );
}

function MarkdownContent({
  controller,
  content,
  sourcePath
}: {
  controller: ContextWriterController;
  content: string;
  sourcePath: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.empty();
    const component = new Component();
    component.load();
    void MarkdownRenderer.render(controller.getApp(), content, element, sourcePath, component);
    return () => component.unload();
  }, [content, controller, sourcePath]);
  return <div ref={ref} className="context-writer__message-content markdown-rendered" />;
}

function SessionManager({ controller, current }: { controller: ContextWriterController; current: WritingSession | null }) {
  const orphaned = controller.listOrphaned();
  return (
    <aside className="context-writer__manager">
      <strong>会话管理</strong>
      {current && (
        <button
          type="button"
          className="mod-warning"
          onClick={() => {
            if (window.confirm("确定删除当前会话？此操作无法恢复。")) controller.deleteSession(current.id);
          }}
        >删除当前会话</button>
      )}
      <div className="context-writer__orphans">
        <strong>失联会话（{orphaned.length}）</strong>
        {orphaned.length === 0 ? <p>没有失联会话。</p> : orphaned.map((session) => (
          <OrphanedSession key={session.id} controller={controller} session={session} />
        ))}
      </div>
    </aside>
  );
}

function OrphanedSession({ controller, session }: { controller: ContextWriterController; session: WritingSession }) {
  const paths = controller.listMarkdownPaths();
  const [target, setTarget] = useState(paths[0] ?? "");
  return (
    <div className="context-writer__orphan">
      <div title={session.manuscriptPath}>{session.title} · {session.manuscriptPath}</div>
      <select value={target} onChange={(event) => setTarget(event.target.value)}>
        {paths.map((path) => <option key={path} value={path}>{path}</option>)}
      </select>
      <button type="button" disabled={!target} onClick={() => controller.rebindSession(session.id, target)}>重新绑定</button>
    </div>
  );
}

function handleComposerKey(
  event: KeyboardEvent<HTMLTextAreaElement>,
  controller: ContextWriterController,
  streaming: boolean
): void {
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || streaming) return;
  event.preventDefault();
  void controller.send();
}

function statusLabel(message: ChatMessage): string {
  if (message.status === "streaming") return "生成中";
  if (message.status === "aborted") return "已停止，保留部分回答";
  if (message.status === "interrupted") return "连接中断，保留部分回答";
  if (message.status === "error") return "请求失败";
  return message.status;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function scrollToLatest(element: HTMLElement | null): void {
  if (element) element.scrollTop = element.scrollHeight;
}
