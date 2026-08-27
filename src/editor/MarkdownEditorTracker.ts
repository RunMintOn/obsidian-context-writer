import { App, MarkdownView, TFile, WorkspaceLeaf } from "obsidian";
import type { ManuscriptPath } from "../types";

export interface TrackedMarkdownEditor {
  leaf: WorkspaceLeaf;
  view: MarkdownView;
  path: ManuscriptPath;
}

type Listener = () => void;

export class MarkdownEditorTracker {
  private current: TrackedMarkdownEditor | null = null;
  private readonly listeners = new Set<Listener>();

  public constructor(private readonly app: App) {}

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getCurrent(): TrackedMarkdownEditor | null {
    return this.current;
  }

  public getCurrentPath(): ManuscriptPath | null {
    return this.current?.path ?? null;
  }

  public considerLeaf(leaf: WorkspaceLeaf | null): void {
    if (leaf?.view instanceof MarkdownView && leaf.view.file) {
      this.setCurrent({ leaf, view: leaf.view, path: leaf.view.file.path });
    }
  }

  public discover(): void {
    const recent = this.app.workspace.getMostRecentLeaf();
    if (recent?.view instanceof MarkdownView && recent.view.file) {
      this.considerLeaf(recent);
      return;
    }

    const currentPath = this.current?.path;
    let fallback: WorkspaceLeaf | null = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) return;
      if (leaf.view.file.path === currentPath) fallback = leaf;
      else if (!fallback) fallback = leaf;
    });
    this.considerLeaf(fallback);
  }

  public validate(): void {
    const tracked = this.current;
    if (
      tracked?.leaf.view instanceof MarkdownView &&
      tracked.leaf.view === tracked.view &&
      tracked.view.file?.path === tracked.path
    ) {
      return;
    }
    this.current = null;
    this.discover();
    this.emit();
  }

  public capture(view: MarkdownView): void {
    const leaf = view.leaf;
    if (view.file) this.setCurrent({ leaf, view, path: view.file.path });
  }

  public async readCurrent(path: ManuscriptPath): Promise<string> {
    const tracked = this.current;
    if (tracked?.path === path && tracked.view.file?.path === path) {
      return tracked.view.editor.getValue();
    }
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") {
      throw new Error("当前文稿已不存在");
    }
    return this.app.vault.cachedRead(file);
  }

  private setCurrent(next: TrackedMarkdownEditor): void {
    if (
      this.current?.leaf === next.leaf &&
      this.current.view === next.view &&
      this.current.path === next.path
    ) {
      return;
    }
    this.current = next;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
