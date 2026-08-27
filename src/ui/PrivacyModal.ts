import { App, Modal, Setting } from "obsidian";

export function confirmPrivacyNotice(app: App): Promise<boolean> {
  return new Promise((resolve) => {
    new PrivacyModal(app, resolve).open();
  });
}

class PrivacyModal extends Modal {
  private settled = false;

  public constructor(app: App, private readonly resolve: (accepted: boolean) => void) {
    super(app);
  }

  public onOpen(): void {
    this.titleEl.setText("发送前隐私提示");
    this.contentEl.createEl("p", {
      text: "当前文稿全文、当前写作会话历史、选文引用和本次问题将发送到你配置的模型服务。"
    });
    this.contentEl.createEl("p", {
      text: "API Key 和聊天记录存储在 Obsidian 插件 data.json 中，不具有系统级加密。"
    });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("取消").onClick(() => this.close()))
      .addButton((button) => button
        .setButtonText("了解并发送")
        .setCta()
        .onClick(() => {
          this.settled = true;
          this.resolve(true);
          this.close();
        }));
  }

  public onClose(): void {
    this.contentEl.empty();
    if (!this.settled) this.resolve(false);
  }
}
