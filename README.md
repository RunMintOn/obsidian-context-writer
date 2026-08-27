# Context Writer

Context Writer is a desktop-only Obsidian plugin for discussing the latest state of the Markdown manuscript you are editing. Each request includes the active writing session history and the complete latest manuscript.

## MVP capabilities

- Right-sidebar writing discussion
- Multiple independent sessions per manuscript
- Latest unsaved editor content included on every request
- Streaming OpenAI-compatible Chat Completions with stop support
- Per-request reasoning effort selector: none (field omitted), low, medium, high, xhigh, or max
- Concurrent requests across different sessions
- `Ctrl/Cmd + Shift + Q` to quote the current editor selection into the composer
- Session migration on file/folder rename or move
- Lost-session preservation and manual rebinding
- Local persistence through Obsidian plugin data

Context Writer does not modify manuscript text, search the Vault, use RAG, or provide inline completion.

## Local installation

1. Run `npm install` and `npm run build`.
2. Create `<vault>/.obsidian/plugins/context-writer/`.
3. Copy `main.js`, `manifest.json`, and `styles.css` into that directory.
4. Enable **Context Writer** under Obsidian → Settings → Community plugins.

## Model configuration

The development defaults target Free Model Gateway:

```text
Base URL: http://127.0.0.1:18180/v1
API Key: local-free-models
Model: deepseek-v4-flash-free
```

Streaming uses standard `fetch()` because Obsidian's public `requestUrl()` API does not expose response chunks. The Gateway must allow the Obsidian origin through CORS/OPTIONS and stream `POST /v1/chat/completions` as SSE. Context Writer does not use private Electron or Node APIs to bypass network security.

## Privacy

On first send, the plugin asks for confirmation before transmitting:

- the complete current manuscript;
- the active writing session history;
- an optional selected quote;
- the current request.

The API key, settings, and sessions are stored in the plugin's ordinary `data.json`. They are not protected by system-level encryption. Manuscript snapshots are not persisted by the plugin.

## Development

```bash
npm run typecheck
npm test
npm run build
```

The product specification is in [`obsidian-context-writer-prd.md`](obsidian-context-writer-prd.md). API research and runtime validation requirements are in [`docs/research/obsidian-context-writer-api-research.md`](docs/research/obsidian-context-writer-api-research.md).
