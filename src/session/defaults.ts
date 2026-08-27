import { DEFAULT_SYSTEM_PROMPT, PLUGIN_DATA_SCHEMA_VERSION } from "../constants";
import type { PluginData, PluginSettings } from "../types";

export const DEFAULT_SETTINGS: PluginSettings = {
  apiBaseUrl: "http://127.0.0.1:18180/v1",
  apiKey: "local-free-models",
  model: "deepseek-v4-flash-free",
  reasoningEffort: "none",
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  privacyNoticeAccepted: false
};

export function createEmptyPluginData(): PluginData {
  return {
    schemaVersion: PLUGIN_DATA_SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    sessions: {},
    sessionIndex: {
      sessionIdsByPath: {},
      selectedSessionIdByPath: {}
    }
  };
}
