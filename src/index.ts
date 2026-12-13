#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClobRadarMcpServer } from "./server.js";

async function main(): Promise<void> {
  const server = createClobRadarMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("clobradar-mcp fatal error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
