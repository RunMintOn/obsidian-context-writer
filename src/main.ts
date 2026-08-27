import {
  MarkdownView,
  Notice,
  Plugin
} from "obsidian";
import { ContextWriterController } from "./app/ContextWriterController";
import { ChatService } from "./chat/ChatService";
import { VIEW_TYPE_CONTEXT_WRITER } from "./constants";
import { MarkdownEditorTracker } from "./editor/MarkdownEditorTracker";
import { RequestCoordinator } from "./llm/RequestCoordinator";
import { SessionStore } from "./session/SessionStore";
import { loadPluginData, SaveScheduler } from "./session/persistence";
import { ContextWriterSettingsTab } from "./settings/SettingsTab";
import { confirmPrivacyNotice } from "./ui/PrivacyModal";
import { ChatView } from "./view/ChatView";

export default class ContextWriterPlugin extends Plugin {
  public sessions!: SessionStore;
  private requests!: RequestCoordinator;
  private tracker!: MarkdownEditorTracker;
  private controller!: ContextWriterController;
  private saves!: SaveScheduler;

  public async onload(): Promise<void> {
    this.sessions = new SessionStore(loadPluginData(await this.loadData()));
    this.requests = new RequestCoordinator();
    this.tracker = new MarkdownEditorTracker(this.app);
    const chat = new ChatService(this.sessions, this.requests);
    this.controller = new ContextWriterController(
      this.app,
      this.sessions,
      this.tracker,
      chat,
      () => confirmPrivacyNotice(this.app)
    );
    this.saves = new SaveScheduler(this, () => this.sessions.getData());
    this.sessions.subscribe(() => this.saves.schedule());

    this.registerView(
      VIEW_TYPE_CONTEXT_WRITER,
      (leaf) => new ChatView(leaf, this.controller)
    );
    this.addSettingTab(new ContextWriterSettingsTab(this.app, this));

    this.addRibbonIcon("message-square-text", "打开 Context Writer", () => {
      void this.activateView();
    });
    this.addCommand({
      id: "open-context-writer",
      name: "打开写作讨论侧栏",
      callback: () => void this.activateView()
    });
    this.addCommand({
      id: "quote-selection-in-context-writer",
      name: "引用选文到写作讨论",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "q" }],
      editorCallback: (editor, context) => {
        const selection = editor.getSelection();
        if (!selection) {
          new Notice("请先在 Markdown 编辑器中选择文字");
          return;
        }
        const path = context.file?.path;
        if (!path) {
          new Notice("无法识别选文所属的 Markdown 文稿");
          return;
        }
        if (context instanceof MarkdownView) this.tracker.capture(context);
        this.controller.captureQuote(path, selection);
        void this.activateView();
      }
    });

    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      this.tracker.considerLeaf(leaf);
    }));
    this.registerEvent(this.app.workspace.on("file-open", () => {
      this.tracker.discover();
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.tracker.validate();
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      this.sessions.renamePathPrefix(oldPath, file.path);
    }));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      this.sessions.markOrphanedPrefix(file.path);
    }));

    this.app.workspace.onLayoutReady(() => {
      this.tracker.discover();
      const paths = new Set(this.app.vault.getMarkdownFiles().map(({ path }) => path));
      this.sessions.reconcileExistingPaths(paths);
    });
  }

  public onunload(): void {
    this.requests?.stopAll();
    void this.saves?.flush().catch((error: unknown) => {
      console.error("Context Writer failed to save plugin data", error);
    });
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_CONTEXT_WRITER);
  }

  private async activateView(): Promise<void> {
    const leaf = await this.app.workspace.ensureSideLeaf(
      VIEW_TYPE_CONTEXT_WRITER,
      "right",
      { active: true, reveal: true }
    );
    await this.app.workspace.revealLeaf(leaf);
  }
}
