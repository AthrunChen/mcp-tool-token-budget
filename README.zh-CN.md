# MCP Tool Token Budget

[English](./README.md) · **简体中文**

[![Glama MCP Server Score](https://glama.ai/mcp/servers/AthrunChen/mcp-tool-token-budget/badges/score.svg)](https://glama.ai/mcp/servers/AthrunChen/mcp-tool-token-budget)
[![Official MCP Registry](https://img.shields.io/badge/MCP%20Registry-Active-2563eb)](https://registry.modelcontextprotocol.io/v0.1/servers?search=mcp-tool-token-budget)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-athrunchen-mcp-tool-token-budget-bbcbac08/badge.svg)](https://www.tensorblock.co/mcp/servers/github-athrunchen-mcp-tool-token-budget-bbcbac08)

零依赖 CLI 与内置 MCP Server：对本地 stdio MCP 服务、`mcpServers` 客户端配置或导出的 `tools/list` JSON 进行只读审计，量化**每轮对话前置工具 Schema Token 膨胀**、估算 50 轮缓存前/后 USD 费用、预览安全精简收益，并在 CI 中执行 Token 预算闸口。

> 面向 **Claude Code**、**Cursor**、**Codex CLI** 与 **Cline** 重度开发者——基于 Node.js 20+ 开箱运行，无需本地编译。配合 [Ainestra Cloud](https://ainestracloud.com/zh-hans/?utm_source=github&utm_medium=oss&utm_campaign=mcp-tool-token-budget) 单一 API Key 与原生 Prompt Caching，可在旗舰推理模型与高性价比编码模型间自由路由（详见 [中文文档](https://docs.ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=mcp-tool-token-budget) 与 [公开定价](https://ainestracloud.com/zh-hans/pricing/?utm_source=github&utm_medium=oss&utm_campaign=mcp-tool-token-budget)）。

## 1 分钟一键体验（无需 API Key）

仓库自带脱敏双服务示例 [`examples/sample-mcp-servers.json`](./examples/sample-mcp-servers.json)（故意包含冗长工具说明、冗余 Schema 元数据与跨服务同名工具冲突）：

```bash
git clone https://github.com/AthrunChen/mcp-tool-token-budget.git
cd mcp-tool-token-budget

# 1) 审计示例配置（检出 oversized_tool_description + duplicate_tool_name + 预算超限退出码 2）
node bin/mcp-tool-token-budget.mjs audit-json examples/sample-mcp-servers.json --max-tokens 400 --turns 50

# 2) 预览安全 Schema 精简收益（436 -> 276 tokens，直降 36.7%，保留全部 required 与 enum）
node bin/mcp-tool-token-budget.mjs compact examples/sample-mcp-servers.json

# 3) 审计你自己的 Claude Code / Cursor / Cline MCP 配置文件
node bin/mcp-tool-token-budget.mjs audit-config ./.mcp.json --turns 50
```

## 内置 3 项只读工具 + 3 套一键审计 Prompt（MCP `2025-03-26`）

已在 **Official MCP Registry** 上架为 `io.github.AthrunChen/mcp-tool-token-budget`，支持 `.mcpb` 桌面一键扩展与 `ghcr.io/athrunchen/mcp-tool-token-budget:latest` 多架构容器镜像（`linux/amd64`、`linux/arm64`）。

### MCP 工具（`tools/list`）

- `audit_mcp_tools_json` — 审计导出的 MCP 工具 JSON，检出 5 类膨胀与冲突（`oversized_tool_description`、`deeply_nested_schema`、`excessive_properties`、`duplicate_tool_name`、`budget_exceeded`）。
- `estimate_mcp_session_cost` — 对比 2026-12 前沿模型（`claude-opus-5-6`、`claude-sonnet-5-6`、`gpt-6.3-astra`、`gpt-6.2-sol`、`gemini-4-carbon`、`deepseek-v4.1-flash`、`glm-5.3-flash`、`kimi-k2.7-code`、`qwen-3.8-max`、`minimax-m3`）50 轮未命中缓存 vs 命中 Prompt Cache 的美元支出。
- `compact_mcp_tools_preview` — 剥离冗余 `title`/`examples`/`$comment` 并压缩长篇描述，即时给出精简前后 Token 对比。

### 内置工作流 Prompt（`prompts/list` & `prompts/get`）

| Prompt 名称 | 适用场景 | 关键参数 |
| --- | --- | --- |
| `audit_mcp_token_bloat` | 一键审计 `tools.json` 膨胀点并量化 50 轮多模型账单影响 | `json_path`（必填）、`max_tokens`、`turns` |
| `compact_mcp_server_schemas` | 定位高耗工具并输出无损 Schema 精简清单与 CI 命令 | `json_path`（必填） |
| `mcp_coding_session_budget_plan` | 规划多模型 Coding Agent 路由预算（旗舰推理 + 缓存高速编码） | `tool_tokens`（必填）、`turns` |

## 客户端即插即用配置

直接复制 [`configs/`](./configs) 目录下对应客户端的 JSON 配置：

- Claude Desktop：[`configs/claude-desktop.json`](./configs/claude-desktop.json)
- Cursor：[`configs/cursor-mcp.json`](./configs/cursor-mcp.json)
- Cline：[`configs/cline-mcp.json`](./configs/cline-mcp.json)（已预填 3 个只读工具 `autoApprove`）
- Docker（GHCR 只读挂载工作区）：[`configs/docker-ghcr-mcp.json`](./configs/docker-ghcr-mcp.json)

## 本地测试

```bash
npm test
```

## 开源许可

MIT © 2026 AthrunChen
