import { App, Modal, Notice, Setting } from "obsidian";

export class RequestPreviewModal extends Modal {
  public constructor(app: App, private readonly preview: string) {
    super(app);
  }

  public onOpen(): void {
    this.titleEl.setText("下一次请求预览");
    this.contentEl.createEl("p", {
      text: "这是按当前文稿、当前会话、选文引用、输入内容和设置生成的请求快照。预览不会创建会话、增加调用次数或发送网络请求。API Key 已隐藏。"
    });
    this.contentEl.createEl("pre", {
      cls: "context-writer-request-preview",
      text: this.preview
    });
    new Setting(this.contentEl)
      .addButton((button) => button
        .setButtonText("复制 JSON")
        .onClick(async () => {
          await navigator.clipboard.writeText(this.preview);
          new Notice("请求预览已复制");
        }))
      .addButton((button) => button.setButtonText("关闭").setCta().onClick(() => this.close()));
  }

  public onClose(): void {
    this.contentEl.empty();
  }
}
