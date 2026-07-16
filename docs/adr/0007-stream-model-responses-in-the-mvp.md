# Stream model responses in the MVP

The MVP displays model output incrementally rather than waiting for a complete response. It uses standard `fetch()` with a tested SSE parser and one `AbortController` per request because Obsidian’s public `requestUrl()` API exposes only complete response bodies. Fetch access to the local Gateway is an early feasibility gate: CORS, CSP, HTTP loopback, streaming flush, abort, and concurrency must be proven in the target Obsidian Desktop environment, and private Electron/Node/Obsidian APIs must not be used to bypass a failure.
