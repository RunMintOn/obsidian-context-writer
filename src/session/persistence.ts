import type { Plugin } from "obsidian";
import { PLUGIN_DATA_SCHEMA_VERSION } from "../constants";
import type { PluginData, PluginSettings, ReasoningEffort } from "../types";
import { createEmptyPluginData, DEFAULT_SETTINGS } from "./defaults";

export function loadPluginData(raw: unknown): PluginData {
  if (!isRecord(raw)) return createEmptyPluginData();
  const source = raw as Partial<PluginData>;
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(isRecord(source.settings) ? source.settings : {})
  } as PluginSettings;
  const legacyEffort = settings.reasoningEffort as string;
  settings.reasoningEffort = isReasoningEffort(legacyEffort)
    ? legacyEffort
    : "none";
  return {
    schemaVersion: PLUGIN_DATA_SCHEMA_VERSION,
    settings,
    sessions: isRecord(source.sessions) ? source.sessions : {},
    sessionIndex: isRecord(source.sessionIndex)
      ? {
          sessionIdsByPath: isRecord(source.sessionIndex.sessionIdsByPath)
            ? source.sessionIndex.sessionIdsByPath
            : {},
          selectedSessionIdByPath: isRecord(source.sessionIndex.selectedSessionIdByPath)
            ? source.sessionIndex.selectedSessionIdByPath
            : {}
        }
      : { sessionIdsByPath: {}, selectedSessionIdByPath: {} }
  } as PluginData;
}

function isReasoningEffort(value: string): value is ReasoningEffort {
  return ["none", "low", "medium", "high", "xhigh", "max"].includes(value);
}

export class SaveScheduler {
  private timer: number | null = null;
  private saveChain: Promise<void> = Promise.resolve();

  public constructor(
    private readonly plugin: Plugin,
    private readonly snapshot: () => PluginData,
    private readonly delayMs = 400
  ) {}

  public schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.enqueue();
    }, this.delayMs);
  }

  public async flush(): Promise<void> {
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
      this.enqueue();
    }
    await this.saveChain;
  }

  private enqueue(): void {
    const data = this.snapshot();
    this.saveChain = this.saveChain
      .catch(() => undefined)
      .then(() => this.plugin.saveData(data));
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
