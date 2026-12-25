/**
 * Public reference input / cached-read USD rates per 1M tokens for estimating
 * how much MCP tool-schema overhead costs across multi-turn coding sessions.
 */
export const MODEL_INPUT_RATES = {
  'claude-opus-5-6': { inputPer1M: 5.0, cacheReadPer1M: 0.5 },
  'claude-sonnet-5-6': { inputPer1M: 3.0, cacheReadPer1M: 0.3 },
  'claude-opus-4-8': { inputPer1M: 5.0, cacheReadPer1M: 0.5 },
  'claude-fable-5': { inputPer1M: 3.0, cacheReadPer1M: 0.3 },
  'gpt-6.3-astra': { inputPer1M: 2.5, cacheReadPer1M: 0.25 },
  'gpt-6.2-sol': { inputPer1M: 2.0, cacheReadPer1M: 0.2 },
  'gpt-5.6-sol': { inputPer1M: 2.0, cacheReadPer1M: 0.2 },
  'gpt-5.6-luna': { inputPer1M: 0.5, cacheReadPer1M: 0.05 },
  'gemini-4-carbon': { inputPer1M: 1.25, cacheReadPer1M: 0.125 },
  'deepseek-v4.1-flash': { inputPer1M: 0.2, cacheReadPer1M: 0.02 },
  'deepseek-v4-pro': { inputPer1M: 0.28, cacheReadPer1M: 0.028 },
  'glm-5.3-flash': { inputPer1M: 0.4, cacheReadPer1M: 0.04 },
  'glm-5.2': { inputPer1M: 0.5, cacheReadPer1M: 0.05 },
  'kimi-k2.7-code': { inputPer1M: 0.5, cacheReadPer1M: 0.05 },
  'kimi-k3': { inputPer1M: 0.6, cacheReadPer1M: 0.06 },
  'qwen-3.8-max': { inputPer1M: 0.8, cacheReadPer1M: 0.08 },
  'minimax-m3': { inputPer1M: 0.45, cacheReadPer1M: 0.045 }
};

/**
 * Calibrated token estimator for JSON tool definitions & English/CJK descriptions.
 * JSON syntax characters ({ } [ ] : , ") tend to pack slightly denser than prose (~3.6 chars/token).
 */
export function estimateTokens(value) {
  if (value === null || value === undefined) return 0;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return 0;
  const cjkChars = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const nonCjkLen = Math.max(0, text.length - cjkChars);
  const punctCount = (text.match(/[{}\[\]:,"]/g) || []).length;
  const est = cjkChars * 1.4 + nonCjkLen / 3.8 + punctCount * 0.12;
  return Math.max(1, Math.ceil(est));
}

function measureSchemaDepth(obj, depth = 0) {
  if (!obj || typeof obj !== 'object') return depth;
  let maxDepth = depth;
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      const childDepth = measureSchemaDepth(val, depth + 1);
      if (childDepth > maxDepth) maxDepth = childDepth;
    }
  }
  return maxDepth;
}

/**
 * Audit one or more MCP server tool registries:
 *   servers = [{ name: string, tools: Array<{ name, description, inputSchema }> }]
 */
export function auditToolRegistries(servers = [], options = {}) {
  const maxTokensBudget = options.maxTokens ? Number(options.maxTokens) : null;
  const descriptionWarnTokens = Number(options.descriptionWarnTokens || 120);
  const maxSchemaDepthWarn = Number(options.maxSchemaDepthWarn || 5);
  const maxPropertiesWarn = Number(options.maxPropertiesWarn || 12);
  const turnsPerSession = Number(options.turns || 50);

  const toolNameOwners = new Map();
  const findings = [];
  const serverSummaries = [];
  const allTools = [];
  let grandTotalTokens = 0;

  for (const srv of servers) {
    const serverName = String(srv.name || 'unnamed-server');
    const tools = Array.isArray(srv.tools) ? srv.tools : [];
    let serverTokens = 0;
    const analyzedTools = [];

    for (const tool of tools) {
      if (!tool || typeof tool !== 'object') continue;
      const toolName = String(tool.name || 'unnamed_tool');
      const desc = typeof tool.description === 'string' ? tool.description : '';
      const schema = tool.inputSchema ?? tool.parameters ?? null;

      const nameTokens = estimateTokens(toolName);
      const descriptionTokens = estimateTokens(desc);
      const schemaTokens = estimateTokens(schema);
      const totalTokens = nameTokens + descriptionTokens + schemaTokens + 8; // JSON wrapper overhead
      const schemaDepth = schema ? measureSchemaDepth(schema, 0) : 0;
      const propertyCount =
        schema && schema.properties && typeof schema.properties === 'object'
          ? Object.keys(schema.properties).length
          : 0;

      serverTokens += totalTokens;

      const toolIssues = [];
      if (descriptionTokens > descriptionWarnTokens) {
        const issue = {
          code: 'oversized_tool_description',
          severity: 'high',
          server: serverName,
          tool: toolName,
          tokens: descriptionTokens,
          message: `Description uses ~${descriptionTokens} tokens (threshold ${descriptionWarnTokens}); trim boilerplate or move examples to docs.`
        };
        toolIssues.push(issue);
        findings.push(issue);
      }
      if (!schema) {
        const issue = {
          code: 'missing_input_schema',
          severity: 'medium',
          server: serverName,
          tool: toolName,
          message: 'Tool is missing an explicit inputSchema object.'
        };
        toolIssues.push(issue);
        findings.push(issue);
      }
      if (schemaDepth >= maxSchemaDepthWarn) {
        const issue = {
          code: 'deeply_nested_schema',
          severity: 'medium',
          server: serverName,
          tool: toolName,
          depth: schemaDepth,
          message: `inputSchema nesting depth is ${schemaDepth} (threshold ${maxSchemaDepthWarn}), inflating prompt tokens and hurting tool-call accuracy.`
        };
        toolIssues.push(issue);
        findings.push(issue);
      }
      if (propertyCount >= maxPropertiesWarn) {
        const issue = {
          code: 'excessive_properties',
          severity: 'medium',
          server: serverName,
          tool: toolName,
          propertyCount,
          message: `Tool declares ${propertyCount} top-level parameters (threshold ${maxPropertiesWarn}); consider splitting or grouping rare flags.`
        };
        toolIssues.push(issue);
        findings.push(issue);
      }

      if (toolNameOwners.has(toolName)) {
        const issue = {
          code: 'duplicate_tool_name',
          severity: 'high',
          server: serverName,
          tool: toolName,
          message: `Tool name "${toolName}" collides with server "${toolNameOwners.get(toolName)}".`
        };
        toolIssues.push(issue);
        findings.push(issue);
      } else {
        toolNameOwners.set(toolName, serverName);
      }

      const item = {
        server: serverName,
        name: toolName,
        totalTokens,
        descriptionTokens,
        schemaTokens,
        schemaDepth,
        propertyCount,
        issues: toolIssues.map((i) => i.code)
      };
      analyzedTools.push(item);
      allTools.push(item);
    }

    grandTotalTokens += serverTokens;
    serverSummaries.push({
      name: serverName,
      toolCount: analyzedTools.length,
      totalTokens: serverTokens,
      avgTokensPerTool: analyzedTools.length > 0 ? Math.round(serverTokens / analyzedTools.length) : 0
    });
  }

  serverSummaries.sort((a, b) => b.totalTokens - a.totalTokens);
  allTools.sort((a, b) => b.totalTokens - a.totalTokens);

  const budgetExceeded = maxTokensBudget !== null && grandTotalTokens > maxTokensBudget;
  if (budgetExceeded) {
    findings.push({
      code: 'budget_exceeded',
      severity: 'high',
      server: '*',
      tool: '*',
      tokens: grandTotalTokens,
      budget: maxTokensBudget,
      message: `Total MCP tool overhead (~${grandTotalTokens} tokens) exceeds budget (${maxTokensBudget} tokens).`
    });
  }

  const sessionCostEstimates = estimateSessionCosts(grandTotalTokens, turnsPerSession);

  return {
    serverCount: servers.length,
    toolCount: allTools.length,
    totalTokens: grandTotalTokens,
    contextShare128kPct: Math.round((grandTotalTokens / 128_000) * 10000) / 100,
    maxTokensBudget,
    budgetExceeded,
    turnsPerSession,
    servers: serverSummaries,
    topTools: allTools.slice(0, 15),
    findings,
    sessionCostEstimates
  };
}

/**
 * Estimate USD overhead of sending `toolTokens` on every turn of a coding session.
 */
export function estimateSessionCosts(toolTokens, turns = 50) {
  const tokens = Math.max(0, Number(toolTokens || 0));
  const n = Math.max(1, Number(turns || 50));
  const out = {};

  for (const [model, rates] of Object.entries(MODEL_INPUT_RATES)) {
    const uncachedUsd = ((tokens * n) / 1_000_000) * rates.inputPer1M;
    // Assume turn 1 uncached + remaining turns hit prompt cache
    const cachedUsd =
      (tokens / 1_000_000) * rates.inputPer1M +
      ((tokens * Math.max(0, n - 1)) / 1_000_000) * rates.cacheReadPer1M;

    out[model] = {
      uncachedSessionUsd: roundUsd(uncachedUsd),
      cachedSessionUsd: roundUsd(cachedUsd)
    };
  }
  return out;
}

/**
 * Produce a safe compacted version of a tool list (first sentence descriptions, stripped examples/titles)
 * and report exact token savings.
 */
export function compactToolSchemas(tools = []) {
  const beforeTokens = tools.reduce((acc, t) => acc + estimateTokens(t), 0);
  const compacted = tools.map((tool) => {
    const desc = typeof tool.description === 'string' ? tool.description.trim() : '';
    const firstSentence = desc.split(/(?<=[.!?。！？])\s+/)[0]?.slice(0, 160) || desc.slice(0, 160);
    return {
      name: tool.name,
      description: firstSentence,
      inputSchema: stripSchemaNoise(tool.inputSchema)
    };
  });
  const afterTokens = compacted.reduce((acc, t) => acc + estimateTokens(t), 0);
  const savedTokens = Math.max(0, beforeTokens - afterTokens);
  const savedPct = beforeTokens > 0 ? Math.round((savedTokens / beforeTokens) * 10000) / 100 : 0;

  return { beforeTokens, afterTokens, savedTokens, savedPct, tools: compacted };
}

function stripSchemaNoise(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(stripSchemaNoise);
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'examples' || k === 'title' || k === '$comment') continue;
    if (k === 'description' && typeof v === 'string') {
      out[k] = v.trim().split(/(?<=[.!?。！？])\s+/)[0]?.slice(0, 100) || v.slice(0, 100);
      continue;
    }
    out[k] = stripSchemaNoise(v);
  }
  return out;
}

export function formatMarkdownReport(report) {
  const lines = [
    '# MCP Tool Token Budget Report',
    '',
    `- **MCP servers audited**: ${report.serverCount}`,
    `- **Total tools**: ${report.toolCount}`,
    `- **Estimated pre-turn token overhead**: ~${report.totalTokens.toLocaleString()} tokens (${report.contextShare128kPct}% of a 128K context window)`,
    `- **Budget gate**: ${report.maxTokensBudget === null ? 'not set' : report.budgetExceeded ? `FAILED (>${report.maxTokensBudget.toLocaleString()} tokens)` : `PASS (<=${report.maxTokensBudget.toLocaleString()} tokens)`}`,
    '',
    '## Per-Server Breakdown',
    '',
    '| Server | Tools | Est. Tokens | Avg / Tool |',
    '| --- | ---: | ---: | ---: |'
  ];

  for (const s of report.servers) {
    lines.push(`| \`${s.name}\` | ${s.toolCount} | ${s.totalTokens.toLocaleString()} | ${s.avgTokensPerTool} |`);
  }

  lines.push(
    '',
    `## Estimated ${report.turnsPerSession}-Turn Coding Session Overhead (Tool Definitions Only)`,
    '',
    '| Model | Uncached Session USD | With Prompt Caching USD |',
    '| --- | ---: | ---: |'
  );
  for (const [model, cost] of Object.entries(report.sessionCostEstimates)) {
    lines.push(`| \`${model}\` | $${cost.uncachedSessionUsd.toFixed(4)} | $${cost.cachedSessionUsd.toFixed(4)} |`);
  }

  lines.push('', '## Top Token-Heavy Tools', '', '| Server | Tool | Est. Tokens | Desc | Schema | Flags |', '| --- | --- | ---: | ---: | ---: | --- |');
  for (const t of report.topTools.slice(0, 10)) {
    lines.push(
      `| \`${t.server}\` | \`${t.name}\` | ${t.totalTokens} | ${t.descriptionTokens} | ${t.schemaTokens} | ${t.issues.join(', ') || 'ok'} |`
    );
  }

  if (report.findings.length > 0) {
    lines.push('', '## Findings', '');
    for (const f of report.findings) {
      lines.push(`- **[${f.severity.toUpperCase()}] \`${f.code}\`** (\`${f.server}/${f.tool}\`): ${f.message}`);
    }
  }

  return lines.join('\n');
}

function roundUsd(n) {
  return Math.round(n * 1_000_000) / 1_000_000;
}
