# MCP Tool Token Budget

**English** · [简体中文](./README.zh-CN.md)

[![Glama MCP Server Score](https://glama.ai/mcp/servers/AthrunChen/mcp-tool-token-budget/badges/score.svg)](https://glama.ai/mcp/servers/AthrunChen/mcp-tool-token-budget)
[![Official MCP Registry](https://img.shields.io/badge/MCP%20Registry-Active-2563eb)](https://registry.modelcontextprotocol.io/v0.1/servers?search=mcp-tool-token-budget)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-athrunchen-mcp-tool-token-budget-bbcbac08/badge.svg)](https://www.tensorblock.co/mcp/servers/github-athrunchen-mcp-tool-token-budget-bbcbac08)


Zero-dependency CLI & MCP server that introspects live stdio MCP servers (or `mcpServers` configs / exported `tools/list` JSON), measures exact pre-turn context-window token bloat, estimates multi-turn USD overhead across flagship models, previews compact schemas, and enforces CI token budgets.

> Built for **Claude Code**, **Cursor**, **Codex CLI**, and **Cline** users — runs directly on Node.js 20+ with **zero `npm install`**. Pair it with [Ainestra Cloud](https://ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=mcp-tool-token-budget) to switch seamlessly between flagship and budget models behind one unified API key (see [API docs](https://docs.ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=mcp-tool-token-budget)).

## Why Audit MCP Tool Token Overhead?

Every enabled MCP server injects its full `tools/list` JSON schema into **every single turn** of your coding session. Connecting 3–5 verbose MCP servers can silently consume 15,000–40,000 tokens before your first prompt.

`mcp-tool-token-budget` gives you instant visibility and a CI guardrail:

- **Live Stdio MCP Introspection**: Spawns any stdio MCP server, runs the JSON-RPC 2.0 `initialize` + `tools/list` handshake, and measures exact per-tool tokens.
- **Client Config Auditing**: Point directly at `claude_desktop_config.json`, `.mcp.json`, or `.cursor/mcp.json` to see which server eats the most context.
- **5 Bloat & Hygiene Checks**:
  - `oversized_tool_description` — flags verbose multi-paragraph tool prose (>120 tokens)
  - `deeply_nested_schema` — flags deeply nested `inputSchema` objects (depth ≥5)
  - `excessive_properties` — flags bloated parameter lists (≥12 properties)
  - `duplicate_tool_name` — catches cross-server tool name collisions
  - `budget_exceeded` — exits with code `2` in CI when total tokens exceed `--max-tokens`
- **Multi-Turn USD Cost Comparison**: Compares 50-turn uncached vs prompt-cached tool-schema overhead across 2026-12 frontier models (`claude-opus-5-6`, `claude-sonnet-5-6`, `gpt-6.3-astra`, `gpt-6.2-sol`, `gemini-4-carbon`, `deepseek-v4.1-flash`, `glm-5.3-flash`, `kimi-k2.7-code`, `qwen-3.8-max`, and `minimax-m3`).
- **Safe Schema Compaction Preview**: Strips redundant `examples`/`title` noise and trims multi-paragraph descriptions to show instant % token reduction.

## Quick Start (No npm Registry Required)

```bash
# Instant offline demo scorecard
npx -y github:AthrunChen/mcp-tool-token-budget demo

# Introspect any live stdio MCP server with a 3,000-token CI budget
npx -y github:AthrunChen/mcp-tool-token-budget inspect-stdio --max-tokens 3000 -- node ./my-mcp-server.mjs

# Audit an entire Claude Code / Cursor mcpServers config file
npx -y github:AthrunChen/mcp-tool-token-budget audit-config ./.mcp.json --turns 50

# Audit a static tools/list JSON export in CI
npx -y github:AthrunChen/mcp-tool-token-budget audit-json ./tools.json --max-tokens 4000 --format json

# Preview compacted tool schemas & token savings
npx -y github:AthrunChen/mcp-tool-token-budget compact ./tools.json
```

Or clone and run the included 1-click sample audit (`examples/sample-mcp-servers.json`) with Node.js 20+:

```bash
git clone https://github.com/AthrunChen/mcp-tool-token-budget.git
cd mcp-tool-token-budget

# 1) Audit the included 2-server sample (catches oversized_tool_description + duplicate_tool_name + budget exit code 2)
node bin/mcp-tool-token-budget.mjs audit-json examples/sample-mcp-servers.json --max-tokens 400 --turns 50

# 2) Preview lossless schema compaction (436 -> 276 tokens, 36.7% saved while preserving required/enum fields)
node bin/mcp-tool-token-budget.mjs compact examples/sample-mcp-servers.json
```

## Built-in MCP Server (Official MCP Registry & `.mcpb` Bundle)

Published on the **Official MCP Registry** as `io.github.AthrunChen/mcp-tool-token-budget` ([registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io/v0.1/servers?search=mcp-tool-token-budget)) with a one-click SHA-256 verified `.mcpb` Desktop Extension bundle on [GitHub Releases](https://github.com/AthrunChen/mcp-tool-token-budget/releases/latest).

Exposes **3 read-only tools** (`audit_mcp_tools_json`, `estimate_mcp_session_cost`, `compact_mcp_tools_preview`) and **3 ready-to-run MCP Prompts** (`prompts/list` & `prompts/get`, MCP `2025-03-26` with full tool annotations):

| Prompt | Workflow | Arguments |
| --- | --- | --- |
| `audit_mcp_token_bloat` | Audit exported MCP tools JSON, flag collisions & bloat, quantify 50-turn cached vs uncached spend | `json_path` (required), `max_tokens`, `turns` |
| `compact_mcp_server_schemas` | Pinpoint verbose schemas, preview token reduction %, generate CI guardrail command | `json_path` (required) |
| `mcp_coding_session_budget_plan` | Model 50-turn frontier coding-agent spend across Claude 5.6, GPT-6.3, Gemini 4, DeepSeek V4.1 & Kimi K2.7 | `tool_tokens` (required), `turns` |

### Drop-in Client Configs (`configs/`)

Copy-paste directly into your MCP client:

- **Claude Desktop**: [`configs/claude-desktop.json`](./configs/claude-desktop.json)
- **Cursor**: [`configs/cursor-mcp.json`](./configs/cursor-mcp.json)
- **Cline**: [`configs/cline-mcp.json`](./configs/cline-mcp.json) (pre-lists read-only `autoApprove` tools)
- **Docker (GHCR read-only workspace mount)**: [`configs/docker-ghcr-mcp.json`](./configs/docker-ghcr-mcp.json)

```json
{
  "mcpServers": {
    "mcp-tool-token-budget": {
      "command": "npx",
      "args": ["-y", "github:AthrunChen/mcp-tool-token-budget", "mcp"]
    }
  }
}
```


### Docker (GHCR)

Run the published multi-arch (`linux/amd64`, `linux/arm64`) OCI container image directly:

```bash
docker run --rm -i ghcr.io/athrunchen/mcp-tool-token-budget:latest
```

## Testing

```bash
npm test
```

Runs `node --test`, including a live stdio JSON-RPC `initialize` + `tools/list` self-introspection test.

## Related Open-Source Tools

- [multi-agent-gateway-starter](https://github.com/AthrunChen/multi-agent-gateway-starter) — Polyglot Python/TS starter kit & CLI for OpenAI Agents SDK, LangGraph, Pydantic AI, Vercel AI SDK & Anthropic SDK
- [toonflow-media-bridge](https://github.com/AthrunChen/toonflow-media-bridge) — Unified Text/Image/Video bridge & MCP server for Toonflow AI short-drama workflows
- [agent-eval-matrix](https://github.com/AthrunChen/agent-eval-matrix) — Multi-model LLM eval harness with 4 deterministic graders and best-value cost-savings routing
- [llm-gateway-smoke](https://github.com/AthrunChen/llm-gateway-smoke) — Multi-protocol conformance, SSE TTFT & failover smoke verifier with JUnit XML CI reports
- [prompt-cache-radar](https://github.com/AthrunChen/prompt-cache-radar) — Local diagnostic proxy & MCP server inspecting Anthropic/OpenAI prompt cache hit rates and prefix drift
- [hyperframes-ai-assets](https://github.com/AthrunChen/hyperframes-ai-assets) — Declarative AI visual asset generator, lockfile cache & MCP server for HyperFrames / HTML video compositions
- [coding-agent-env-setup](https://github.com/AthrunChen/coding-agent-env-setup) — One-command config doctor for Claude Code, Codex, Cline, and OpenCode
- [ai-model-price-bench](https://github.com/AthrunChen/ai-model-price-bench) — Real-time LLM pricing & latency benchmarking CLI
- [ainestra-multimodal-mcp](https://github.com/AthrunChen/ainestra-multimodal-mcp) — MCP server for unified image, video, music, and 3D generation
- [ainestra-cli](https://github.com/AthrunChen/ainestra-cli) — Terminal CLI for multi-vendor LLM chat and multimodal workflows
- [storyboard-asset-kit](https://github.com/AthrunChen/storyboard-asset-kit) — Multimodal storyboard-to-video asset pipeline CLI
## License

MIT © 2026 AthrunChen
