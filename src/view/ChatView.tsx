import { ItemView, WorkspaceLeaf } from "obsidian";
import { createRoot, type Root } from "react-dom/client";
import { VIEW_TYPE_CONTEXT_WRITER } from "../constants";
import type { ContextWriterController } from "../app/ContextWriterController";
import { App } from "../ui/App";

export class ChatView extends ItemView {
  private root: Root | null = null;

  public constructor(
    leaf: WorkspaceLeaf,
    private readonly controller: ContextWriterController
  ) {
    super(leaf);
  }

  public getViewType(): string {
    return VIEW_TYPE_CONTEXT_WRITER;
  }

  public getDisplayText(): string {
    return "Context Writer";
  }

  public getIcon(): string {
    return "message-square-text";
  }

  public async onOpen(): Promise<void> {
    const mount = this.contentEl.createDiv({ cls: "context-writer" });
    this.root = createRoot(mount);
    this.root.render(<App controller={this.controller} />);
  }

  public async onClose(): Promise<void> {
    this.root?.unmount();
    this.root = null;
    this.contentEl.empty();
  }
}
