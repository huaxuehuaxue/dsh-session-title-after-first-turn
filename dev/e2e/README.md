# Throwaway end-to-end harness

Not part of the published bundle. It exists to prove the plugin inside a real
DSH host: create an Agent, run one turn, watch the session log for the title the
sibling bundle commits.

```sh
# 1. a test profile: base + this bundle + this harness
mkdir -p ~/.dsh/profiles/e2e
cat > ~/.dsh/profiles/e2e/package.json <<'JSON'
{"name":"dsh-profile-e2e","private":true,
 "dependencies":{
   "dsh-session-title-after-first-turn":"link:/absolute/path/to/dsh-session-title-after-first-turn",
   "tt-e2e":"link:/absolute/path/to/dsh-session-title-after-first-turn/dev/e2e"},
 "dsh":{"profile":{"bundles":["@deepseek-ai/dsh-base","dsh-session-title-after-first-turn","tt-e2e"]}}}
JSON
cd ~/.dsh/profiles/e2e && pnpm install --no-frozen-lockfile

# 2. point it at a model route and keep the shipped provider off
cat > ~/.dsh/profiles/e2e/cordis.patch.yml <<'YAML'
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      local:
        api: openai-completions
        baseURL: http://127.0.0.1:8081/v1
        models: [{ id: local-model }]
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config: { provider: local, model: local-model }
- id: session-title-llm
  disabled: true
YAML

# 3. run it
cd /some/workspace && dsh --profile e2e
```

The harness prints the turn timing, the event timeline, and the final title
snapshot, then exits `0`. `TT_E2E_TASK` overrides the prompt and
`TT_E2E_SETTLE_MS` the wait after `turn/end`.
