#!/usr/bin/env node
import fs from 'node:fs';
import { auditToolRegistries, compactToolSchemas, formatMarkdownReport } from '../src/analyzer.mjs';
import { introspectStdioServer } from '../src/introspect.mjs';
import { normalizeToolsJsonInput, runMcpStdioServer } from '../src/mcp.mjs';

const VERSION = '1.1.0';

function parseArgs(argv) {
  const args = { _: [] };
  const ddIdx = argv.indexOf('--');
  const mainArgv = ddIdx >= 0 ? argv.slice(0, ddIdx) : argv;
  args.passthrough = ddIdx >= 0 ? argv.slice(ddIdx + 1) : [];

  for (let i = 0; i < mainArgv.length; i++) {
    const token = mainArgv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = mainArgv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function printHelp() {
  console.log(`mcp-tool-token-budget v${VERSION}
Audit MCP server tool schemas for context-window token bloat, session cost overhead, and CI budgets.

USAGE
  mcp-tool-token-budget demo [--max-tokens 4000] [--format md|json]
  mcp-tool-token-budget audit-json <tools.json> [--max-tokens N] [--turns 50] [--format md|json]
  mcp-tool-token-budget audit-config <mcp-config.json> [--max-tokens N] [--turns 50] [--format md|json]
  mcp-tool-token-budget inspect-stdio [--name server] [--max-tokens N] -- <command> [args...]
  mcp-tool-token-budget compact <tools.json>
  mcp-tool-token-budget mcp

EXIT CODES
  0  Audit passed (or no --max-tokens set)
  1  Usage or runtime error
  2  Token budget exceeded (--max-tokens gate failed)
`);
}

function buildDemoServers() {
  return [
    {
      name: 'verbose-monolith-mcp',
      tools: [
        {
          name: 'search_everything',
          description:
            'Searches across issues, pull requests, wikis, commits, releases, discussions, and deployment pipelines. Always prefer this tool before asking clarifying questions. Supports complex boolean operators, date ranges, author filters, label exclusions, pagination cursors, and custom sort expressions. Do not call more than five times per turn unless explicitly requested by the user. ' +
            'When formatting results, include title, URL, state, author, timestamps, and truncated body snippets for every matching entity in descending recency order. Also validates permissions automatically and falls back to public scope when private tokens are absent.',
          inputSchema: {
            type: 'object',
            title: 'SearchEverythingInput',
            properties: {
              query: { type: 'string', description: 'Full search query string with optional boolean operators.' },
              scope: { type: 'string', enum: ['issues', 'prs', 'commits', 'wiki', 'all'] },
              repo: { type: 'string' },
              author: { type: 'string' },
              labels: { type: 'array', items: { type: 'string' } },
              state: { type: 'string' },
              since: { type: 'string' },
              until: { type: 'string' },
              sort: { type: 'string' },
              order: { type: 'string' },
              page: { type: 'number' },
              per_page: { type: 'number' },
              filters: {
                type: 'object',
                properties: {
                  nested: {
                    type: 'object',
                    properties: {
                      deep: { type: 'object', properties: { flag: { type: 'boolean' } } }
                    }
                  }
                }
              }
            },
            required: ['query']
          }
        }
      ]
    },
    {
      name: 'ainestra-multimodal-mcp',
      tools: [
        {
          name: 'generate_image',
          description: 'Generate an image from a prompt via OpenAI-compatible Images API.',
          inputSchema: {
            type: 'object',
            properties: {
              prompt: { type: 'string' },
              model: { type: 'string' },
              size: { type: 'string' }
            },
            required: ['prompt']
          }
        },
        {
          name: 'generate_video',
          description: 'Start an async text-to-video or image-to-video task.',
          inputSchema: {
            type: 'object',
            properties: {
              prompt: { type: 'string' },
              aspect_ratio: { type: 'string' }
            },
            required: ['prompt']
          }
        }
      ]
    }
  ];
}

function emitReport(report, format) {
  if (format === 'json') {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatMarkdownReport(report));
  }
  if (report.budgetExceeded) {
    process.exit(2);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'help';

  if (args.version || cmd === '--version' || cmd === '-v') {
    console.log(VERSION);
    return;
  }
  if (cmd === 'help' || args.help || cmd === '--help') {
    printHelp();
    return;
  }
  if (cmd === 'mcp') {
    runMcpStdioServer();
    return;
  }

  const maxTokens = args['max-tokens'] ? Number(args['max-tokens']) : null;
  const turns = args.turns ? Number(args.turns) : 50;
  const format = args.format === 'json' ? 'json' : 'md';

  if (cmd === 'demo') {
    const report = auditToolRegistries(buildDemoServers(), { maxTokens, turns });
    emitReport(report, format);
    return;
  }

  if (cmd === 'audit-json') {
    const file = args._[1];
    if (!file || !fs.existsSync(file)) {
      throw new Error('Provide an existing JSON file path.');
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const servers = normalizeToolsJsonInput(parsed);
    const report = auditToolRegistries(servers, { maxTokens, turns });
    emitReport(report, format);
    return;
  }

  if (cmd === 'compact') {
    const file = args._[1];
    if (!file || !fs.existsSync(file)) {
      throw new Error('Provide an existing JSON file path.');
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const servers = normalizeToolsJsonInput(parsed);
    const allTools = servers.flatMap((s) => s.tools || []);
    console.log(JSON.stringify(compactToolSchemas(allTools), null, 2));
    return;
  }

  if (cmd === 'inspect-stdio') {
    const cmdLine = args.passthrough;
    if (!cmdLine || cmdLine.length === 0) {
      throw new Error('Provide a stdio MCP command after `--`, e.g. inspect-stdio -- node server.mjs');
    }
    const tools = await introspectStdioServer({
      command: cmdLine[0],
      args: cmdLine.slice(1),
      timeoutMs: Number(args.timeout || 10_000)
    });
    const report = auditToolRegistries([{ name: String(args.name || cmdLine[0]), tools }], { maxTokens, turns });
    emitReport(report, format);
    return;
  }

  if (cmd === 'audit-config') {
    const file = args._[1];
    if (!file || !fs.existsSync(file)) {
      throw new Error('Provide an existing MCP config JSON path (with mcpServers).');
    }
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    const mcpServers = cfg.mcpServers || {};
    const registries = [];
    for (const [name, entry] of Object.entries(mcpServers)) {
      if (!entry || entry.disabled || !entry.command) continue;
      const tools = await introspectStdioServer({
        command: entry.command,
        args: Array.isArray(entry.args) ? entry.args : [],
        env: entry.env || {},
        timeoutMs: Number(args.timeout || 10_000)
      });
      registries.push({ name, tools });
    }
    const report = auditToolRegistries(registries, { maxTokens, turns });
    emitReport(report, format);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
