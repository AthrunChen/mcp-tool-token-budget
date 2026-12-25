FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/AthrunChen/mcp-tool-token-budget" \
      org.opencontainers.image.description="Zero-dependency CLI and read-only stdio MCP server auditing MCP tool schemas for context-window token bloat and CI token budgets" \
      org.opencontainers.image.licenses="MIT" \
      io.modelcontextprotocol.server.name="io.github.AthrunChen/mcp-tool-token-budget"
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
USER node
ENTRYPOINT ["node", "/app/bin/mcp-tool-token-budget.mjs", "mcp"]
