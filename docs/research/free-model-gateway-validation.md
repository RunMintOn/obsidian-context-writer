# Free Model Gateway validation

Validated against the local service at `http://127.0.0.1:18180/v1` during MVP implementation.

## Passed outside Obsidian

- `GET /v1/models` with bearer authentication returned `deepseek-v4-flash-free`.
- Non-streaming `POST /v1/chat/completions` returned HTTP 200 and a standard assistant message.
- CORS preflight returned HTTP 204 with `Access-Control-Allow-Origin: *`, allowed `authorization, content-type`, and allowed `GET, POST, OPTIONS` for tested origins.
- Streaming returned HTTP 200 with `text/event-stream`, flushed many network chunks before completion, included `finish_reason`, and ended with `data: [DONE]`.
- Initial chunks may contain `delta.content: null` and `reasoning_content`; the MVP parser correctly ignores non-string content and does not expose reasoning content.
- `AbortController` caused the active stream read to reject with `AbortError`.
- Two streaming requests completed concurrently without client-side response crossover.
- Invalid credentials returned HTTP 401 JSON; an unknown model returned HTTP 404 JSON. Both use `{ "error": { "message": ... } }`.
- `reasoning_effort` accepted `low`, `medium`, `high`, `xhigh`, and `max`; omitting the field also succeeded. A deliberately invalid value returned HTTP 400, so the UI exposes only the validated values and uses omission for “default”. Acceptance proves protocol compatibility, not that every level produces a measurably different reasoning depth for every prompt.

## Still requires Obsidian runtime validation

The public API research found no Obsidian guarantee for plugin-context `fetch()`. A real loaded plugin must still confirm:

- the actual Obsidian origin is accepted;
- CSP and HTTP-loopback mixed-content policy permit the request;
- the sidebar renders streamed chunks and stop works;
- focusing the sidebar preserves the most recently focused Markdown editor;
- Source Mode selection capture opens the sidebar with the correct quote.
