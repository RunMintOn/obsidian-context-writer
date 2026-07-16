# Obsidian Context Writer API 技术可行性研究

- 研究范围：只覆盖会影响架构的外部事实，不设计完整产品，不实现代码。
- 目标平台：Obsidian Desktop。
- 首个测试服务：`http://127.0.0.1:18180/v1`，OpenAI-compatible Chat Completions，模型 `deepseek-v4-flash-free`。
- 资料状态：以 Obsidian API 当前公开类型、官方开发者文档、官方 sample plugin、OpenAI 官方 API 定义为主。Obsidian API commit：[`cc174432`](https://github.com/obsidianmd/obsidian-api/tree/cc1744324150c632416857c98964f87b1574a5fc)；OpenAI OpenAPI commit：[`db3e5319`](https://github.com/openai/openai-openapi/tree/db3e53198a66732cfe161339ea63bf36fc0137ad)。

## 架构结论

### 已确认

- **[官方保证]** `requestUrl()` 是无 CORS 限制的 HTTP/HTTPS 请求，但其公开响应模型只有完整的 `text`、`json`、`arrayBuffer`，没有 `ReadableStream`、reader 或 chunk 回调。因此它不适合实现增量 SSE UI。
  来源：[obsidian.d.ts `requestUrl`](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L5439-L5486)、[官方 requestUrl 文档](https://docs.obsidian.md/Reference/TypeScript+API/requestUrl)。
- **[官方保证/标准保证]** 浏览器 `fetch()` 的 `Response.body` 是可读流，可以用 `getReader()` 逐块读取，并用 `AbortController` 取消；OpenAI Chat Completions 的流式请求使用 `stream: true` 和 data-only SSE。
  来源：[WHATWG Streams/Fetch 的读取说明（MDN）](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams#consuming_a_fetch_as_a_stream)、[OpenAI 官方 Cookbook](https://github.com/openai/openai-cookbook/blob/512896a2e891c64c3722f816465d688a268b8ced/examples/How_to_stream_completions.ipynb)。
- **[官方保证]** `addCommand({ editorCallback })` 是公开的编辑器命令入口，回调直接收到 `Editor` 和编辑上下文；`Editor.getSelection()` 是公开 API。
  来源：[Editor 官方文档](https://docs.obsidian.md/Plugins/Editor/Editor)、[obsidian.d.ts `Command`](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L1775-L1822)。
- **[官方保证]** 自定义 `ItemView` 应通过 `registerView()` 注册；官方 Views 示例通过 `getLeavesOfType()` 复用已有 leaf，再用右侧 leaf 设置 view state 并 `revealLeaf()`。
  来源：[Obsidian Views 官方文档](https://docs.obsidian.md/Plugins/User+interface/Views)、[官方 sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin/blob/23c165fd362d4049330cb3edad6a52914ff2007a/src/main.ts#L41-L51)。
- **[官方保证]** Vault 的 `rename` 回调包含新文件对象和 `oldPath`；Vault 内移动使用公开的 rename/move API，也会产生 rename 语义。
  来源：[obsidian.d.ts `Vault`](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7337-L7592)。
- **[官方保证]** `loadData()`/`saveData()` 使用插件目录中的 `data.json`；API 没有公开的部分更新、大小、并发或加密保证。
  来源：[obsidian.d.ts `Plugin.loadData/saveData`](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L5048-L5066)。

### 存在限制

- **[研究建议，基于公开 API]** MVP 的流式路线只能先选标准 `fetch()`，而不是 `requestUrl()`。这条路线在 Desktop 上技术上可行，但 Obsidian 没有公开承诺“插件上下文中的 fetch 一定允许该 Gateway”；必须让 Gateway 正确处理 CORS/OPTIONS，并做真实集成测试。
- **[官方保证/推断]** Electron 默认 `webSecurity: true`、`allowRunningInsecureContent: false`；跨源 fetch 仍可能受到 CORS，若当前页面被视作安全来源，访问 HTTP 也可能触发 mixed-content 限制。不能因为地址是 loopback 就假设一定放行。
  来源：[Electron BrowserWindow webPreferences](https://www.electronjs.org/docs/latest/api/browser-window#webpreferences)、[Electron 安全指南第 6、8 节](https://www.electronjs.org/docs/latest/tutorial/security#6-do-not-disable-websecurity)。
- **[官方类型推断]** `getActiveViewOfType(MarkdownView)` 表示“当前 active view”；侧栏 ItemView 获得焦点后不能把它当作“最近使用的 Markdown 编辑器”持久可靠地查询。应在编辑器 leaf 活跃时保存运行时引用。
- **[工程建议]** `data.json` 适合小型设置和小规模会话元数据，不适合每个 token 都写入不断增长的完整历史。官方没有给出可依赖的容量阈值，因此迁移阈值只能是工程决策。

### 必须运行时验证

- Obsidian 当前 Desktop 版本中，插件执行 `fetch()` 时的实际 origin、CSP `connect-src`、HTTP loopback mixed-content 行为。
- Gateway 是否支持 `OPTIONS`、正确的 CORS 响应头、`POST /v1/chat/completions`、`text/event-stream`、任意 TCP chunk 边界、`[DONE]`、Abort 后断开，以及并发连接。
- `deepseek-v4-flash-free` 是否接受完整请求字段和实际返回格式，尤其是 `delta.content` 缺失/为空、错误帧和提前断开。
- Live Preview 中的 `editorCallback` 选区是否符合产品期待；公开 API 能拿到编辑器，但没有承诺视觉选区与 Markdown 原文映射的全部细节。
- 布局恢复、右侧栏获得焦点、重复打开同一文稿、关闭 leaf、外部文件改名等事件顺序。

### 不应使用

- **[不应使用]** Electron 内部对象、Node `http/fs` 私有接入、绕过 CORS 的内部 session/webRequest、关闭 `webSecurity` 或 `allowRunningInsecureContent`。
- **[不应使用]** 直接依赖 Obsidian 内部 CodeMirror 实例、未公开事件、内部 leaf ID 或内部 React/渲染对象。
- **[不应使用]** 把 `requestUrl()` 当作流读取 API，或把 `EventSource` 当作本请求的替代：标准 EventSource 构造器只接受 URL 和 `withCredentials` 等初始化项，不适合携带本请求所需的 POST JSON body 和自定义 Authorization header。[WHATWG EventSource 接口](https://html.spec.whatwg.org/multipage/server-sent-events.html#the-eventsource-interface)

## 1. Obsidian 中的流式 HTTP 请求

### 1.1 `requestUrl()` 的能力边界

`requestUrl()` 的官方签名是：

```ts
requestUrl(request: RequestUrlParam | string): RequestUrlResponsePromise
```

`RequestUrlParam` 只有 URL、method、headers、body、throw 等字段；`RequestUrlResponse` 暴露 `status`、`headers`、完整 `arrayBuffer`、完整 `json`、完整 `text`。返回 Promise 还只是这些完整结果的快捷 Promise，没有 `body`、`getReader()` 或逐 chunk callback。

**结论：**

- **[官方保证]** 它绕过 CORS，适合非流式 JSON 请求。
- **[官方类型推断]** 没有公开的逐 chunk 读取能力，也没有公开 SSE reader；等待 `text`/`json` 结束后再解析不能实现实时输出。
- **[未找到官方保证]** 不应根据内部实现猜测它是否底层使用了流；即使底层使用，也不能作为插件架构依赖。

来源：[obsidian.d.ts 5439–5486](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L5439-L5486)。

### 1.2 Desktop `fetch()`、CORS、mixed content、CSP

标准 Fetch API 对 `Response.body` 提供 `ReadableStream`；reader 的 `read()` 每次返回 `{ done, value }`，可以在流结束前消费数据，并可用 AbortController 取消。[标准 API 说明](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams#attaching_a_reader)支持这一点。

但这不等于 Obsidian 对插件网络策略作了专门保证：

1. **CORS**：`http://127.0.0.1:18180` 与 Obsidian 页面 origin 不同。`POST` JSON 加 `Authorization` 通常会触发 OPTIONS preflight；Gateway 需要按实际 `Origin` 返回 `Access-Control-Allow-Origin`，并允许 `POST`、`OPTIONS` 以及 `Content-Type, Authorization`。CORS 规范要求服务器通过这些响应头授权跨源读取。
   来源：[WHATWG Fetch CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol)、[MDN CORS preflight](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS#preflighted_requests)。
2. **mixed content**：Electron 文档说明默认不允许 HTTPS 页面加载 HTTP 资源。Obsidian 页面实际采用的 scheme/origin 是实现环境事实，本文不把它猜成某个固定值；必须在目标 Obsidian Desktop 版本中验证。
   来源：[Electron security 第 8 节](https://www.electronjs.org/docs/latest/tutorial/security#8-do-not-enable-allowrunninginsecurecontent)。
3. **CSP**：CSP 的 `connect-src` 可以限制 `fetch`/XHR/WebSocket 等连接。插件不能通过公开 Obsidian API 要求宿主放宽其 CSP；不要用 Electron `webRequest` 等内部方式绕过。
   来源：[Electron security 第 7 节](https://www.electronjs.org/docs/latest/tutorial/security#7-define-a-content-security-policy)。
4. **网络权限**：Desktop-only manifest 标志只表示插件平台范围，不等于网络许可或 CORS 豁免。`isDesktopOnly` 的公开定义见 [obsidian.d.ts](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L5129-L5141)。

**推荐的公开 API 路线：**

- 首选：标准 `globalThis.fetch()` + `Response.body` + 自己实现最小 SSE parser；在目标 Obsidian Desktop 上做 feature detection 和 Gateway 集成测试。
- 兼容降级：`requestUrl()` 做非流式完整响应。它可以验证 URL、模型和认证链路，但不能满足流式 UI。
- 没有找到一个同时满足“公开、受支持、无 CORS、可逐 chunk”的 Obsidian 专用 API。

**MVP 请求/停止建议：**

- 每次并发请求拥有独立的 `AbortController`，把 `controller.signal` 传给 fetch；不同会话不得共享 controller。
- “停止生成”只调用该请求的 `abort()`，并将请求状态从 `streaming` 转为 `aborted`；已显示的部分文本保留，并标记为未完成。
- `catch` 时用 `signal.aborted`/`AbortError` 与网络错误区分；不要把用户主动停止显示成服务端故障。
- 不要在每个 token 到达时调用 `saveData()`；应在完成、停止、错误或受控 debounce 时持久化。

**只能等待 Gateway 开启后确认的事项：**实际 origin/CSP/mixed content、OPTIONS 响应、是否真的按 SSE 及时 flush、连接是否被代理缓冲、Abort 是否会让 Gateway 停止计算、以及该 Free Model 对字段的兼容性。

## 2. 如何可靠识别当前 Markdown 文稿和编辑器

### 2.1 不要在侧栏点击时重新查询 active view

`getActiveViewOfType(MarkdownView)` 的公开说明是获取“currently active view of a given type”；它不是“最近一个 Markdown leaf”。当聊天 ItemView 或其他侧栏获得焦点时，当前 active view 可能是 ItemView，因此返回 `null`，或不再代表用户刚才编辑的 Markdown leaf。

另外，`getActiveFile()` 的官方说明是：当前 view 是 FileView 时返回其文件，否则返回最近活动文件。它只能帮助找文件，不能替代保存具体 MarkdownView/WorkspaceLeaf，也不能提供触发选区所在的编辑器。

来源：[Workspace API](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7920-L8037)。

### 2.2 应监听的公开事件

- **`active-leaf-change`**：当活跃 leaf 改变时，如果传入 leaf 的 `view instanceof MarkdownView`，更新 `lastMarkdownLeaf` 和路径。
- **`file-open`**：文稿在 leaf 中切换时更新路径；注意官方明确说它也可能对应新 leaf、已有 leaf 或 embed，因此不能单独当作编辑器焦点事件。
- **`layout-change`**：布局恢复、分屏变化、leaf 被重新创建后，重新验证运行时 leaf 引用；若引用失效，按路径在所有 leaf 中重新发现。
- **`window-close`**：Desktop popout 关闭时清理属于该窗口的运行时引用；如果 MVP 不支持 popout，可把它列为边界测试。
- **`editor-change`**：如果侧栏需要随编辑内容更新预览/文档版本，使用 Workspace 的公开事件；它不是识别焦点的替代品。

来源：[Workspace 事件类型](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L8068-L8177)。

### 2.3 推荐状态模型

建议把“当前文稿”拆成两个概念：

```text
lastMarkdownEditor（运行时、不可持久化）
  ├─ leaf: WorkspaceLeaf
  ├─ view: MarkdownView
  └─ path: string

conversationBinding（可持久化）
  ├─ conversationId: stable ID
  └─ documentPath: vault-relative path | null
```

规则：

1. Markdown leaf 获得焦点时更新 `lastMarkdownEditor`。
2. 聊天栏获得焦点时保留它，不重新用 active view 覆盖它。
3. 发送前验证 leaf 仍存在、view 仍是 `MarkdownView`、`view.file?.path` 仍与记录相符；无效时按 path 查找最近的 Markdown leaf，找不到则显示失联/无当前文稿。
4. 不持久化 `WorkspaceLeaf` 或 `MarkdownView` 对象。公开类型没有给出可作为长期文稿身份的 leaf ID；布局恢复后应重新发现对象。
5. 多 leaf/分屏/同一文稿重复打开时，MVP 定义“当前文稿”为**最近获得编辑焦点的 Markdown leaf 所显示的 path**。重复 leaf 不产生新的文稿身份；path 是会话绑定身份，leaf 只是本次编辑器来源。
6. 布局恢复期间允许短暂 `unknown`；`layout-change` 后重新绑定，不要在旧对象上继续读取 editor。

`Workspace.getMostRecentLeaf(root?)` 可以作为主工作区 fallback，但它返回的是最近 leaf，不保证该 leaf 一定是 MarkdownView，因此仍需类型和文件校验。[API 定义](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7960-L7978)。

### 2.4 生命周期边界

- 侧栏聚焦：`getActiveViewOfType(MarkdownView)` 可能失效；使用保存的 runtime leaf。
- 文件切换：`file-open` 先更新候选路径，随后以 leaf/view 校验结果为准。
- leaf 关闭：保存的对象不能再使用；通过 `layout-change` 或下一次 active-leaf-change 清空/重发现。
- 重复打开同 path：以最近焦点 leaf 为编辑器来源，conversation binding 仍按 path。
- 布局恢复：不要假设 `onload` 时所有 leaf 已稳定；用 `workspace.onLayoutReady()` 做初始扫描，并响应后续 `layout-change`。
- Obsidian 官方的事件注册建议是用 `Plugin.registerEvent()`，卸载时自动解除订阅。[Events 官方文档](https://docs.obsidian.md/Plugins/Events)。

## 3. 选文引用快捷命令

### 3.1 公开实现事实

`addCommand` 的 `editorCallback` 专门用于“用户在编辑器中”执行命令。官方文档和 sample plugin 都直接使用它；回调的 `Editor` 有 `getSelection()`，也有 `somethingSelected()` 可用来拒绝空选区。

推荐在回调内一次性捕获：

```text
selectionText = editor.getSelection()
sourcePath = ctx.file?.path
sourceView = ctx（若是 MarkdownView）
```

然后把这份不可变的 command payload 交给聊天栏：先打开/聚焦 ItemView，再附加文本。不要打开侧栏后再调用 `getActiveViewOfType()`，否则焦点已经改变，文稿身份和选区可能丢失。

来源：[Editor 官方文档](https://docs.obsidian.md/Plugins/Editor/Editor)、[Editor 类型](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L2438-L2462)、[sample plugin editorCallback](https://github.com/obsidianmd/obsidian-sample-plugin/blob/23c165fd362d4049330cb3edad6a52914ff2007a/src/main.ts#L41-L51)。

### 3.2 三种编辑/阅读模式

- **Source Mode：支持。** 这是公开 `Editor` 抽象明确覆盖的编辑场景。
- **Live Preview：可尝试支持，但需要运行时验收。** 公开 API 仍提供编辑器和 `editorCallback`；类型还公开了 `editorLivePreviewField` 来判断 Live Preview。但官方没有承诺所有视觉选区（特别是隐藏 Markdown 标记、嵌套语法、折叠/渲染元素）都按产品期望映射为原始 Markdown 字符串。
  来源：[editorLivePreviewField](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L2598-L2610)。
- **Reading View：不支持该 MVP 命令。** 它不是编辑器，`editorCallback` 不会提供可用 `Editor`；不要用 DOM 选择范围或内部 preview 对象冒充公开编辑器 API。

因此 MVP 最稳妥的产品约束是：**只保证 Markdown 编辑模式（Source Mode；若集成测试通过再声明 Live Preview），Reading View 不显示/不执行选文引用命令。**

## 4. ItemView + React 生命周期

### 4.1 注册和打开

1. `onload()` 中 `registerView(VIEW_TYPE, leaf => new ChatView(leaf))`。
2. 打开命令先调用 `workspace.getLeavesOfType(VIEW_TYPE)`。
3. 已有 leaf：复用它。
4. 没有 leaf：使用 `workspace.getRightLeaf(false)`，设置 `{ type: VIEW_TYPE, active: true }`，然后 `await workspace.revealLeaf(leaf)`。
5. 同一插件不得因为每次按钮点击都创建新 leaf；官方 Views 文档正是用 `getLeavesOfType()` 避免重复创建。

较新的公开类型还提供 `ensureSideLeaf(type, side, options)`（自 Obsidian 1.7.2 起），返回 `Promise<WorkspaceLeaf>`，可在选择 `minAppVersion` 后考虑使用：[obsidian.d.ts](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7980-L8008)。若为了兼容较老版本，使用官方 Views 示例的旧路线。

### 4.2 `getRightLeaf()` 的 null

当前公开签名是：

```ts
getRightLeaf(split: boolean): WorkspaceLeaf | null
```

因此代码必须处理 `null`，不能只照抄官方示例而假定永远非空。官方示例与当前类型之间存在一个小冲突：示例直接把结果赋给 `leaf`，而当前 `obsidian.d.ts` 明确可空。应以当前类型检查为准，并在无法取得右侧 leaf 时给出 Notice/错误。

来源：[类型定义](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7978-L7988)、[官方 Views 示例](https://docs.obsidian.md/Plugins/User+interface/Views)。

### 4.3 React root

- **`ItemView.onOpen()`**：清空/建立一个专属 `div`，在该节点上调用 `createRoot()` 并 render React App。不要把 root 挂在整个 `contentEl` 上后又让 Obsidian/插件其他代码改写其子树。
- **`ItemView.onClose()`**：先停止/标记仍属于该 view 的 UI 更新，调用 `root.unmount()`，清空或释放 mount node；同时取消该 view 自己拥有的请求和订阅。
- **插件卸载**：不要留下活动 fetch、定时器、全局 DOM listener 或 React root。事件使用 `registerEvent`/`registerDomEvent`；所有并发请求维护可取消句柄。
- **布局恢复**：Obsidian 可能重新调用 view factory；官方明确警告不要在插件中长期管理 view 引用，应通过 `getLeavesOfType()` 找当前实例。新的 ItemView 实例要在自己的 `onOpen` 创建新的 root。

来源：[Obsidian Views 生命周期](https://docs.obsidian.md/Plugins/User+interface/Views)、[View/ItemView 类型](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L3590-L3606)、[React `createRoot`/`unmount`](https://react.dev/reference/react-dom/client/createRoot#root-unmount)。

## 5. 文件生命周期与会话绑定

### 5.1 公开事件签名和语义

当前公开类型为：

```ts
vault.on('create', (file: TAbstractFile) => ...)
vault.on('delete', (file: TAbstractFile) => ...)
vault.on('rename', (file: TAbstractFile, oldPath: string) => ...)
```

`Vault.rename(file, newPath)` 的公开注释明确说它是“Rename or move a file”；因此 Vault 内文件移动在插件可见层面按 rename 处理。rename 回调的 `file.path` 是新路径，第二个参数是旧路径，足以迁移绑定。文件夹 rename 也可能影响其后代路径，若会话绑定的是文件 path，需要对旧目录前缀做迁移。

来源：[Vault API 7337–7592](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7337-L7592)。

### 5.2 推荐绑定模型

```text
Conversation {
  id: stable random ID
  documentPath: string | null
  status: linked | orphaned
  messages: ...
}
```

- 一个文稿 path 对应多个 conversation。
- 一个 conversation 同时最多绑定一个 path。
- path 消失时不要删除会话，改为 `orphaned`，允许手动重新绑定。
- rename 事件到达时按 `oldPath` 精确迁移；文件夹 rename 迁移路径前缀。
- delete 事件只把对应绑定标为失联；不要立即销毁历史。
- create 事件不自动把新文件绑定到旧会话，除非另有明确的用户操作。

### 5.3 启动、初始化和竞态

官方特别说明：`create` 在 Vault 首次加载时会对已有文件触发；如果不想收到这些启动 create 事件，应在 `workspace.onLayoutReady()` 内注册 handler。[Vault 类型注释](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L7560-L7592)。

这带来两个可选策略：

- **简单 MVP**：在 `onLayoutReady` 后读取 `vault.getMarkdownFiles()` 做一次当前路径校验，再注册 rename/delete handler。
- **更稳妥**：尽早注册事件，初始化期间把事件排队/合并，初始化扫描完成后按顺序应用；这样不依赖“扫描与订阅之间不会发生变化”的未保证假设。

官方没有找到“事件恰好一次”“不会重复”“不会与初始扫描交错”的保证。因此迁移逻辑应幂等：同一 oldPath→newPath 重复处理不会损坏绑定；持久化写入应串行化或使用版本号，避免 rename 与用户保存同时覆盖旧数据。

### 5.4 插件启动前发生的改名

公开 API 只给当前 Vault 状态和运行期间事件。插件未加载时发生的外部 rename 不会产生插件可接收的历史事件；而公开 `TFile` 身份主要是当前 vault-relative `path`，没有可依赖的跨改名稳定文件 ID。启动时可以扫描当前文件，但不能可靠证明“当前文件就是旧 path 对应的文件”。

**结论：**“启动前外部改名自动迁移”未找到官方可依赖保证。MVP 应保留失联会话，并提供手动重新绑定；不要用 basename、mtime 或内容相等冒充可靠身份。

## 6. 插件内部持久化

### 6.1 `loadData()` / `saveData()`

公开 API 说明数据存储在插件目录的 `data.json` 中。对单个 vault 来说，工程上通常对应 vault 配置目录下该插件目录的 `data.json`，但公开 API 没有承诺跨平台的绝对路径格式；插件不应自己拼绝对路径。

`saveData(data: any)` 接收整个 data 对象，没有 key-level update、事务、锁或 append API。

- **[官方保证]** 数据通过插件 `data.json` 读写。
- **[未找到官方保证]** 未找到官方对“每次 saveData 必定重写整个文件”的实现承诺；但由于 API 只接受完整对象，架构应按完整 payload 写入、整文件冲突风险来设计。
- **[未找到官方保证]** 未找到官方体积上限、并发写入顺序、崩溃原子性、fsync、版本冲突合并或系统级加密保证。

来源：[Plugin API](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L5048-L5066)。

### 6.2 对聊天历史是否合适

**MVP 推荐：可以使用，但要限制写入频率和规模。**

- 保存设置、会话元数据、少量消息历史。
- 每个会话只在消息完成、用户停止、错误或 debounce 后保存；不要每个 token 保存。
- 保存前串行化，避免并发请求同时读取旧快照再互相覆盖。
- 记录 schema version，启动时校验/迁移；坏数据要能降级为空历史而不是阻塞插件加载。
- API key 与会话记录都应视为普通本地文件内容：不打印、不放错误消息、不写入文章正文。

“适合”的规模没有官方数字。这里给出工程门槛而不是官方保证：如果总 payload 已达到几 MB、单次 save 有明显延迟，或会话数量/消息历史不断增长，就应迁移；一个实用的早期信号是约 **1–5 MB** 或几十个持续增长的会话，而不是等到数据损坏后再迁移。具体阈值应以真实 vault、Sync/备份配置和设备性能测量。

### 6.3 公开 API 下的替代方案

公开 API 没有一个“插件目录下多个私有文件、仍由 Obsidian 管理”的等价接口。

可选但有代价的公开路线是使用 `Vault.create/read/modify` 或公开 `DataAdapter`，把每个会话拆成 vault 内独立 JSON/Markdown 文件；`DataAdapter.process` 有“atomically read, modify, save”描述。[DataAdapter 类型](https://github.com/obsidianmd/obsidian-api/blob/cc1744324150c632416857c98964f87b1574a5fc/obsidian.d.ts#L2001-L2087)。但这会让聊天记录成为 vault 内容，可能出现在备份/同步/文件列表中，也不适合把 API key 放进去。

因此：

- **MVP**：`loadData/saveData`，限制历史和写频率。
- **历史变大后**：若接受 vault 文件暴露，使用每会话文件；若必须私有且高容量，则需要重新评估受支持的存储边界。不要在本研究范围内偷偷依赖 Node fs 或 Electron 私有路径。
- **安全含义**：未找到 Obsidian 官方保证插件数据系统级加密。API key 放入 `data.json` 的安全性等同于该 vault/配置文件的访问控制；若启用某种同步或备份，是否包含插件数据应按用户配置和官方同步产品实际行为测试，不能默认机密隔离。

## 7. OpenAI-compatible 流式协议

### 7.1 标准 Chat Completions 请求

最小请求形态是：

```json
{
  "model": "deepseek-v4-flash-free",
  "messages": [
    {"role": "system", "content": "..."},
    {"role": "user", "content": "..."}
  ],
  "stream": true
}
```

OpenAI 官方 OpenAPI 对 `POST /chat/completions` 声明：请求支持 `stream`，为 true 时响应是 `text/event-stream`；流式响应的对象是 `chat.completion.chunk`。相关定义：[endpoint](https://github.com/openai/openai-openapi/blob/db3e53198a66732cfe161339ea63bf36fc0137ad/openapi.yaml#L1985-L2160)、[`CreateChatCompletionRequest.stream`](https://github.com/openai/openai-openapi/blob/db3e53198a66732cfe161339ea63bf36fc0137ad/openapi.yaml#L32690-L32755)、[stream chunk schema](https://github.com/openai/openai-openapi/blob/db3e53198a66732cfe161339ea63bf36fc0137ad/openapi.yaml#L32968-L33100)。

`stream_options: {"include_usage": true}` 是可选字段，会产生最后一个 choices 为空、usage 有值的 chunk；中断时可能收不到该最后 usage chunk。[官方 schema](https://github.com/openai/openai-openapi/blob/db3e53198a66732cfe161339ea63bf36fc0137ad/openapi.yaml#L31098-L31145)。MVP 不需要 usage 时不要发送它，以减少 Gateway 兼容面。

### 7.2 SSE 处理

OpenAI 官方 Cookbook 将 Chat Completions 流描述为 data-only server-sent events，并明确要求从 `delta` 而不是最终 `message` 取内容：[How to stream completions](https://github.com/openai/openai-cookbook/blob/512896a2e891c64c3722f816465d688a268b8ced/examples/How_to_stream_completions.ipynb)。

最小 parser 应遵守 SSE 的标准，而不是假设每个网络 chunk 等于一条 JSON：

1. 用 `TextDecoder` 增量解码字节，保留跨 chunk 的不完整 UTF-8 字符。
2. 用 buffer 按 CRLF、LF 或 CR 识别行；网络 chunk 可能从任意字节/字符/行位置切开。
3. 空行表示一个 SSE event 完成；`data:` 行组成 event data。WHATWG 规定 event stream 为 UTF-8，行可用 CRLF/LF/CR 分隔。[WHATWG SSE 9.2.5–9.2.6](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream)。
4. `data: [DONE]` 是 OpenAI Chat Completions 的常见终止哨兵；官方 Cookbook/历史官方示例使用它，但 OpenAI 当前 Chat chunk schema 本身描述的是 JSON chunk，不把哨兵当作 chunk 对象。兼容 Gateway 必须实测，不应只凭 schema 假设它一定发送。
5. 对普通 data payload 做 JSON parse；对每个 `choices` 只追加 `typeof delta.content === "string"` 的内容。

### 7.3 `delta.content`、错误与中止

官方 chunk 示例展示了：首块可能只有 `role` 和空字符串，普通块有字符串内容，结束块是空 `delta` 并带 `finish_reason`；Cookbook 还明确说 delta 可以是 `{}`。因此：

- `choices` 可能为空（例如 include_usage 的最终块）；
- `choices[0].delta` 可能没有 `content`；
- `content` 可能是 `null` 或空字符串；
- 不能无条件执行 `text += chunk.choices[0].delta.content`。

建议把结果分成以下类别：

| 情况 | UI/持久化语义 |
|---|---|
| HTTP 非 2xx | 请求失败；先读可用错误 body，不把它当正常 assistant 消息 |
| 收到正常 chunks + `[DONE]`/合法结束 chunk | `completed`，保存完整回答 |
| 用户调用 AbortController | `aborted`；保留已收文本并标记中止 |
| fetch 抛 `AbortError` 且 signal 已 aborted | 用户中止，不显示网络故障 |
| 连接提前关闭，未收到终止哨兵/结束 chunk | `interrupted`；保留部分文本，但不能声称回答完整 |
| SSE JSON 错误帧/JSON parse 错误 | `protocol-error`；保留已收部分，显示可重试错误 |
| HTTP 200 后流中错误 | 不能按 HTTP 状态判断成功；按错误帧/提前关闭处理 |

已收到的部分回答**可以作为本地草稿安全保留**，但不能标记为完整 assistant answer，也不应在下一次请求中无提示地当作完整历史；记录 `completionStatus` 和错误/中止原因。

### 7.4 Gateway 最小兼容性测试

服务开启后，至少执行以下测试：

1. `POST /v1/chat/completions` 路径拼接和 model 名称。
2. 非流式 `stream:false` 的基本 JSON 作为基线。
3. 流式 200 的 `Content-Type: text/event-stream`，并确认服务及时 flush，而不是结束后一次性发送。
4. CORS preflight：OPTIONS、Origin、Authorization、Content-Type、POST。
5. 首块只有 role/空 content。
6. `delta.content` 缺失、`null`、空字符串。
7. 正常多块文本和 finish_reason。
8. `[DONE]` 是否存在、大小写/空白是否符合预期。
9. 把一条 SSE 行切成多个网络 chunk；把 UTF-8 多字节字符切跨 chunk。
10. CRLF、LF 两种行尾；必要时测试多个 `data:` 行。
11. HTTP 401/400/500 及错误 JSON。
12. HTTP 200 后发送协议错误帧或提前断开。
13. AbortController 中止后，客户端 UI 和 Gateway 是否都停止/关闭。
14. 同时发起两个不同会话请求，确认响应不会交叉且可独立停止。
15. 长文稿/长历史、空选区、模型拒绝或服务超时等边界。

## 来源冲突与证据等级

1. **Obsidian Views 示例 vs 当前类型**：官方 Views 示例对 `getRightLeaf(false)` 不做 null 检查；当前 `obsidian.d.ts` 签名是 `WorkspaceLeaf | null`。本研究按当前公开类型处理，并把示例视为缺少防御代码，而不是把类型改成非空。
2. **`editorCallback` 示例 vs 当前类型**：sample/documentation 常把第二参数写成 `MarkdownView`；当前类型是 `MarkdownView | MarkdownFileInfo`。MVP 需要 `ctx.file`/`ctx instanceof MarkdownView` 校验，不能盲目假设 union 的每个值都有完整 view。
3. **OpenAI 文档导航**：当前官方 Streaming guide 更集中于 Responses API 的语义事件，而 Chat Completions 的兼容性仍由 Chat endpoint 的 OpenAPI schema 和官方 Cookbook 的 legacy Chat 示例覆盖。两者不是同一种 wire format；本插件明确选择 Chat Completions，因此按 `delta`/data-only SSE 实现，并把 Gateway 实测作为最终依据。
4. **证据等级标记**：`[官方保证]` 表示官方文档或公开类型直接声明；`[官方类型推断]` 表示由签名/注释推导出的安全边界；`[标准/第三方资料]` 表示 WHATWG、Electron、React 或 MDN 的平台事实；`[工程建议]` 表示本项目为降低风险做出的选择；成熟第三方 Obsidian 插件本研究未用作 API 保证来源。

## 实施前检查清单

1. 确定 `minAppVersion`，决定使用 `getRightLeaf` 兼容路线还是 `ensureSideLeaf`。
2. 在目标 Obsidian Desktop 中记录插件页面的实际 origin、CSP 和 Electron 版本。
3. 用真实 Gateway 验证 fetch CORS、OPTIONS 和 HTTP loopback mixed-content。
4. 确认 `fetch`、`Response.body`、`ReadableStream.getReader`、`AbortController` 均可用。
5. 完成非流式请求基线，再启用 `stream:true`。
6. 完成 SSE parser 的任意 chunk 边界、UTF-8、CRLF/LF 测试。
7. 明确 `[DONE]`、finish_reason、空 choices 和缺失 content 的处理。
8. 为每个并发请求创建独立 AbortController，并验证停止不会影响其他会话。
9. 注册 `active-leaf-change`、`file-open`、`layout-change`，并测试侧栏聚焦后仍跟随最后编辑器。
10. 用 `editorCallback` 在 Source Mode 捕获 path 和 selection，再打开侧栏；不重新查询 active view。
11. 明确 Live Preview 是否纳入 MVP；Reading View 排除选文命令。
12. ItemView 在 `onOpen` 创建 React root，在 `onClose` 调用 `root.unmount()`。
13. rename/delete/启动扫描使用幂等迁移，覆盖文件夹移动和初始化事件。
14. 会话使用稳定 ID、path 绑定和 orphaned 状态；不依赖启动前改名自动识别。
15. 为 `data.json` 设置 schema version、串行保存和增长监测；达到工程阈值后再评估拆分存储。
