FROM node:22-alpine
LABEL io.modelcontextprotocol.server.name="io.github.AthrunChen/mcp-tool-token-budget"
WORKDIR /app
COPY package.json ./
COPY bin ./bin
COPY src ./src
USER node
ENTRYPOINT ["node", "/app/bin/mcp-tool-token-budget.mjs", "mcp"]
