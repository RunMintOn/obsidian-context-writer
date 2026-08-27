# PRD：Obsidian Context Writer

> 工作名称：Obsidian Context Writer  
> 版本：0.2  
> 状态：MVP Revised Draft  
> 日期：2026-07-17  
> 目标读者：产品负责人、开发者、Coding Agent  
> 核心原则：先实现一条最短、完整、可验证的写作对话链路，不提前引入 RAG、Agent、Diff 或复杂记忆系统。

---

## 0. Coding Agent 执行摘要

### 0.1 本次只实现什么

构建一个本地个人使用的 Obsidian Desktop 插件，使用户能够：

1. 在右侧边栏与 AI 进行写作讨论；
2. 每篇 Markdown 文稿可以拥有多个独立写作会话；
3. 每次发送时，自动把以下上下文发送给模型：
   - 固定系统提示词；
   - 当前文稿会话的完整历史；
   - 当前文稿的最新完整内容；
   - 本次用户问题；
4. 使用 `documentVersion` 表示 AI 见过的文稿快照版本；
5. 使用 `callIndex` 表示该文稿会话中的调用序号；
6. 通过快捷命令把编辑器选文引用到聊天输入区，用户补充问题后手动发送；
7. 分别流式显示模型提供的思考内容与最终回答，支持停止生成；
8. 不同会话可以并发请求，同一会话同时只允许一个请求；
9. 文件重命名或移动时迁移会话绑定；失联会话可手动重新绑定；
10. 重启 Obsidian 后恢复设置、会话和文稿绑定。

### 0.2 明确不要实现什么

本阶段禁止主动加入：

- Vault 语义搜索；
- RAG、Embedding、向量数据库；
- MCP、工具调用、Agent；
- 自动相关性判断；
- 历史总结或长期记忆；
- 文档 Diff；
- 自动或主动 Ghost Text / 内联补全；
- 选区改写工作流；
- 将 AI 回答直接插入正文；
- 多文稿联合上下文；
- 自动截断文稿且不告知用户；
- 复杂状态管理框架。

### 0.3 推荐技术路线

- 基础仓库：Obsidian 官方 Sample Plugin；
- UI：React + Obsidian `ItemView`；
- 持久化：Obsidian `loadData()` / `saveData()`；
- 模型：OpenAI-compatible Chat Completions 接口；
- MVP 模型接入：本地 Free Model Gateway，OpenAI-compatible Chat Completions；
- 流式传输：标准 `fetch()` + SSE parser + `AbortController`；`requestUrl()` 仅可作为非流式诊断降级，不能用于增量 UI；
- 平台：Obsidian Desktop，本地个人使用；
- 新建干净代码库，参考现有开源项目的局部实现，不直接 Fork 大型 AI 插件。

---

# 1. 产品背景

用户经常在 Obsidian 中写文稿，但存在以下问题：

- 脑中有模糊想法，却不知道如何组织成语言；
- 需要在 Obsidian 和浏览器 AI 对话窗口之间频繁切换；
- 浏览器中的 AI 不知道当前文稿内容；
- 用户必须手工复制文稿、解释上下文，再把答案复制回来；
- 文稿在对话过程中持续变化，AI 容易基于旧状态继续回答。

本产品的核心价值不是“在 Obsidian 中嵌一个聊天网页”，而是：

> 让 AI 在每一次调用时自动看到当前文稿的最新完整状态，同时保留此前讨论过程。

---

# 2. 产品目标

## 2.1 MVP 目标

用户能够在不离开 Obsidian 的情况下：

- 围绕当前文稿和 AI 连续讨论；
- 让 AI 自动获得最新文稿全文；
- 保留同一文稿下的完整聊天历史；
- 选中文稿局部内容并快捷引用到聊天栏继续提问；
- 切换文稿时自动切换对应会话。

## 2.2 成功标准

MVP 满足以下条件即可认为核心假设通过：

1. 用户不需要手工复制当前文稿给 AI；
2. 用户编辑文稿后再次提问，AI 收到的是最新全文；
3. 文稿 A 和文稿 B 的历史互不混淆，同一文稿可建立多个会话；
4. 选中文字后可通过快捷键带入聊天栏，且不会自动发送；
5. 流式回答可停止，不同会话并发时不会串线；
6. 重命名/移动保持绑定，失联会话可手动重新绑定；
7. 重启 Obsidian 后会话仍可恢复；
8. 用户能明确看到当前绑定文稿、当前会话、文稿版本和调用次数。

---

# 3. 产品原则

## 3.1 当前文稿是权威状态

历史对话可能基于旧文稿生成。

每次调用注入的 `CURRENT_DOCUMENT` 是当前文稿的最新完整状态。若历史对话与当前文稿冲突，以当前文稿为准。

## 3.2 MVP 不判断“相关性”

同一文稿会话中的所有用户消息和 AI 回答原样保留。

系统不判断：

- “今天天气怎么样”是否与文稿相关；
- 某个建议是否已经被采纳；
- 某条历史是否应该删除；
- 用户为什么提出某个问题。

只有用户主动清空会话时才删除历史。

## 3.3 每次调用动态重建上下文

不把文稿内容永久复制进每一轮历史。

每次发送时：

1. 读取当前文稿全文；
2. 计算文稿哈希；
3. 必要时更新文稿版本；
4. 读取该文稿的历史会话；
5. 动态构造模型请求。

## 3.4 简单优先

在真实问题出现前，不提前解决：

- 超长历史压缩；
- 超长文稿摘要；
- 多文档检索；
- Diff；
- 自动记忆；
- 智能筛选。

对于上下文超限，MVP 应明确报错，而不是静默丢弃文稿或历史。

---

# 4. 用户与核心对象

## 4.1 用户

正在 Obsidian 中撰写或修改 Markdown 文稿的人。

## 4.2 当前文稿 `Manuscript`

最近获得编辑焦点的 Markdown leaf 所显示的文件；聊天侧栏获得焦点后仍保持该文稿，直到另一 Markdown leaf 获得编辑焦点。

MVP 使用文件路径作为文稿身份：

```ts
type ManuscriptPath = string; // vault-relative path
```

示例：

```text
Writing/工具为什么制造更多工作.md
```

## 4.3 写作会话 `WritingSession`

每个会话拥有稳定 ID；一篇文稿可绑定多个会话，一个会话同一时间最多绑定一篇文稿。路径不存在时会话进入 `orphaned`，但 `manuscriptPath` 保留最后绑定路径供管理界面显示，历史不会删除。

```ts
type SessionId = string;
type SessionBindingStatus = "linked" | "orphaned";

interface WritingSession {
  id: SessionId;
  manuscriptPath: ManuscriptPath;
  bindingStatus: SessionBindingStatus;
  documentVersion: number;
  callIndex: number;
  lastDocumentHash: string | null;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}
```

## 4.4 文稿会话索引 `ManuscriptSessionIndex`

```ts
interface ManuscriptSessionIndex {
  sessionIdsByPath: Record<ManuscriptPath, SessionId[]>;
  selectedSessionIdByPath: Record<ManuscriptPath, SessionId | null>;
}
```

会话不能再以文件路径作为自身 ID。重新绑定只改变 `manuscriptPath` 和索引，不合并或覆盖历史。

## 4.5 聊天消息 `ChatMessage`

```ts
type ChatRole = "user" | "assistant";

type ChatMessageStatus =
  | "pending"
  | "streaming"
  | "complete"
  | "aborted"
  | "interrupted"
  | "error";

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;

  // 本消息属于哪次调用
  callIndex: number;

  // 本次调用基于哪个文稿版本
  basedOnDocumentVersion: number;

  status: ChatMessageStatus;
  selectionQuote?: SelectionQuote; // 只用于 user 消息
  reasoningContent?: string; // 仅运行时显示，持久化快照必须移除
  createdAt: number;
}
```

## 4.6 选文引用 `SelectionQuote`

```ts
interface SelectionQuote {
  text: string;
  sourcePath: ManuscriptPath;
}
```

选文引用是发送前的不可变文本快照，不追踪行号、字符位置或后续正文变化，不自动触发模型调用。

## 4.7 插件设置 `PluginSettings`

```ts
interface PluginSettings {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort: "none" | "low" | "medium" | "high" | "xhigh" | "max";
  systemPrompt: string;
}
```

第一版不加入 temperature、top_p、max_tokens 等高级参数。聊天输入区提供思考等级选择：none（不发送字段）、低、中、高、超高、最大；非 none 值通过 OpenAI-compatible `reasoning_effort` 发送。

默认本地测试配置：

```text
Base URL: http://127.0.0.1:18180/v1
API Key: local-free-models
Model: deepseek-v4-flash-free
```

---

# 5. 核心交互模式

## 5.1 主界面：右侧聊天栏

右侧边栏是 MVP 的主交互界面。

```text
┌────────────────────────文稿编辑区────────────────────────┬──── AI 写作助手 ────┐
│                                                         │ 当前文稿：文稿 A     │
│ # 工具为什么制造更多工作                               │ 文档版本：v7         │
│                                                         │ 调用次数：12         │
│ 很多效率工具的问题在于……                               │                      │
│                                                         │ 用户：我想表达……    │
│                                                         │                      │
│                                                         │ AI：可以这样说……    │
│                                                         │ [复制]               │
│                                                         │                      │
│                                                         │ ┌──────────────────┐ │
│                                                         │ │ 输入你的想法……   │ │
│                                                         │ └──────────────────┘ │
│                                                         │          [发送]      │
└─────────────────────────────────────────────────────────┴──────────────────────┘
```

## 5.2 侧栏顶部状态

固定显示：

- 当前文稿名称；
- 当前文档版本；
- 当前会话调用次数。

示例：

```text
工具为什么制造更多工作.md
会话：讨论整体结构
文档版本 v7 · 调用 12 次
```

同一文稿存在多个会话时，顶部提供简单的会话选择、新建和管理入口。具体默认选择策略按实现最简单且可预测的方案处理，不自动合并历史。

## 5.3 消息列表

消息按时间顺序显示。

每条 AI 消息提供：

- `复制`

后续版本再加入：

- 替换当前选区；
- 重新生成；
- 以内联预览方式插入。

## 5.4 输入框

交互规则：

- `Enter`：发送；
- `Shift + Enter`：换行；
- 空输入不可发送；
- 同一会话请求期间禁用重复发送，其他会话仍可发送；
- 流式期间按钮显示“停止”；
- 请求失败时显示错误和“重试”；
- 输入内容在请求失败后不应丢失。
- 输入区允许为下一次请求选择思考等级；生成期间禁用修改。

## 5.5 文稿切换

规则：

> 最近获得编辑焦点的 Markdown 文件，就是聊天栏当前跟随的文稿。

示例：

```text
打开文稿 A → 显示 A 的会话区域
切换文稿 B → 显示 B 的会话区域
返回文稿 A → 恢复 A 的会话和未发送草稿
```

侧栏始终跟随最近获得编辑焦点的 Markdown leaf，不提供锁定。侧栏自身获得焦点后，不得把聊天 ItemView 误判为当前文稿。

切换时在顶部短暂显示：

```text
已切换到：文稿 B.md
```

## 5.6 没有激活 Markdown 文件

若当前没有可编辑 Markdown 文件：

- 显示空状态；
- 禁用输入框；
- 提示“请先打开一篇 Markdown 笔记”。

## 5.7 清空会话

侧栏菜单提供“清空当前文稿会话”。

必须二次确认：

```text
清空后无法恢复。当前文稿内容不会被删除。
```

## 5.8 选文引用

```text
在 Markdown 编辑器选中文字
→ 执行快捷命令
→ 捕获触发时的 sourcePath 和 selectionText
→ 打开或聚焦聊天栏
→ 在输入框上方显示引用卡片
→ 用户补充问题并手动发送
```

- MVP 保证 Source Mode；Live Preview 通过真实验收后再声明支持；Reading View 不支持该命令；
- 空选区不创建引用；
- 引用可在发送前移除；
- 引用只聚焦当前问题，模型仍收到当前文稿全文。

## 5.9 失联会话与重新绑定

会话管理界面列出原路径不存在的失联会话，至少显示旧路径、更新时间和消息摘要。用户可将其重新绑定到任意现存 Markdown 文稿；目标文稿已有其他会话时，失联会话作为额外会话加入，不合并、不覆盖。

---

# 6. 版本与调用编号

## 6.1 `documentVersion`

`documentVersion` 在每个写作会话内独立计算，表示：

> AI 实际见过的当前文稿快照序号。

它不代表每一次键盘输入，也不代表 Obsidian 文件版本。

## 6.2 更新时机

只在用户发送请求时检查。

伪代码：

```ts
function prepareDocumentVersion(
  session: WritingSession,
  currentContent: string
): number {
  const currentHash = stableHash(currentContent);

  if (session.lastDocumentHash === null) {
    session.documentVersion = 1;
    session.lastDocumentHash = currentHash;
    return session.documentVersion;
  }

  if (session.lastDocumentHash !== currentHash) {
    session.documentVersion += 1;
    session.lastDocumentHash = currentHash;
  }

  return session.documentVersion;
}
```

行为示例：

```text
第一次调用：
hash = abc
documentVersion = 1

用户修改文稿二十次，但没有调用 AI：
documentVersion 不变化

第二次调用：
hash = xyz
documentVersion = 2

用户未修改文稿，继续提问：
documentVersion 仍为 2
```

## 6.3 `callIndex`

每次用户发起一次模型请求：

```ts
session.callIndex += 1;
```

即使文稿没有变化，调用编号也继续增长。

## 6.4 请求失败

推荐行为：

1. 点击发送时立即分配新的 `callIndex`；
2. 用户消息持久化，assistant 占位消息状态为 `pending`；
3. 首个内容 chunk 到达后 assistant 状态变为 `streaming`；
4. 成功后标为 `complete`；用户停止后保留部分文本并标为 `aborted`；连接提前结束标为 `interrupted`；
5. 失败后保留用户消息和已收到的部分 assistant 文本，并记录错误状态；
6. 点击重试创建新的调用编号，不覆盖原调用。

这样日志和 UI 行为最明确。

---

# 7. 上下文组装

## 7.1 概念顺序

每次调用包含：

```text
1. 固定系统提示词
2. 当前文稿会话的完整历史
3. 当前文稿最新完整内容
4. 可选的选文引用
5. 当前用户问题
```

## 7.2 推荐 API 消息结构

为了避免连续两个 `user` role，实际发送时推荐：

```ts
[
  {
    role: "system",
    content: SYSTEM_PROMPT
  },

  ...historicalMessages,

  {
    role: "user",
    content: CURRENT_DOCUMENT_QUOTE_AND_REQUEST_ENVELOPE
  }
]
```

最后一个用户消息内部包含：

```text
[CURRENT_DOCUMENT]
...

[CURRENT_REQUEST]
...
```

概念上仍然是“当前文稿在当前问题之前”。

`historicalMessages` 必须是当前调用开始前的历史，或显式过滤 `callIndex < currentCallIndex`。点击发送后即使已把当前 user 消息写入 Session，也不能再把它同时作为历史发送，否则当前问题会重复两次。pending assistant 占位消息不进入请求。

## 7.3 历史消息格式

历史继续使用原始 `user` / `assistant` role，但在正文前增加低成本元数据：

```text
[CALL 3 | BASED_ON_DOCUMENT_VERSION 2 | STATUS COMPLETE]

我想表达工具本身也会产生维护成本。
```

AI 回答：

```text
[CALL 3 | BASED_ON_DOCUMENT_VERSION 2 | STATUS COMPLETE]

可以把它概括为……
```

`aborted` / `interrupted` 的部分回答保留在后续历史中，但必须以对应状态标记，不能伪装成完整回答。空的 error/pending assistant 消息不发送给模型。

## 7.4 当前文档包格式

```text
[CURRENT_DOCUMENT]

manuscript_path: Writing/工具为什么制造更多工作.md
document_version: 7
call_index: 12

以下是当前文稿的最新完整内容。
它是文稿当前状态的唯一权威来源。
如果此前对话与它冲突，以此处内容为准。

--- BEGIN CURRENT DOCUMENT ---

# 工具为什么制造更多工作

很多效率工具的问题在于……

--- END CURRENT DOCUMENT ---

[CURRENT_REQUEST]

我想表达：工具节省的时间必须大于学习和维护工具付出的成本。
```

存在选文引用时，在请求前加入：

```text
[SELECTED_QUOTE]

以下文字是用户本次主动引用的讨论焦点；它是文本快照，不代表独立文稿。

工具节省的时间必须大于学习和维护工具付出的成本。
```

## 7.5 固定系统提示词草案

```text
你是嵌入 Obsidian 的写作伙伴。

你的任务是结合用户与 AI 的历史讨论，以及当前文稿的最新完整内容，
帮助用户澄清、组织、续写和表达思想。

每次请求都会提供：
1. 此前的对话历史；
2. CURRENT_DOCUMENT，即当前文稿的最新完整状态；
3. 可选的 SELECTED_QUOTE，即本次问题的局部讨论焦点；
4. 当前用户请求。

规则：
- CURRENT_DOCUMENT 永远优先于历史对话中对文稿状态的描述。
- 历史回答可能基于旧版本文稿生成。
- 你看不到未提供的旧文稿版本，不要猜测具体修改内容。
- 历史中的 AI 建议不等于已经写入正文；以 CURRENT_DOCUMENT 实际内容为准。
- SELECTED_QUOTE 只表示用户希望聚焦的当前文稿片段，不是另一篇文稿。
- 使用与用户一致的语言回答。
- 默认帮助用户讨论、澄清和组织思路；只有用户明确要求成稿时才输出可直接使用的正文。
```

## 7.6 不持久化当前文稿副本

`CURRENT_DOCUMENT` 只在请求时动态注入，不加入聊天历史。选文引用随对应用户消息持久化一次，后续作为历史消息的一部分保留，不重复保存正文位置。

持久化的数据只包括：

- 文件路径；
- 最后一次文档哈希；
- 文档版本；
- 调用编号；
- 用户与 AI 消息。

这样可避免同一文稿全文在每一轮历史中重复。

## 7.7 上下文过长

MVP 行为：

- 不静默截断；
- 不自动总结；
- 不自动删除历史；
- 显示明确错误，包括：
  - 当前估算字符数或 token 数；
  - 模型上下文上限（若可获得）；
  - 建议用户清空会话、缩短文稿或更换长上下文模型。

后续版本再讨论历史压缩。

---

# 8. 端到端调用流程

```text
用户打开文稿 A
        ↓
插件加载 A 的会话索引；选择或创建 Session
        ↓
用户在右栏输入问题并发送
        ↓
读取当前 MarkdownView 和文稿全文
        ↓
计算全文 hash
        ↓
如 hash 变化，则 documentVersion + 1
        ↓
callIndex + 1
        ↓
构造：
system prompt
+ Session A 全部历史
+ 当前文稿全文
+ 当前问题
        ↓
使用 fetch 调用 OpenAI-compatible Chat Completions（stream: true）
        ↓
按 SSE 增量显示回答；可通过 AbortController 停止
        ↓
保存用户消息和完整/部分 AI 回答
```

---

# 9. 功能需求

## FR-001：注册右侧聊天视图

插件必须注册一个 Obsidian `ItemView`，可通过：

- Ribbon 图标；
- Command Palette 命令；

打开到右侧栏。

## FR-002：识别当前文稿

插件必须跟踪最近获得编辑焦点的 Markdown leaf，并显示其文件名；不得在侧栏聚焦后把 ItemView 当成文稿。

## FR-003：文稿与多会话

每个会话必须使用稳定 ID。一篇文稿可绑定多个会话；每个会话同一时间最多绑定一篇文稿。会话与路径绑定必须独立存储。

## FR-004：恢复历史

用户切换回文稿时，必须恢复该文稿的会话列表，以及所选会话的消息、版本、调用编号、未发送输入和选文引用。未发送草稿 MVP 只要求在本次运行期间恢复。

## FR-005：读取当前全文

发送请求时，必须从当前编辑器或 Vault 读取文稿最新完整内容。

优先读取当前编辑器缓冲区，避免文件尚未落盘时拿到旧内容。

## FR-006：文档版本检测

每次发送时，对当前全文执行稳定哈希，并按本 PRD 规则更新版本号。

## FR-007：完整历史保留

MVP 必须保留该文稿会话的全部用户与 AI 消息，不执行相关性过滤。

## FR-008：上下文组装

必须严格遵循：

```text
系统提示词 → 历史 → 当前文稿 → 当前请求
```

## FR-009：OpenAI-compatible 设置

设置页至少提供：

- API Base URL；
- API Key；
- Model；
- Reasoning Effort（none/low/medium/high/xhigh/max，其中 none 表示不发送该字段）；
- System Prompt。

## FR-010：请求状态

必须支持：

- loading；
- streaming；
- success；
- stop / aborted；
- interrupted；
- error；
- retry。

## FR-011：复制回答

点击“复制”后将 AI 消息正文写入系统剪贴板。

## FR-012：选文引用

插件必须注册编辑器快捷命令，在命令触发时立即捕获 `sourcePath` 和 `Editor.getSelection()`，之后才打开侧栏。选文作为独立引用卡片进入当前文稿的聊天输入区，不自动发送，不追踪原文位置。

## FR-013：持久化

使用 Obsidian 插件数据接口持久化设置和会话。

## FR-014：清空当前会话

只清除当前写作会话的聊天历史和版本状态，不删除文稿或其他会话。

## FR-015：文件生命周期和重新绑定

MVP 必须监听 Vault `rename` / `delete`：

- 文件或文件夹重命名、移动时按 `oldPath` 幂等迁移全部会话绑定；
- 文件删除或启动时路径不存在，只标记相关会话为 `orphaned`；
- 提供失联会话列表和手动重新绑定；
- 不通过文件名、mtime、内容哈希或相似度自动猜测离线期间的重命名。

## FR-016：隐私提示

首次发送前明确提示：

> 当前文稿全文、当前会话历史和本次问题将发送到你配置的模型服务。

## FR-017：流式请求

- 使用标准 `fetch()` 读取 `Response.body`；
- 使用可跨任意网络 chunk 边界、UTF-8 字符和 CRLF/LF 的最小 SSE parser；
- 每个在途请求拥有独立 `AbortController`；
- 同一会话最多一个在途请求，不同会话允许并发；
- 不使用 Electron/Node/Obsidian 私有网络 API 绕过安全限制；
- Gateway 不满足 fetch/CORS/streaming 条件时，明确报错，不静默伪装成流式。

## FR-018：当前 Markdown 编辑器跟踪

- 通过公开 Workspace 事件维护运行时 `lastMarkdownEditor`；
- 当前文稿定义为最近获得编辑焦点的 Markdown leaf 所显示的 path；
- 侧栏聚焦时保留该引用，不重新依赖 `getActiveViewOfType()`；
- 发送前重新校验 leaf、view 和 path；布局恢复后重新发现；
- 不持久化 `WorkspaceLeaf` 或 `MarkdownView` 对象。

## FR-019：下一次请求预览

输入区提供“预览请求”，按当前最新文稿、当前会话历史、选文引用、输入内容、模型和思考等级生成下一次请求的只读快照：

- 显示 endpoint、POST 方法、脱敏 headers 和实际 Chat Completions body；
- body 必须与真实发送路径共用同一组装函数，避免调试预览和实际请求漂移；
- none 思考等级不得出现在 body 中；
- API Key 只显示为掩码；
- 预览不发送网络请求、不创建会话、不增加 `callIndex` 或 `documentVersion`；
- 支持复制完整预览 JSON。

---

# 10. 非功能需求

## 10.1 性能

- 打开侧栏不应阻塞编辑器；
- 文稿哈希计算应在常规长文下快速完成；
- 不得每个流式 token 调用 `saveData()`；
- 所有保存请求串行化，避免并发会话互相覆盖；
- 在完成、停止、错误或受控防抖后保存。

## 10.2 稳定性

- 网络失败不得丢失用户输入；
- 发送前必须验证最近 Markdown editor 仍有效且路径一致；
- 切换文稿后，旧请求的返回不得误写入新文稿会话；
- 每个请求必须绑定发起时的 `sessionId`、`manuscriptPath`、`callIndex` 和 `documentVersion`；
- 一个会话停止生成不得中止其他会话；
- SSE 协议错误和连接提前关闭不得把部分回答标记为完整。

## 10.3 安全与隐私

- 不在 console 中输出 API Key；
- 不在错误信息中显示完整 Authorization Header；
- 默认不记录文稿全文到日志；
- 设置页说明 API Key 存储在 Obsidian 插件数据中，不应宣称具有系统级安全加密；
- 不在用户点击发送前上传文稿内容。
- API Key 存于普通插件 `data.json`，不宣称加密；本地个人使用仍应避免日志和错误泄漏。

## 10.4 可维护性

- 上下文组装必须是独立纯函数；
- 文档版本逻辑必须是独立纯函数；
- LLM Provider 与 UI 解耦；
- 会话存储与 React 组件解耦；
- 请求协调器与当前 UI 焦点解耦；
- SSE parser 必须是独立、可测试模块；
- 不引入全局状态管理库，除非后续复杂度证明有必要。

---

# 11. 推荐技术架构

## 11.1 目录结构

```text
src/
├── main.ts
├── constants.ts
├── types.ts
│
├── view/
│   └── ChatView.tsx
│
├── ui/
│   ├── App.tsx
│   ├── ChatHeader.tsx
│   ├── MessageList.tsx
│   ├── MessageItem.tsx
│   ├── ChatComposer.tsx
│   └── EmptyState.tsx
│
├── session/
│   ├── SessionStore.ts
│   ├── SessionIndex.ts
│   ├── sessionTypes.ts
│   └── documentVersion.ts
│
├── context/
│   ├── assembleContext.ts
│   ├── contextTypes.ts
│   └── defaultSystemPrompt.ts
│
├── llm/
│   ├── LlmClient.ts
│   ├── OpenAICompatibleClient.ts
│   ├── parseSse.ts
│   ├── RequestCoordinator.ts
│   └── llmTypes.ts
│
├── editor/
│   ├── MarkdownEditorTracker.ts
│   └── captureSelectionQuote.ts
│
├── settings/
│   ├── SettingsTab.ts
│   └── settingsTypes.ts
│
└── utils/
    ├── hash.ts
    └── ids.ts
```

## 11.2 关键接口

```ts
interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface LlmRequest {
  model: string;
  messages: LlmMessage[];
}

type LlmStreamEvent =
  | { type: "reasoning"; text: string }
  | { type: "content"; text: string }
  | { type: "finish"; reason: string | null };

interface LlmClient {
  stream(
    request: LlmRequest,
    signal?: AbortSignal
  ): AsyncGenerator<LlmStreamEvent>;
}
```

## 11.3 上下文组装函数

```ts
interface AssembleContextInput {
  systemPrompt: string;
  session: WritingSession;
  manuscriptPath: string;
  documentContent: string;
  documentVersion: number;
  callIndex: number;
  selectionQuote?: SelectionQuote;
  currentUserMessage: string;
}

function assembleContext(
  input: AssembleContextInput
): LlmMessage[];
```

要求：

- 函数无副作用；
- 不读取 Obsidian API；
- 不进行网络请求；
- 可通过固定输入进行快照测试。

## 11.4 请求竞态控制

请求发起时保存：

```ts
interface RequestIdentity {
  sessionId: SessionId;
  manuscriptPath: ManuscriptPath;
  callIndex: number;
  documentVersion: number;
}
```

响应回来时：

- 更新发起时对应的稳定 session ID；
- 不依据“当前正在显示的文稿”决定归属；
- 用户切换文稿不应导致消息串线。
- `RequestCoordinator` 以 session ID 管理独立 AbortController；同 session 拒绝重复发送，不同 session 可并发。

---

# 12. 数据持久化

## 12.1 插件数据

```ts
interface PluginData {
  schemaVersion: number;
  settings: PluginSettings;
  sessions: Record<SessionId, WritingSession>;
  sessionIndex: ManuscriptSessionIndex;
}
```

MVP 使用 `loadData()` / `saveData()` 的单一 `data.json`，但按完整 payload 写入和普通本地文件处理：

- 设置 schema version 和迁移入口；
- 保存操作串行化；
- 不在每个 token 写盘；
- 监控序列化体积和保存耗时；
- 数据达到数 MB 或保存出现可感知延迟时再评估迁移，不把该工程阈值描述成 Obsidian 官方保证。

## 12.2 保存策略

以下行为触发防抖保存：

- 新增用户消息；
- AI 回答完成；
- 用户停止、流提前中断或请求错误；
- 清空会话；
- 新建、删除或重新绑定会话；
- 修改设置；
- 文件重命名导致会话迁移。

## 12.3 不保存的数据

MVP 不保存：

- 文稿全文快照；
- 文稿 Diff；
- Embedding；
- 模型原始 HTTP Header；
- 模型推理过程（可在本次运行期间折叠显示，但保存 PluginData 前必须移除，也不进入后续模型历史）；
- 临时 AbortController。

---

# 13. UI 状态

```ts
type ChatUiState =
  | { type: "no-document" }
  | { type: "ready" }
  | { type: "streaming"; sessionId: SessionId; callIndex: number }
  | { type: "error"; callIndex: number; message: string };
```

## 13.1 发送按钮

- ready：显示“发送”；
- streaming：显示“停止”。

## 13.2 AI 消息状态

- pending：等待首个内容 chunk；
- streaming：增量渲染；
- complete：正常渲染 Markdown；
- aborted：保留部分文本，表示用户停止；
- interrupted：保留部分文本并显示连接中断；
- error：显示错误和重试入口。

---

# 14. 验收测试

## AC-001：首次调用

给定文稿 A 没有会话：

1. 用户打开文稿 A；
2. 输入问题并发送；
3. `documentVersion = 1`；
4. `callIndex = 1`；
5. 请求中包含系统提示词、文稿 A 最新全文和当前问题。

## AC-002：文稿未修改，第二次调用

1. 完成第一次调用；
2. 不修改文稿；
3. 再次提问；
4. `documentVersion` 仍为 1；
5. `callIndex = 2`；
6. 请求包含第一次完整问答历史。

## AC-003：文稿修改后调用

1. 第一次调用基于版本 1；
2. 用户修改正文；
3. 再次发送；
4. `documentVersion = 2`；
5. 历史仍保留；
6. 当前请求中注入修改后的完整文稿。

## AC-004：切换文稿与多会话

1. 文稿 A 建立两个会话，历史互相独立；
2. 切换到文稿 B；
3. B 显示自己的会话区域；
4. 返回 A；
5. A 的两个会话和未发送运行时草稿恢复。

## AC-005：请求期间切换文稿

1. 在文稿 A 发起请求；
2. 请求完成前切换到 B；
3. A 的回答必须写入 Session A；
4. B 不得显示或保存 A 的回答。

## AC-006：选文引用

1. 用户在 Source Mode 选中一段文字；
2. 执行选文引用快捷命令；
3. 侧栏打开并显示引用卡片；
4. 用户补充问题前不发生模型请求；
5. 发送时请求同时包含最新文稿全文、引用和问题。

## AC-007：无 Markdown 文件

没有 MarkdownView 时：

- 输入框禁用；
- 不允许调用模型；
- 不发生异常。

## AC-008：网络失败

- 用户消息仍然可见；
- UI 显示错误；
- 输入内容不丢失；
- 支持重试。

## AC-009：重启恢复

重启 Obsidian 后：

- API 设置恢复；
- 文稿会话恢复；
- 文档版本和调用编号恢复。

## AC-010：上下文过长

接口返回上下文超限时：

- 显示明确错误；
- 不静默截断文稿；
- 不破坏现有历史。

## AC-011：流式输出与停止

1. Gateway 返回拆分在任意网络 chunk 边界的 SSE；
2. 中文 UTF-8 和 CRLF/LF 均被正确增量解析；
3. 用户点击停止后只中止该会话请求；
4. 已接收文本保留为 `aborted`，不得标记 `complete`。

## AC-012：并发会话

1. 会话 A 发起流式请求；
2. 会话 A 未完成时，在会话 B 发起请求；
3. 两个回答分别进入各自会话；
4. 停止 A 不影响 B。

## AC-013：重命名与重新绑定

1. 文稿运行期间重命名或移动，全部会话绑定迁移；
2. 删除文稿后，其会话变为失联但历史保留；
3. 将失联会话重新绑定到已有会话的文稿时，它作为额外会话加入；
4. 不合并、不覆盖任何历史。

---

# 15. 开发里程碑

## M0：插件骨架

完成：

- 官方 Sample Plugin 初始化；
- 插件可构建和加载；
- Settings 页面；
- Ribbon 和命令；
- 右侧 `ItemView` 能打开。

## M0.5：流式传输可行性闸门

在继续完整 UI 前，用目标 Obsidian Desktop 和已启动的 Free Model Gateway 完成最小真实验证：

- `fetch()` 可访问 `http://127.0.0.1:18180/v1/chat/completions`；
- CORS preflight、Authorization、HTTP loopback 和 CSP 允许请求；
- `Response.body` 可增量读取，Gateway 会及时 flush SSE；
- `AbortController` 可停止单个请求；
- 两个并发请求不会交叉。

若该闸门失败，优先修正 Gateway 的 CORS/OPTIONS 配置。禁止通过 Electron/Node/Obsidian 私有 API 或关闭安全策略绕过；在公开 API 下没有“无 CORS 且支持流读取”的 Obsidian 专用替代方案。流式是 MVP 必需项，因此不得把非流式降级伪装成验收通过。

## M1：本地聊天 UI

完成：

- 右侧聊天界面；
- 消息列表；
- 输入框；
- mock AI 回答；
- 稳定会话 ID、每文稿多会话；
- 失联会话列表和重新绑定；
- `loadData/saveData` 持久化。

此阶段不接真实模型。

## M2：上下文和版本

完成：

- 文档全文读取；
- 最近 Markdown 编辑器跟踪；
- 选文引用快捷命令；
- 哈希与版本更新；
- 调用编号；
- `assembleContext()`；
- 单元测试；
- 调试视图可查看最终消息结构，但不得输出 API Key。

## M3：真实模型调用

完成：

- OpenAI-compatible Client；
- 设置 API Base URL、API Key、Model；
- `fetch` CORS / stream 能力探测；
- SSE parser；
- 流式输出、停止生成；
- 并发会话请求协调；
- loading、aborted、interrupted、error、retry。

## M4：编辑器与生命周期联动

完成：

- 复制；
- Source Mode 选文引用；
- 当前编辑器不存在时正确报错；
- rename / move / delete；
- 请求竞态处理；
- 完整 Gateway 协议兼容性测试。

## M5：本地测试准备

完成：

- README；
- 隐私说明；
- 手工安装说明；
- manifest/version；
- 第三方许可证声明；
- 构建产物验证。

---

# 16. 参考项目与文件级阅读地图

> 以下链接于 2026-07-17 核对。Coding Agent 应按“建议阅读顺序”阅读，不需要先扫描整个仓库。

实施前必须先读本仓库的技术研究：

- [`docs/research/obsidian-context-writer-api-research.md`](docs/research/obsidian-context-writer-api-research.md)

其中关于 `requestUrl()` 不支持流读取、`fetch()` 必须真实验证 CORS/CSP、最近 Markdown leaf 跟踪、`editorCallback` 捕获选区、Vault rename/delete 语义和 `data.json` 边界的结论优先于第三方项目实践。

---

## 16.1 Obsidian 官方 Sample Plugin

仓库：

- https://github.com/obsidianmd/obsidian-sample-plugin

许可证：

- 0BSD

重点文件：

1. 插件入口、生命周期、命令、Ribbon、设置加载  
   https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/src/main.ts

2. 设置页  
   https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/src/settings.ts

3. 插件 Manifest  
   https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/manifest.json

4. 构建配置  
   https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/esbuild.config.mjs

参考目的：

- 新项目骨架；
- `onload()` / `onunload()` 生命周期；
- `loadData()` / `saveData()`；
- Command 和 Ribbon；
- SettingsTab；
- 标准构建与发布结构。

不要复制：

- 示例 Modal、示例 Status Bar 等无关演示代码。

---

## 16.2 Obsidian 官方 API 类型定义

仓库：

- https://github.com/obsidianmd/obsidian-api

重点文件：

1. 完整 API 类型定义  
   https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts

建议检索的符号：

```text
Plugin
ItemView
WorkspaceLeaf
MarkdownView
Editor
registerView
getRightLeaf
getActiveViewOfType
loadData
saveData
MarkdownRenderer
requestUrl
```

参考目的：

- 确认使用公开 API；
- 避免依赖 Obsidian 未公开内部实现；
- 确认 ItemView、Workspace 和 Editor 的生命周期与类型。

---

## 16.3 Markpilot：第一阶段最值得参考的轻量实现

仓库：

- https://github.com/taichimaeda/markpilot

许可证：

- MIT

### 建议优先阅读

1. 插件入口：注册聊天视图、编辑器扩展、右侧栏激活  
   https://github.com/taichimaeda/markpilot/blob/main/src/main.ts

2. `ItemView` 与 React root 的最小整合  
   https://github.com/taichimaeda/markpilot/blob/main/src/chat/view.tsx

3. 聊天 App：历史状态、提交、流式循环、持久化  
   https://github.com/taichimaeda/markpilot/blob/main/src/chat/App.tsx

4. 输入框  
   https://github.com/taichimaeda/markpilot/blob/main/src/chat/components/ChatBox.tsx

5. 消息项  
   https://github.com/taichimaeda/markpilot/blob/main/src/chat/components/ChatItem.tsx

6. OpenAI-compatible 流式 Client  
   https://github.com/taichimaeda/markpilot/blob/main/src/api/clients/openai-compatible.ts

7. 上下文 Prompt  
   https://github.com/taichimaeda/markpilot/blob/main/src/api/prompts/context.ts

8. Prompt 生成  
   https://github.com/taichimaeda/markpilot/blob/main/src/api/prompts/generator.ts

### 可借鉴

- 小型 `ItemView + React` 结构；
- Async Generator 流式输出方式；
- Enter / Shift+Enter；
- 基础聊天消息渲染；
- OpenAI-compatible 请求封装。

### 必须重写

- 它的全局聊天历史逻辑；
- 上下文组装逻辑；
- 会话持久化结构。

本项目必须改为：

```text
稳定 SessionId + 可变文稿绑定
+ 每文稿多个 WritingSession
+ documentVersion
+ callIndex
+ 动态 CURRENT_DOCUMENT
```

### 不建议继承

- 整个仓库作为长期 Fork；
- 与本项目无关的旧模型假设；
- 将自动补全和聊天在第一阶段同时引入。

---

## 16.4 Sidekick：参考成熟侧栏生命周期和输入交互

仓库：

- https://github.com/vieiraae/obsidian-sidekick

许可证：

- Apache-2.0

重点文件：

1. 视图注册、Ribbon、Command、激活右侧 leaf  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/main.ts

2. `SidekickView extends ItemView`、消息状态、onOpen 生命周期  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/sidekickView.ts

3. 输入区：Enter、Shift+Enter、发送/停止状态  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/view/inputArea.ts

4. 聊天 Markdown 渲染  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/view/chatRenderer.ts

5. 会话侧栏  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/view/sessionSidebar.ts

6. 后续 Ghost Text 参考  
   https://github.com/vieiraae/obsidian-sidekick/blob/main/src/editor/ghostText.ts

### 可借鉴

- 右侧栏打开和复用已有 leaf；
- ItemView 生命周期；
- 输入框键盘处理；
- 发送/停止按钮状态；
- Markdown 消息渲染；
- AbortController 与异步请求取消模式。

### 不要引入 MVP

- Agent；
- Skills；
- Tools；
- MCP；
- Triggers；
- 多层 Session/Workspace 抽象；
- 完整 Ghost Text 系统。

Sidekick 是功能边界参考和局部实现参考，不是 MVP 基础仓库。

---

## 16.5 Infio Copilot：参考 React Provider 分层与 LLM 抽象

仓库：

- https://github.com/infiolab/infio-copilot

许可证：

- MIT

重点文件和目录：

1. `ItemView + React createRoot + Provider`  
   https://github.com/infiolab/infio-copilot/blob/master/src/ChatView.tsx

2. 插件入口  
   https://github.com/infiolab/infio-copilot/blob/master/src/main.ts

3. Chat UI 组件目录  
   https://github.com/infiolab/infio-copilot/tree/master/src/components/chat-view

4. LLM 抽象目录  
   https://github.com/infiolab/infio-copilot/tree/master/src/core/llm

5. OpenAI-compatible Provider  
   https://github.com/infiolab/infio-copilot/blob/master/src/core/llm/openai-compatible.ts

6. Provider 管理  
   https://github.com/infiolab/infio-copilot/blob/master/src/core/llm/manager.ts

7. JSON Chat 存储目录  
   https://github.com/infiolab/infio-copilot/tree/master/src/database/json/chat

8. JSON 存储基类  
   https://github.com/infiolab/infio-copilot/blob/master/src/database/json/base.ts

9. 数据 Schema  
   https://github.com/infiolab/infio-copilot/blob/master/src/database/schema.ts

### 可借鉴

- React root 的挂载与卸载；
- Chat View 中 Provider 的分层；
- LLM Client 接口；
- OpenAI-compatible Provider 的配置方式；
- 组件目录拆分思路。

### 不要引入 MVP

- Vault RAG；
- Embedding；
- 数据库体系；
- MCP；
- Workspace；
- Insights；
- 多模式 Chat/Edit；
- 复杂 Provider Manager。

本项目只需要一个薄的 `LlmClient` 接口和一个 OpenAI-compatible 实现。

---

## 16.6 AI Autocomplete：仅作为后续 Ghost Text 参考

仓库：

- https://github.com/Leoyishou/obsidian-ai-autocomplete

许可证：

- MIT

重点文件：

1. CodeMirror 6 Ghost Text 核心  
   https://github.com/Leoyishou/obsidian-ai-autocomplete/blob/main/src/ghost-text.ts

2. API 请求  
   https://github.com/Leoyishou/obsidian-ai-autocomplete/blob/main/src/groq-api.ts

3. 注册编辑器扩展  
   https://github.com/Leoyishou/obsidian-ai-autocomplete/blob/main/src/main.ts

### 可借鉴

- `StateEffect`；
- `StateField`；
- `Decoration`；
- `WidgetType`；
- `ViewPlugin`；
- Tab 接受；
- Esc 取消；
- CodeMirror 扩展注册。

### 本阶段不要实现

Ghost Text 不属于聊天 MVP。

只有在右侧聊天、上下文组装和文稿会话完成验证后，再阅读和移植该模块。

---

# 17. Coding Agent 建议阅读顺序

为了降低搜索成本，严格按以下顺序：

## 第零步：确认公开 API 边界

完整阅读：

1. `docs/research/obsidian-context-writer-api-research.md`

目标：

- 不误用 `requestUrl()` 实现流式；
- 不依赖 Electron、Node、CodeMirror 或 Obsidian 私有 API；
- 明确 M0.5 Gateway 可行性闸门。

## 第一步：搭骨架

阅读：

1. https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/src/main.ts
2. https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/src/settings.ts
3. https://github.com/obsidianmd/obsidian-sample-plugin/blob/master/manifest.json

目标：

- 插件可加载；
- 设置可保存；
- Command 和 Ribbon 可用。

## 第二步：建立最小右侧 Chat View

阅读：

1. https://github.com/taichimaeda/markpilot/blob/main/src/chat/view.tsx
2. https://github.com/taichimaeda/markpilot/blob/main/src/main.ts
3. https://github.com/vieiraae/obsidian-sidekick/blob/main/src/main.ts
4. https://github.com/vieiraae/obsidian-sidekick/blob/main/src/sidekickView.ts

目标：

- `ItemView` 注册；
- 右侧 leaf 激活；
- React 挂载与卸载；
- 不实现真实模型。

## 第三步：建立聊天输入和消息列表

阅读：

1. https://github.com/taichimaeda/markpilot/blob/main/src/chat/App.tsx
2. https://github.com/taichimaeda/markpilot/blob/main/src/chat/components/ChatBox.tsx
3. https://github.com/taichimaeda/markpilot/blob/main/src/chat/components/ChatItem.tsx
4. https://github.com/vieiraae/obsidian-sidekick/blob/main/src/view/inputArea.ts

目标：

- Enter 发送；
- Shift+Enter 换行；
- mock 消息；
- 每篇文稿多个独立 Session。

## 第四步：实现本项目核心

此阶段不要再依赖第三方架构，自己实现：

```text
SessionStore
documentVersion
callIndex
assembleContext
current document injection
request identity
```

必须为以下模块写测试：

- `documentVersion.ts`
- `assembleContext.ts`
- Session A/B 切换
- 请求期间切换文稿

## 第五步：接模型

阅读：

1. https://github.com/taichimaeda/markpilot/blob/main/src/api/clients/openai-compatible.ts
2. https://github.com/infiolab/infio-copilot/blob/master/src/core/llm/openai-compatible.ts
3. https://github.com/infiolab/infio-copilot/blob/master/src/core/llm/manager.ts

目标：

- 实现薄的 OpenAI-compatible Client；
- 先用非流式请求验证 URL、模型和鉴权；
- MVP 完成 `fetch` streaming、SSE parser 和 stop。

## 第六步：未来加入 Ghost Text 时再读

1. https://github.com/Leoyishou/obsidian-ai-autocomplete/blob/main/src/ghost-text.ts
2. https://github.com/vieiraae/obsidian-sidekick/blob/main/src/editor/ghostText.ts

不要提前阅读并引入到 MVP 主分支。

---

# 18. 代码复用与许可证边界

推荐策略：

> 新建自己的代码库；优先理解模式后重新实现；确需复制局部代码时，保留对应许可证和版权声明。

建议在仓库中加入：

```text
THIRD_PARTY_NOTICES.md
licenses/
```

若复制了实质性代码，应记录：

- 来源项目；
- 原始仓库 URL；
- 原文件路径；
- 原许可证；
- 修改说明。

相关项目许可证：

| 项目 | 许可证 |
|---|---|
| Obsidian Sample Plugin | 0BSD |
| Markpilot | MIT |
| Sidekick | Apache-2.0 |
| Infio Copilot | MIT |
| AI Autocomplete | MIT |

不要因为许可证宽松就直接复制整个大型项目。维护成本、架构耦合和无关依赖仍然会显著增加。

本节不是正式法律意见；发布前应检查实际复制内容和各许可证文本。

---

# 19. 测试建议

## 19.1 单元测试

### `documentVersion.ts`

覆盖：

- 首次内容；
- 内容相同；
- 内容变化；
- 空文稿；
- Unicode 中文内容；
- 换行差异。

### `assembleContext.ts`

固定输入，断言：

- system 位于第一；
- 历史顺序不变；
- 每轮历史带 call/version；
- 最新文稿位于当前问题之前；
- 当前文稿没有写回历史；
- 当前调用的 user 消息不会同时出现在历史和最终 envelope；
- 选文引用只出现一次并位于当前问题之前；
- aborted / interrupted 历史带明确状态；
- 中文和 Markdown 原样保留。

### `parseSse.ts`

覆盖：

- 任意网络 chunk 边界；
- UTF-8 中文字符跨 chunk；
- CRLF、LF 和多个 `data:` 行；
- 空 content、缺失 content、空 choices；
- finish reason、`[DONE]`、协议错误和提前 EOF。

## 19.2 集成测试

覆盖：

- 文稿 A / B 会话隔离；
- 同一文稿多会话；
- 重启恢复；
- 不同会话并发、独立停止和请求竞态；
- Source Mode 选文引用；
- 侧栏聚焦后仍能定位最近 Markdown 编辑器；
- 文件/文件夹 rename、delete、失联会话重新绑定；
- 网络错误；
- CORS / OPTIONS / SSE / Abort Gateway 兼容性；
- API 设置缺失；
- 超长上下文错误。

## 19.3 手工验收脚本

使用一篇文稿连续执行：

1. 发送“帮我展开第一段”；
2. 手工修改文稿；
3. 发送“我刚才改了表达，你根据现在的文稿继续”；
4. 检查请求中的版本号是否变化；
5. 检查 AI 是否收到最新文稿；
6. 选中一段正文并用快捷键引用到聊天栏；
7. 补充问题并确认不会自动发送；
8. 切换另一篇文稿；
9. 再切回并确认多会话历史恢复。

---

# 20. 后续版本候选

以下内容不属于 MVP，只记录方向。

## P1

- 替换选区；
- 导出/删除会话；
- Markdown 消息代码块复制；
- 上下文长度估算。

## P2

- 光标旁快速提问；
- Ghost Text；
- Tab 接受；
- Esc 取消；
- 多候选表达。

## P3

- 用户主动引用其他笔记；
- `@文件名`；
- Vault 搜索；
- RAG；
- 会话压缩；
- 写作偏好记忆。

增加这些功能前，必须先验证右侧聊天 + 动态当前文稿是否已经解决核心问题。

---

# 21. 最终交付定义

MVP 完成时，用户可以：

1. 安装插件；
2. 配置 OpenAI-compatible API；
3. 打开任意 Markdown 文件；
4. 打开右侧 AI 写作助手；
5. 连续讨论文稿；
6. 每次发送时自动附带最新文稿全文；
7. 看到文档版本和调用编号；
8. 在同一文稿创建和切换多个会话；
9. 通过快捷键把选文引用到聊天栏继续提问；
10. 流式查看或停止回答，并在不同会话并发请求；
11. 重命名保持绑定，失联后可手动重新绑定；
12. 复制 AI 回答；
13. 重启后继续此前会话。

只要上述链路稳定成立，就应先发布内部测试版，而不是继续扩大功能范围。
