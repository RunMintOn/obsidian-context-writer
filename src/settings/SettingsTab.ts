import { App, PluginSettingTab, Setting } from "obsidian";
import type ContextWriterPlugin from "../main";

export class ContextWriterSettingsTab extends PluginSettingTab {
  public constructor(app: App, private readonly plugin: ContextWriterPlugin) {
    super(app, plugin);
  }

  public display(): void {
    this.containerEl.empty();
    this.containerEl.createEl("h2", { text: "Context Writer 设置" });

    const settings = this.plugin.sessions.getSettings();
    new Setting(this.containerEl)
      .setName("API Base URL")
      .setDesc("OpenAI-compatible API 的 /v1 Base URL。")
      .addText((text) => text
        .setPlaceholder("http://127.0.0.1:18180/v1")
        .setValue(settings.apiBaseUrl)
        .onChange((value) => this.plugin.sessions.updateSettings({ apiBaseUrl: value.trim() })));

    new Setting(this.containerEl)
      .setName("API Key")
      .setDesc("以普通文本存储在插件 data.json 中，不提供系统级加密。")
      .addText((text) => {
        text.inputEl.type = "password";
        text.setValue(settings.apiKey).onChange((value) => this.plugin.sessions.updateSettings({ apiKey: value }));
      });

    new Setting(this.containerEl)
      .setName("模型")
      .addText((text) => text
        .setPlaceholder("deepseek-v4-flash-free")
        .setValue(settings.model)
        .onChange((value) => this.plugin.sessions.updateSettings({ model: value.trim() })));

    new Setting(this.containerEl)
      .setName("系统提示词")
      .setDesc("定义写作伙伴的默认讨论方式。")
      .addTextArea((text) => {
        text.inputEl.rows = 14;
        text.inputEl.addClass("context-writer-settings-prompt");
        text.setValue(settings.systemPrompt).onChange((value) => this.plugin.sessions.updateSettings({ systemPrompt: value }));
      });
  }
}
