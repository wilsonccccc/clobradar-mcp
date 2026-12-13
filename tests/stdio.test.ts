import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, "..");

describe("clobradar-mcp stdio entrypoint (dist/index.js)", () => {
  let server: http.Server;
  let baseUrl = "";

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/api/v1/telemetry/summary") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, scored_count: 141, universe: { total_reward_markets: 8853 } }));
        return;
      }
      if (reqUrl.pathname === "/api/x402/top-pools") {
        if (req.headers.authorization === "Bearer cyr_live_stdio_test") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ schema_version: "1.0.0", endpoint: "/api/x402/top-pools", pools: [{ condition_id: "0xtop" }] }));
          return;
        }
        res.writeHead(402, { "content-type": "application/json" });
        res.end(JSON.stringify({ x402Version: 2, error: "Payment Required" }));
        return;
      }
      if (reqUrl.pathname === "/api/x402/yield-radar") {
        if (req.headers.authorization === "Bearer cyr_live_stdio_test") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ schema_version: "1.0.0", pools: [{ condition_id: "0xstdio" }] }));
          return;
        }
        res.writeHead(402, { "content-type": "application/json" });
        res.end(JSON.stringify({ x402Version: 2, error: "Payment Required" }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Not found" }));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind test HTTP server");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("serves MCP tools over stdio against CLOBRADAR_BASE_URL", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(PKG_ROOT, "dist", "index.js")],
      env: {
        ...process.env,
        CLOBRADAR_BASE_URL: baseUrl,
        CLOBRADAR_API_KEY: "cyr_live_stdio_test",
      },
      stderr: "pipe",
    });
    const client = new Client({ name: "stdio-test-client", version: "1.0.0" });
    await client.connect(transport);
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name)).toContain("get_telemetry_summary");

      const sumRes = await client.callTool({ name: "get_telemetry_summary", arguments: {} });
      expect(sumRes.isError).not.toBe(true);
      const sumJson = JSON.parse((sumRes.content[0] as { text: string }).text);
      expect(sumJson.universe.total_reward_markets).toBe(8853);

      const topRes = await client.callTool({ name: "get_top_pools", arguments: { limit: 5 } });
      expect(topRes.isError).not.toBe(true);
      const topJson = JSON.parse((topRes.content[0] as { text: string }).text);
      expect(topJson.pools[0].condition_id).toBe("0xtop");

      const radarRes = await client.callTool({ name: "get_yield_radar", arguments: { limit: 1 } });
      expect(radarRes.isError).not.toBe(true);
      const radarJson = JSON.parse((radarRes.content[0] as { text: string }).text);
      expect(radarJson.pools[0].condition_id).toBe("0xstdio");
    } finally {
      await client.close();
    }
  });
});
