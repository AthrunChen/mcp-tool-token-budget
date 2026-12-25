import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditToolRegistries, compactToolSchemas, estimateTokens, formatMarkdownReport } from '../src/analyzer.mjs';
import { introspectStdioServer } from '../src/introspect.mjs';
import { handleMcpRequest } from '../src/mcp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN_PATH = path.resolve(__dirname, '../bin/mcp-tool-token-budget.mjs');

test('auditToolRegistries flags oversized descriptions, deep schemas, excessive properties, collisions, and budget violations', () => {
  const verboseDesc = 'Always invoke this endpoint before reasoning. '.repeat(25);
  const report = auditToolRegistries(
    [
      {
        name: 'server-a',
        tools: [
          {
            name: 'mega_tool',
            description: verboseDesc,
            inputSchema: {
              type: 'object',
              properties: {
                p1: { type: 'string' },
                p2: { type: 'string' },
                p3: { type: 'string' },
                p4: { type: 'string' },
                p5: { type: 'string' },
                p6: { type: 'string' },
                p7: { type: 'string' },
                p8: { type: 'string' },
                p9: { type: 'string' },
                p10: { type: 'string' },
                p11: { type: 'string' },
                p12: { type: 'string' },
                nested: {
                  type: 'object',
                  properties: {
                    a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'string' } } } } }
                  }
                }
              }
            }
          }
        ]
      },
      {
        name: 'server-b',
        tools: [{ name: 'mega_tool', description: 'Duplicate tool name.' }]
      }
    ],
    { maxTokens: 100, turns: 50 }
  );

  const codes = report.findings.map((f) => f.code);
  assert.ok(codes.includes('oversized_tool_description'));
  assert.ok(codes.includes('excessive_properties'));
  assert.ok(codes.includes('deeply_nested_schema'));
  assert.ok(codes.includes('duplicate_tool_name'));
  assert.ok(codes.includes('missing_input_schema'));
  assert.ok(codes.includes('budget_exceeded'));
  assert.equal(report.budgetExceeded, true);
  assert.ok(report.sessionCostEstimates['claude-opus-4-8'].uncachedSessionUsd > report.sessionCostEstimates['claude-opus-4-8'].cachedSessionUsd);

  const md = formatMarkdownReport(report);
  assert.ok(md.includes('# MCP Tool Token Budget Report'));
  assert.ok(md.includes('FAILED'));
});

test('compactToolSchemas trims verbose prose and redundant metadata while preserving schema structure', () => {
  const result = compactToolSchemas([
    {
      name: 'query_docs',
      description: 'Search product documentation. Do not call this for billing issues. Extra verbose notes repeated over multiple sentences to bloat context windows unnecessarily.',
      inputSchema: {
        type: 'object',
        title: 'QueryDocsRequest',
        $comment: 'internal generated schema',
        properties: {
          q: { type: 'string', description: 'Query text. Example usage includes keywords and filters.', examples: ['pricing', 'models'] }
        },
        required: ['q']
      }
    }
  ]);

  assert.ok(result.afterTokens < result.beforeTokens);
  assert.ok(result.savedPct > 20);
  assert.equal(result.tools[0].inputSchema.title, undefined);
  assert.equal(result.tools[0].inputSchema.properties.q.examples, undefined);
  assert.deepEqual(result.tools[0].inputSchema.required, ['q']);
});

test('introspectStdioServer performs real JSON-RPC handshake against its own built-in MCP server', async () => {
  const tools = await introspectStdioServer({
    command: process.execPath,
    args: [BIN_PATH, 'mcp'],
    timeoutMs: 8000
  });
  assert.equal(tools.length, 3);
  const names = tools.map((t) => t.name);
  assert.ok(names.includes('audit_mcp_tools_json'));
  assert.ok(names.includes('estimate_mcp_session_cost'));
  assert.ok(names.includes('compact_mcp_tools_preview'));
});

test('MCP JSON-RPC handlers audit JSON file and estimate session costs accurately', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-budget-'));
  const jsonFile = path.join(tmpDir, 'tools.json');
  try {
    fs.writeFileSync(
      jsonFile,
      JSON.stringify({
        name: 'sample-mcp',
        tools: [
          {
            name: 'ping',
            description: 'Return pong.',
            inputSchema: { type: 'object', properties: {} }
          }
        ]
      })
    );

    const init = handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    assert.equal(init.result.serverInfo.name, 'mcp-tool-token-budget');
    assert.equal(init.result.protocolVersion, '2025-03-26');
    const list = handleMcpRequest({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
    assert.equal(list.result.tools.length, 3);
    for (const tool of list.result.tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.inputSchema.additionalProperties, false);
    }
    const srv = JSON.parse(fs.readFileSync(path.resolve('server.json'), 'utf8'));
    assert.equal(srv.name, 'io.github.AthrunChen/mcp-tool-token-budget');
    assert.equal(srv.packages[0].registryType, 'mcpb');
    assert.match(srv.packages[0].fileSha256, /^[a-f0-9]{64}$/);

    const auditResp = handleMcpRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'audit_mcp_tools_json', arguments: { json_path: jsonFile, max_tokens: 1000 } }
    });
    const parsed = JSON.parse(auditResp.result.content[0].text);
    assert.equal(parsed.toolCount, 1);
    assert.equal(parsed.budgetExceeded, false);

    const costResp = handleMcpRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'estimate_mcp_session_cost', arguments: { tool_tokens: 10000, turns: 50 } }
    });
    const costObj = JSON.parse(costResp.result.content[0].text);
    assert.ok(costObj['deepseek-v4.1-flash'].uncachedSessionUsd < costObj['claude-opus-5-6'].uncachedSessionUsd);
    assert.ok(costObj['deepseek-v4-pro'].uncachedSessionUsd < costObj['claude-opus-4-8'].uncachedSessionUsd);
    assert.ok(estimateTokens('hello world') >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
