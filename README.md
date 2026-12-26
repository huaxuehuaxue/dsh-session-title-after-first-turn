# dsh-session-title-after-first-turn

A [DeepSeek Harness](https://github.com/deepseek-ai) plugin that names a chat **after** its first turn has finished, instead of during it.

The shipped `session-title-first-prompt-llm` provider starts its title request as soon as the first main request's header is logged, so the auxiliary request runs concurrently with the first turn. On a local model that means a second full prefill competing with the answer the user is waiting for. This bundle registers a first-prompt provider that holds the request until the session has no open turn, so the list shows a deterministic fallback title during the turn and a model-written title a moment later.

## What you get

| Moment | Title shown in the sidebar |
|---|---|
| First message sent | First words of that message (the built-in fallback) |
| Turn running | Unchanged — no model request |
| ~1.5 s after `turn/end` | LLM title for that session |

- The title event is log-only: it never enters model input, so it adds no tokens to the conversation.
- Failures only log a warning and keep the fallback title.
- A user rename pins the title; no automatic revision overrides it.

## Requirements

- DSH `^0.3.0-rc.5` (Desktop or Web).
- One title provider per profile: keep the built-in row off (see below).

## Install

1. Install the bundle (Plugins → **Add plugin** → local directory, or `plugin_manager` `install_bundle`).
2. Disable the shipped provider in the profile's `cordis.patch.yml`:

```yaml
- id: session-title-llm
  disabled: true
```

3. Restart DSH. New sessions (not the currently running ones) pick up the provider.

Without step 2 the two providers race for the single registration slot: one of them warns `provider "..." is already registered`, and which one wins depends on composition order.

## Configuration

Every field is optional; the defaults below live in `cordis.patch.yml` and in the plugin. Override them on the row:

```yaml
- id: session-title-after-first-turn
  config:
    idleDebounceMs: 1500      # quiet time after the last turn boundary
    targetWords: 5            # title length for non-CJK languages
    targetCjkCharacters: 10   # title length for Chinese/Japanese/Korean
    maxInputBytes: 4096       # user input budget for the title request
    maxOutputTokens: 256      # output cap (the shipped provider uses 4096)
    timeoutMs: 60000          # end-to-end deadline
    # provider: some-provider   # optional: name the title with another model
    # model: some-model         # required together with provider
```

Without `provider`/`model` the title request uses the session's logged main-request route. Pointing it at a cheaper or always-on model is the usual way to make naming nearly free.

The title request asks for the route's least supported reasoning effort, since naming needs no deliberation.

## Cost

One auxiliary request per new session, after its first turn — the same request the shipped provider makes, just moved. Local models therefore pay it while idle instead of while answering. `maxOutputTokens: 256` keeps a reasoning model from overshooting.

## Verification

`npm test` runs the unit suite (timing, cancel, parsing, normalization, request assembly) with `node --test`.

`dev/e2e/` holds the throwaway harness used to verify the real host: it boots a DSH profile, runs one turn, and prints the log timeline and the final title. A verified run on DSH 0.3.0-rc.5 with a local MLX model:

```
seq 14  session/title  "只回答四个字：本地测试通过"   source=fallback
seq 17  turn/end
seq 18  session/title  "本地测试通过四字回复"         source=provider(session-title-after-first-turn)
```

`seq 18` arrived 4.1 s after `turn/end` (1.5 s quiet interval + local model latency); nothing was requested between `seq 12` (`request/header`) and `seq 17`.

## Known limitations

- No title request log event: the shipped provider records `session/title-llm-request` through `@deepseek-ai/dsh-session-title-llm`; this plugin performs the call through `ctx.llm` directly so it also loads when installed as a linked directory (a linked package's own dependencies are not installed). Sprint replay of the auxiliary request is therefore not available.
- Long autonomous runs may keep a session busy for a long time, so the title can arrive late. That is the trade-off of not competing with the turn.
- Only the first human message is used, like the shipped provider. Naming from later context is not implemented.

## License

MIT.

`lib/normalize.js`, `lib/call.js` and the prompt/parsing rules in `lib/title.js` are adapted from the MIT-licensed `@deepseek-ai/dsh-session-title` and `@deepseek-ai/dsh-session-title-first-prompt-llm` packages, © DeepSeek.
