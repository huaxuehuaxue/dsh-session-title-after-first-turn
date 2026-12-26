# dsh-session-title-after-first-turn

给 [DeepSeek Harness](https://github.com/deepseek-ai) 用的插件：**首轮对话结束后再命名会话**，而不是在首轮进行中命名。

DSH 自带的 `session-title-first-prompt-llm` 在首个主请求的 header 一落盘就发标题请求，于是这条辅助请求与首轮主请求并发。本地模型上，这等于在用户等待回答时再抢一次全量预填。本插件注册一个「首轮结束后才发请求」的提供方：首轮期间列表显示确定性回退标题，模型空闲后再换成 LLM 标题。

## 效果

| 时机 | 侧边栏显示 |
|---|---|
| 发出首条消息 | 首条消息开头几个词（内置回退标题） |
| 首轮进行中 | 不变，零额外请求 |
| `turn/end` 后约 1.5 秒 | 该会话的 LLM 标题 |

- 标题事件只写日志、绝不进模型输入，不给对话增加 token。
- 生成失败只告警，保留回退标题。
- 用户手动改名会钉住标题，自动生成不再覆盖。

## 要求

- DSH `^0.3.0-rc.5`（Desktop 或 Web）。
- 一个 profile 只允许一个标题提供方：内置那条要关掉（见下）。

## 安装

1. 安装 bundle（插件页 → **添加插件** → 选本地目录，或用 `plugin_manager` 的 `install_bundle`）。
2. 在 profile 的 `cordis.patch.yml` 里关掉自带提供方：

```yaml
- id: session-title-llm
  disabled: true
```

3. 重启 DSH；新建会话生效，已在运行的会话不变。

不做第 2 步时，两个提供方会争抢唯一的注册位：其中一个会报 `provider "..." is already registered`，谁胜出取决于组合顺序。

## 配置

字段都可选，默认值写在 `cordis.patch.yml` 与插件里。在行上覆盖：

```yaml
- id: session-title-after-first-turn
  config:
    idleDebounceMs: 1500      # 最后一次 turn 边界之后的静默时间
    targetWords: 5            # 非中日韩标题的目标词数
    targetCjkCharacters: 10   # 中日韩标题的目标字数
    maxInputBytes: 4096       # 标题请求的输入字节上限
    maxOutputTokens: 256      # 输出上限（自带提供方是 4096）
    timeoutMs: 60000          # 端到端超时
    # provider: 某 provider    # 可选：用别的模型来命名
    # model: 某 model          # 必须与 provider 同时给
```

不给 `provider`/`model` 时，标题请求走该会话已记录的主请求路由。想几乎零成本，就把这两项指到一个便宜或常驻的模型。

标题请求取该路由支持的**最低推理档**——命名不需要思考过程。

## 成本

每个新会话一次辅助请求，在首轮之后发——和自带提供方是同一笔请求，只是挪了时间。本地模型因此是在空闲时付这笔账，而不是在回答时。`maxOutputTokens: 256` 防止推理模型跑飞。

## 验证

`npm test` 跑单元测试（时序、取消、输出解析、规范化、请求组装），用 `node --test`。

`dev/e2e/` 是验证真实宿主用的临时夹具：启动一个 DSH profile，跑一轮对话，打印日志时间线与最终标题。DSH 0.3.0-rc.5 + 本地 MLX 模型实测：

```
seq 14  session/title  "只回答四个字：本地测试通过"   source=fallback
seq 17  turn/end
seq 18  session/title  "本地测试通过四字回复"         source=provider(session-title-after-first-turn)
```

`seq 18` 在 `turn/end` 之后 4.1 秒落地（1.5 秒静默 + 本地模型延迟）；`seq 12`（`request/header`）到 `seq 17` 之间没有任何标题请求。

## 已知限制

- 不写标题请求日志：自带提供方通过 `@deepseek-ai/dsh-session-title-llm` 记录 `session/title-llm-request`；本插件直接用 `ctx.llm` 发起调用，这样在被 `link:` 安装（链接目录不安装自身依赖）时也能加载。代价是这条辅助请求不能通过日志重放。
- 长时间自主运行的会话可能要很久才命名——这是「不与首轮争用」的代价。
- 和自带提供方一样只用首条人类消息；用后续上下文命名没有实现。

## 许可

MIT。

`lib/normalize.js`、`lib/call.js` 与 `lib/title.js` 里的提示词与解析规则改编自 MIT 许可的 `@deepseek-ai/dsh-session-title`、`@deepseek-ai/dsh-session-title-first-prompt-llm`，© DeepSeek。
