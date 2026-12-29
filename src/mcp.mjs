import fs from 'node:fs';
import readline from 'node:readline';
import { auditToolRegistries, compactToolSchemas, estimateSessionCosts } from './analyzer.mjs';
import { MCP_PROMPTS, getMcpPrompt } from './prompts.mjs';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

const SERVER_INFO = {
  name: 'mcp-tool-token-budget',
  version: '1.1.0'
};

export const MCP_TOOLS = [
  {
    name: 'audit_mcp_tools_json',
    description: 'Audit an exported MCP tools JSON file for context-window token overhead, oversized descriptions, deep schemas, and tool name collisions.',
    annotations: {
      title: 'Audit MCP Tools JSON',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        json_path: { type: 'string', description: 'Path to a JSON file containing { servers: [...] } or { tools: [...] }.' },
        max_tokens: { type: 'number', description: 'Optional token budget threshold.' },
        turns: { type: 'number', description: 'Coding session turn count for USD estimation (default 50).' }
      },
      required: ['json_path']
    }
  },
  {
    name: 'estimate_mcp_session_cost',
    description: 'Estimate uncached vs prompt-cached USD overhead for a given MCP tool token count over a multi-turn coding session.',
    annotations: {
      title: 'Estimate MCP Session Cost',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tool_tokens: { type: 'number', description: 'Total pre-turn MCP tool schema tokens.' },
        turns: { type: 'number', description: 'Number of turns in the session (default 50).' }
      },
      required: ['tool_tokens']
    }
  },
  {
    name: 'compact_mcp_tools_preview',
    description: 'Preview token savings by compacting verbose MCP tool descriptions and stripping redundant schema metadata.',
    annotations: {
      title: 'Preview Compacted MCP Schemas',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        tools: { type: 'array', description: 'Array of MCP tool objects ({ name, description, inputSchema }).' }
      },
      required: ['tools']
    }
  }
];

export function normalizeToolsJsonInput(parsed, defaultName = 'imported-server') {
  if (Array.isArray(parsed)) {
    return [{ name: defaultName, tools: parsed }];
  }
  if (parsed && Array.isArray(parsed.servers)) {
    return parsed.servers;
  }
  if (parsed && Array.isArray(parsed.tools)) {
    return [{ name: parsed.name || defaultName, tools: parsed.tools }];
  }
  throw new Error('JSON must be an array of tools, { tools: [...] }, or { servers: [{ name, tools }] }.');
}

export function handleMcpRequest(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  if (method === 'notifications/initialized') return null;

  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : DEFAULT_PROTOCOL_VERSION;
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {}, prompts: { listChanged: false } },
        serverInfo: SERVER_INFO
      }
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS }
    };
  }

  if (method === 'prompts/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { prompts: MCP_PROMPTS }
    };
  }

  if (method === 'prompts/get') {
    const prompt = getMcpPrompt(params?.name, params?.arguments || {});
    if (!prompt) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown prompt: ${params?.name || ''}` }
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: prompt
    };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};
    try {
      if (toolName === 'audit_mcp_tools_json') {
        const parsed = JSON.parse(fs.readFileSync(args.json_path, 'utf8'));
        const servers = normalizeToolsJsonInput(parsed);
        const report = auditToolRegistries(servers, {
          maxTokens: args.max_tokens,
          turns: args.turns || 50
        });
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] }
        };
      }
      if (toolName === 'estimate_mcp_session_cost') {
        const est = estimateSessionCosts(args.tool_tokens, args.turns || 50);
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(est, null, 2) }] }
        };
      }
      if (toolName === 'compact_mcp_tools_preview') {
        const preview = compactToolSchemas(args.tools || []);
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(preview, null, 2) }] }
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` }
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `Tool error: ${err.message}` }]
        }
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` }
  };
}

export function runMcpStdioServer(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }
    const response = handleMcpRequest(parsed);
    if (response) {
      output.write(JSON.stringify(response) + '\n');
    }
  });
}
