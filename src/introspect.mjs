import { spawn } from 'node:child_process';
import readline from 'node:readline';

/**
 * Spawn a stdio MCP server, run JSON-RPC initialize + tools/list, and return its tool definitions.
 */
export function introspectStdioServer({ command, args = [], env = {}, cwd = process.cwd(), timeoutMs = 10_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let settled = false;
    let stderrBuf = '';
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`Timed out after ${timeoutMs}ms waiting for MCP tools/list from ${command}`));
    }, timeoutMs);

    const finish = (err, tools) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(tools);
    };

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8').slice(0, 1024);
    });

    child.on('error', (err) => finish(err));
    child.on('exit', (code) => {
      if (!settled) {
        finish(new Error(`MCP server exited prematurely (code=${code}): ${stderrBuf.trim()}`));
      }
    });

    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }

      if (msg.id === 1 && msg.result) {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
      } else if (msg.id === 2) {
        if (msg.error) {
          finish(new Error(`tools/list error: ${msg.error.message || JSON.stringify(msg.error)}`));
        } else {
          const tools = Array.isArray(msg.result?.tools) ? msg.result.tools : [];
          finish(null, tools);
        }
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'mcp-tool-token-budget', version: '1.0.0' }
        }
      }) + '\n'
    );
  });
}
