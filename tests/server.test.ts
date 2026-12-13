import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { PAY_TO_ADDRESS } from "../src/client.js";
import { createClobRadarMcpServer } from "../src/server.js";

function parseToolJson(result: { content: Array<{ type: string; text?: string }>; isError?: boolean }) {
  const first = result.content[0];
  expect(first?.type).toBe("text");
  return JSON.parse(first?.text ?? "{}");
}

describe("clobradar-mcp server (InMemoryTransport)", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function connectClient(opts: { apiKey?: string; fetchFn: typeof fetch }) {
    const server = createClobRadarMcpServer({
      baseUrl: "https://api.clobradar.com",
      apiKey: opts.apiKey ?? "",
      fetchFn: opts.fetchFn,
    });
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    cleanups.push(async () => {
      await client.close();
      await server.close();
    });
    return client;
  }

  it("registers all 21 read-only tools plus 5 local CLOB V2 execution tools with accurate annotations", async () => {
    const client = await connectClient({
      fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "audit_pre_trade_risk",
      "check_pool_toxicity",
      "check_spread_guard",
      "get_alpha_desk_preview",
      "get_builder_attribution_spec",
      "get_daily_digest",
      "get_maker_bundle",
      "get_odds_pulse",
      "get_ornn_oracle",
      "get_smart_money_rewards",
      "get_telemetry_lenses",
      "get_telemetry_summary",
      "get_top_pools",
      "get_weather_alpha",
      "get_x402_catalog",
      "get_yield_radar",
      "mint_day_pass",
      "mint_sprint_pass",
      "poly_cancel_all",
      "poly_cancel_order",
      "poly_get_open_orders",
      "poly_place_limit_order",
      "poly_place_two_sided_lp_pair",
      "scan_cross_venue_arb",
      "scan_negrisk_dispersion",
      "simulate_lp_quote_plan",
    ]);
    const localExecNames = new Set([
      "poly_place_limit_order",
      "poly_place_two_sided_lp_pair",
      "poly_cancel_order",
      "poly_cancel_all",
      "poly_get_open_orders",
    ]);
    for (const tool of listed.tools) {
      if (!localExecNames.has(tool.name) || tool.name === "poly_get_open_orders") {
        expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(tool.annotations?.destructiveHint).toBe(false);
      } else {
        expect(tool.annotations?.readOnlyHint).toBe(false);
        const expectedDestructive = tool.name === "poly_cancel_order" || tool.name === "poly_cancel_all";
        expect(tool.annotations?.destructiveHint).toBe(expectedDestructive);
      }
    }
  });

  it("calls public tools (summary, x402 catalog, builder spec) and handles 400 INVALID_FILTER", async () => {
    const seenUrls: string[] = [];
    const client = await connectClient({
      fetchFn: async (input) => {
        const url = String(input);
        seenUrls.push(url);
        const u = new URL(url);
        if (u.pathname === "/api/v1/telemetry/summary") {
          if (u.searchParams.get("q") === "bad") {
            return new Response(
              JSON.stringify({ ok: false, code: "INVALID_FILTER", error: "Invalid sort key." }),
              { status: 400, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({ ok: true, scored_count: 141, preview_pools: [{ condition_id: "0x1" }] }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.pathname === "/.well-known/x402.json") {
          return new Response(
            JSON.stringify({ x402Version: 2, payTo: PAY_TO_ADDRESS, priceUsdc: "0.25", amountAtomic: "250000" }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.pathname === "/api/builder/attribution-spec") {
          return new Response(
            JSON.stringify({ ok: true, non_custodial: true, order_struct: { version: "CLOB_V2" } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });

    const summaryRes = await client.callTool({
      name: "get_telemetry_summary",
      arguments: { fee_family: "crypto", paired: true, q: "btc", sort: "est_daily_usd" },
    });
    expect(summaryRes.isError).not.toBe(true);
    expect(parseToolJson(summaryRes as never).scored_count).toBe(141);
    expect(seenUrls[0]).toBe(
      "https://api.clobradar.com/api/v1/telemetry/summary?fee_family=crypto&paired=1&q=btc&sort=est_daily_usd",
    );

    const badRes = await client.callTool({
      name: "get_telemetry_summary",
      arguments: { q: "bad" },
    });
    expect(badRes.isError).toBe(true);
    expect(parseToolJson(badRes as never)).toMatchObject({ ok: false, status: 400, code: "INVALID_FILTER" });

    const catRes = await client.callTool({ name: "get_x402_catalog", arguments: {} });
    expect(catRes.isError).not.toBe(true);
    expect(parseToolJson(catRes as never).payTo).toBe(PAY_TO_ADDRESS);

    const specRes = await client.callTool({ name: "get_builder_attribution_spec", arguments: {} });
    expect(specRes.isError).not.toBe(true);
    expect(parseToolJson(specRes as never).non_custodial).toBe(true);
  });

  it("decodes 402 PAYMENT-REQUIRED challenges and handles Bearer vs payment_signature precedence, 401, and 429", async () => {
    const challengePayload = {
      x402Version: 2,
      error: "Payment Required",
      resource: { url: "https://api.clobradar.com/api/x402/yield-radar", description: "CLOB telemetry" },
      accepts: [
        { scheme: "exact", network: "eip155:8453", amount: "250000", payTo: PAY_TO_ADDRESS },
        { scheme: "exact", network: "eip155:137", amount: "250000", payTo: PAY_TO_ADDRESS },
      ],
      extensions: { bazaar: { info: { input: { type: "http" } } } },
    };
    const encodedChallenge = Buffer.from(JSON.stringify(challengePayload), "utf8").toString("base64");
    const encodedReceipt = Buffer.from(
      JSON.stringify({ success: true, transaction: "0x" + "11".repeat(32), network: "eip155:8453" }),
      "utf8",
    ).toString("base64");

    // 1) Unauthenticated -> 402
    const anonClient = await connectClient({
      fetchFn: async () =>
        new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
          status: 402,
          headers: { "content-type": "application/json", "PAYMENT-REQUIRED": encodedChallenge },
        }),
    });
    const res402 = await anonClient.callTool({ name: "get_yield_radar", arguments: { limit: 10 } });
    expect(res402.isError).toBe(true);
    expect(parseToolJson(res402 as never)).toMatchObject({
      ok: false,
      status: 402,
      code: "PAYMENT_REQUIRED",
      price_usdc: "0.25",
      amount_atomic: "250000",
      pay_to: PAY_TO_ADDRESS,
      networks: ["eip155:8453", "eip155:137"],
    });

    // 2) Bearer vs payment_signature precedence, 401, 429
    const capturedHeaders: Array<Record<string, string>> = [];
    const keyClient = await connectClient({
      apiKey: "cyr_live_test_key_1234",
      fetchFn: async (input, init) => {
        const hdrs = new Headers(init?.headers);
        capturedHeaders.push(Object.fromEntries(hdrs.entries()));
        const u = new URL(String(input));
        if (hdrs.get("payment-signature")) {
          return new Response(JSON.stringify({ pools: [{ condition_id: "0xpaid" }] }), {
            status: 200,
            headers: { "content-type": "application/json", "PAYMENT-RESPONSE": encodedReceipt },
          });
        }
        if (u.searchParams.get("cluster") === "TRIGGER_401") {
          return new Response(JSON.stringify({ ok: false, error: "invalid_api_key" }), { status: 401 });
        }
        if (u.searchParams.get("cluster") === "TRIGGER_429") {
          return new Response(JSON.stringify({ ok: false, error: "rate_limited" }), {
            status: 429,
            headers: { "retry-after": "12" },
          });
        }
        return new Response(JSON.stringify({ pools: [{ condition_id: "0xbearer" }] }), { status: 200 });
      },
    });

    const bearerRes = await keyClient.callTool({
      name: "get_yield_radar",
      arguments: { limit: 25, min_daily_usd: 5, two_sided_only: true },
    });
    expect(bearerRes.isError).not.toBe(true);
    expect(parseToolJson(bearerRes as never).pools[0].condition_id).toBe("0xbearer");
    expect(capturedHeaders[0].authorization).toBe("Bearer cyr_live_test_key_1234");
    expect(capturedHeaders[0]["payment-signature"]).toBeUndefined();

    const sigRes = await keyClient.callTool({
      name: "get_yield_radar",
      arguments: { payment_signature: "base64_x402_proof" },
    });
    expect(sigRes.isError).not.toBe(true);
    const sigJson = parseToolJson(sigRes as never);
    expect(sigJson.pools[0].condition_id).toBe("0xpaid");
    expect(sigJson.payment_response.transaction).toBe("0x" + "11".repeat(32));
    expect(capturedHeaders[1]["payment-signature"]).toBe("base64_x402_proof");
    expect(capturedHeaders[1].authorization).toBeUndefined();

    const res401 = await keyClient.callTool({
      name: "get_yield_radar",
      arguments: { cluster: "TRIGGER_401" },
    });
    expect(res401.isError).toBe(true);
    expect(parseToolJson(res401 as never)).toMatchObject({ ok: false, status: 401, code: "UNAUTHORIZED" });

    const res429 = await keyClient.callTool({
      name: "get_yield_radar",
      arguments: { cluster: "TRIGGER_429" },
    });
    expect(res429.isError).toBe(true);
    expect(parseToolJson(res429 as never)).toMatchObject({
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      retry_after: "12",
    });
  });

  it("handles 403 PRO_TIER_REQUIRED and client-side slicing on get_telemetry_lenses", async () => {
    const starterClient = await connectClient({
      apiKey: "cyr_live_starter",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            ok: false,
            code: "PRO_TIER_REQUIRED",
            error: "Orderbook depth lenses and 24h history require Builder Pro ($249/mo) or Quant Desk ($599/mo).",
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        ),
    });

    const starterRes = await starterClient.callTool({ name: "get_telemetry_lenses", arguments: {} });
    expect(starterRes.isError).toBe(true);
    expect(parseToolJson(starterRes as never)).toMatchObject({
      ok: false,
      status: 403,
      code: "PRO_TIER_REQUIRED",
    });

    const proClient = await connectClient({
      apiKey: "cyr_live_pro",
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            captured_iso: "2026-12-03T04:45:00.000Z",
            scored_count: 141,
            lens_source: "cron",
            orderbook_lenses: {
              "0xaaa": { condition_id: "0xaaa", bids: [[0.5, 100]], asks: [[0.52, 100]] },
              "0xbbb": { condition_id: "0xbbb", bids: [[0.4, 200]], asks: [[0.42, 200]] },
              "0xccc": { condition_id: "0xccc", bids: [[0.6, 300]], asks: [[0.62, 300]] },
            },
            history_ring: [{ captured_iso: "2026-12-03T04:30:00.000Z" }, { captured_iso: "2026-12-03T04:45:00.000Z" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });

    const slicedRes = await proClient.callTool({
      name: "get_telemetry_lenses",
      arguments: { condition_id: "0xBBB", include_history: false },
    });
    expect(slicedRes.isError).not.toBe(true);
    const slicedJson = parseToolJson(slicedRes as never);
    expect(Object.keys(slicedJson.orderbook_lenses)).toEqual(["0xbbb"]);
    expect(slicedJson.returned_lens_count).toBe(1);
    expect(slicedJson.total_lens_count).toBe(3);
    expect(slicedJson.history_ring).toEqual([]);

    const limitedRes = await proClient.callTool({
      name: "get_telemetry_lenses",
      arguments: { max_lenses: 2 },
    });
    const limitedJson = parseToolJson(limitedRes as never);
    expect(Object.keys(limitedJson.orderbook_lenses)).toEqual(["0xaaa", "0xbbb"]);
    expect(limitedJson.history_ring).toHaveLength(2);
  });

  it("supports get_top_pools ($0.03 x402 challenge decoding and Bearer/signature auth)", async () => {
    const topPoolsChallenge = {
      x402Version: 2,
      error: "Payment Required",
      resource: { url: "https://api.clobradar.com/api/x402/top-pools", description: "Top 25 pools" },
      accepts: [
        { scheme: "exact", network: "eip155:8453", amount: "30000", payTo: PAY_TO_ADDRESS },
        { scheme: "exact", network: "eip155:137", amount: "30000", payTo: PAY_TO_ADDRESS },
      ],
      extensions: { bazaar: { info: { input: { type: "http", method: "GET" } } } },
    };
    const encoded = Buffer.from(JSON.stringify(topPoolsChallenge), "utf8").toString("base64");
    const anonClient = await connectClient({
      fetchFn: async (input) => {
        const u = new URL(String(input));
        expect(u.pathname).toBe("/api/x402/top-pools");
        expect(u.searchParams.get("limit")).toBe("10");
        return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
          status: 402,
          headers: { "content-type": "application/json", "PAYMENT-REQUIRED": encoded },
        });
      },
    });
    const res402 = await anonClient.callTool({ name: "get_top_pools", arguments: { limit: 10 } });
    expect(res402.isError).toBe(true);
    expect(parseToolJson(res402 as never)).toMatchObject({
      ok: false,
      status: 402,
      code: "PAYMENT_REQUIRED",
      price_usdc: "0.03",
      amount_atomic: "30000",
      pay_to: PAY_TO_ADDRESS,
    });

    const paidClient = await connectClient({
      apiKey: "cyr_live_sprint_key",
      fetchFn: async (input, init) => {
        const hdrs = new Headers(init?.headers);
        expect(new URL(String(input)).pathname).toBe("/api/x402/top-pools");
        expect(hdrs.get("authorization")).toBe("Bearer cyr_live_sprint_key");
        return new Response(
          JSON.stringify({ endpoint: "/api/x402/top-pools", limit: 25, pools: [{ condition_id: "0xtop1" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const okRes = await paidClient.callTool({ name: "get_top_pools", arguments: { two_sided_only: true } });
    expect(okRes.isError).not.toBe(true);
    expect(parseToolJson(okRes as never).pools[0].condition_id).toBe("0xtop1");
  });

  it("supports V3.3 micro-x402 tools ($0.002 toxicity, $0.005 negrisk & lp-quote-plan) with sub-cent price decoding", async () => {
    const mk402 = (path: string, atomic: string) => {
      const challenge = {
        x402Version: 2,
        error: "Payment Required",
        resource: { url: `https://api.clobradar.com${path}`, description: path },
        accepts: [
          { scheme: "exact", network: "eip155:8453", amount: atomic, payTo: PAY_TO_ADDRESS },
          { scheme: "exact", network: "eip155:137", amount: atomic, payTo: PAY_TO_ADDRESS },
        ],
      };
      return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(challenge), "utf8").toString("base64"),
        },
      });
    };

    const anonClient = await connectClient({
      fetchFn: async (input) => {
        const u = new URL(String(input));
        if (u.pathname === "/api/x402/toxicity-check") return mk402(u.pathname, "2000");
        if (u.pathname === "/api/x402/negrisk-arb") return mk402(u.pathname, "5000");
        if (u.pathname === "/api/x402/lp-quote-plan") return mk402(u.pathname, "5000");
        return new Response("not found", { status: 404 });
      },
    });

    const tox402 = await anonClient.callTool({ name: "check_pool_toxicity", arguments: { limit: 5 } });
    expect(tox402.isError).toBe(true);
    expect(parseToolJson(tox402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.002",
      amount_atomic: "2000",
    });

    const neg402 = await anonClient.callTool({ name: "scan_negrisk_dispersion", arguments: { min_legs: 3 } });
    expect(neg402.isError).toBe(true);
    expect(parseToolJson(neg402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.005",
      amount_atomic: "5000",
    });

    const lp402 = await anonClient.callTool({
      name: "simulate_lp_quote_plan",
      arguments: { size_usdc: 500, two_sided: true },
    });
    expect(lp402.isError).toBe(true);
    expect(parseToolJson(lp402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.005",
      amount_atomic: "5000",
    });

    const authUrls: string[] = [];
    const paidClient = await connectClient({
      apiKey: "cyr_live_micro_key",
      fetchFn: async (input, init) => {
        authUrls.push(String(input));
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer cyr_live_micro_key");
        return new Response(JSON.stringify({ ok: true, endpoint: new URL(String(input)).pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const okTox = await paidClient.callTool({ name: "check_pool_toxicity", arguments: { slug: "btc" } });
    expect(okTox.isError).not.toBe(true);
    const okNeg = await paidClient.callTool({ name: "scan_negrisk_dispersion", arguments: { event_slug: "fed" } });
    expect(okNeg.isError).not.toBe(true);
    const okLp = await paidClient.callTool({
      name: "simulate_lp_quote_plan",
      arguments: { size_usdc: 1000, two_sided: false },
    });
    expect(okLp.isError).not.toBe(true);

    expect(authUrls).toEqual([
      "https://api.clobradar.com/api/x402/toxicity-check?slug=btc",
      "https://api.clobradar.com/api/x402/negrisk-arb?event_slug=fed",
      "https://api.clobradar.com/api/x402/lp-quote-plan?size_usdc=1000&two_sided=0",
    ]);
  });

  it("supports V3.6 check_spread_guard ($0.001) and get_odds_pulse ($0.002) tools", async () => {
    const mk402 = (path: string, atomic: string) => {
      const challenge = {
        x402Version: 2,
        error: "Payment Required",
        resource: { url: `https://api.clobradar.com${path}`, description: path },
        accepts: [
          { scheme: "exact", network: "eip155:8453", amount: atomic, payTo: PAY_TO_ADDRESS },
          { scheme: "exact", network: "eip155:137", amount: atomic, payTo: PAY_TO_ADDRESS },
        ],
      };
      return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
        status: 402,
        headers: {
          "content-type": "application/json",
          "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(challenge), "utf8").toString("base64"),
        },
      });
    };

    const anonClient = await connectClient({
      fetchFn: async (input) => {
        const u = new URL(String(input));
        if (u.pathname === "/api/x402/spread-guard") return mk402(u.pathname, "1000");
        if (u.pathname === "/api/x402/odds-pulse") return mk402(u.pathname, "2000");
        return new Response("not found", { status: 404 });
      },
    });

    const guard402 = await anonClient.callTool({ name: "check_spread_guard", arguments: { slug: "btc", max_toxicity: 40 } });
    expect(guard402.isError).toBe(true);
    expect(parseToolJson(guard402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.001",
      amount_atomic: "1000",
    });

    const pulse402 = await anonClient.callTool({ name: "get_odds_pulse", arguments: { q: "fed", sort: "movers" } });
    expect(pulse402.isError).toBe(true);
    expect(parseToolJson(pulse402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.002",
      amount_atomic: "2000",
    });

    const authUrls: string[] = [];
    const paidClient = await connectClient({
      apiKey: "cyr_live_v36_key",
      fetchFn: async (input, init) => {
        authUrls.push(String(input));
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer cyr_live_v36_key");
        return new Response(JSON.stringify({ ok: true, endpoint: new URL(String(input)).pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const okGuard = await paidClient.callTool({
      name: "check_spread_guard",
      arguments: { slug: "btc", max_toxicity: 35, limit: 3 },
    });
    expect(okGuard.isError).not.toBe(true);

    const okPulse = await paidClient.callTool({
      name: "get_odds_pulse",
      arguments: { q: "fed", cluster: "CLUSTER:FOMC_RATES", min_volume_24h: 10000, sort: "volume", limit: 5 },
    });
    expect(okPulse.isError).not.toBe(true);

    expect(authUrls).toEqual([
      "https://api.clobradar.com/api/x402/spread-guard?slug=btc&max_toxicity=35&limit=3",
      "https://api.clobradar.com/api/x402/odds-pulse?q=fed&cluster=CLUSTER%3AFOMC_RATES&min_volume_24h=10000&sort=volume&limit=5",
    ]);
  });

  it("supports V3.9 cross-venue-arb, pre-trade-audit, day-pass, and sprint-pass tools", async () => {
    const seenRequests: Array<{ method: string; url: string; body?: string; sig?: string | null }> = [];
    const client = await connectClient({
      apiKey: "cyr_live_v39_key",
      fetchFn: async (input, init) => {
        const hdrs = new Headers(init?.headers);
        const method = init?.method ?? "GET";
        const url = String(input);
        const body = typeof init?.body === "string" ? init.body : undefined;
        seenRequests.push({ method, url, body, sig: hdrs.get("payment-signature") });
        if (url.endsWith("/api/x402/day-pass") && !hdrs.get("payment-signature")) {
          const challenge = {
            x402Version: 2,
            error: "Payment Required",
            accepts: [{ scheme: "exact", network: "eip155:8453", amount: "2990000", payTo: PAY_TO_ADDRESS }],
          };
          return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
            status: 402,
            headers: {
              "content-type": "application/json",
              "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(challenge), "utf8").toString("base64"),
            },
          });
        }
        return new Response(
          JSON.stringify({ ok: true, endpoint: new URL(url).pathname, api_key: url.includes("pass") ? "cyr_live_new" : undefined }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });

    const arbRes = await client.callTool({
      name: "scan_cross_venue_arb",
      arguments: { q: "fed", min_net_bps: 50, category: "finance", limit: 5 },
    });
    expect(arbRes.isError).not.toBe(true);

    const auditRes = await client.callTool({
      name: "audit_pre_trade_risk",
      arguments: { slug: "btc", side: "LP_TWO_SIDED", size_usdc: 500 },
    });
    expect(auditRes.isError).not.toBe(true);

    const day402 = await client.callTool({ name: "mint_day_pass", arguments: { label: "bot-1" } });
    expect(day402.isError).toBe(true);
    expect(parseToolJson(day402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "2.99",
      amount_atomic: "2990000",
    });

    const sprintOk = await client.callTool({
      name: "mint_sprint_pass",
      arguments: { label: "desk-pro", payment_signature: "sig_sprint_15" },
    });
    expect(sprintOk.isError).not.toBe(true);
    expect(parseToolJson(sprintOk as never).api_key).toBe("cyr_live_new");

    expect(seenRequests[0]).toMatchObject({
      method: "GET",
      url: "https://api.clobradar.com/api/x402/cross-venue-arb?q=fed&min_net_bps=50&category=finance&limit=5",
    });
    expect(seenRequests[1]).toMatchObject({
      method: "GET",
      url: "https://api.clobradar.com/api/x402/pre-trade-audit?slug=btc&side=LP_TWO_SIDED&size_usdc=500",
    });
    expect(seenRequests[2]).toMatchObject({
      method: "POST",
      url: "https://api.clobradar.com/api/x402/day-pass",
      body: JSON.stringify({ label: "bot-1" }),
    });
    expect(seenRequests[3]).toMatchObject({
      method: "POST",
      url: "https://api.clobradar.com/api/x402/sprint-pass",
      body: JSON.stringify({ label: "desk-pro" }),
      sig: "sig_sprint_15",
    });
  });

  it("supports V6.4 get_alpha_desk_preview, get_weather_alpha ($0.08), and get_ornn_oracle ($0.08) tools", async () => {
    const seenUrls: string[] = [];
    const client = await connectClient({
      apiKey: "cyr_live_v64_key",
      fetchFn: async (input, init) => {
        const hdrs = new Headers(init?.headers);
        const url = String(input);
        seenUrls.push(url);
        const u = new URL(url);
        if (u.pathname === "/api/x402/weather-alpha" && u.searchParams.get("icao") === "ANONYMOUS") {
          const challenge = {
            x402Version: 2,
            error: "Payment Required",
            accepts: [{ scheme: "exact", network: "eip155:8453", amount: "80000", payTo: PAY_TO_ADDRESS }],
          };
          return new Response(JSON.stringify({ x402Version: 2, error: "Payment Required" }), {
            status: 402,
            headers: {
              "content-type": "application/json",
              "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(challenge), "utf8").toString("base64"),
            },
          });
        }
        if (u.pathname !== "/api/v1/alpha-desk/preview") {
          expect(hdrs.get("authorization")).toBe("Bearer cyr_live_v64_key");
        }
        return new Response(JSON.stringify({ ok: true, endpoint: u.pathname }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const prevRes = await client.callTool({ name: "get_alpha_desk_preview", arguments: {} });
    expect(prevRes.isError).not.toBe(true);

    const w402 = await client.callTool({ name: "get_weather_alpha", arguments: { icao: "ANONYMOUS" } });
    expect(w402.isError).toBe(true);
    expect(parseToolJson(w402 as never)).toMatchObject({
      ok: false,
      status: 402,
      price_usdc: "0.08",
      amount_atomic: "80000",
    });

    const wOk = await client.callTool({
      name: "get_weather_alpha",
      arguments: { icao: "LTFM", mode: "LOCKOUT", min_edge_bps: 300, limit: 10 },
    });
    expect(wOk.isError).not.toBe(true);

    const oOk = await client.callTool({
      name: "get_ornn_oracle",
      arguments: { gpu: "B200", exclude_toxic: true, limit: 8 },
    });
    expect(oOk.isError).not.toBe(true);

    expect(seenUrls).toEqual([
      "https://api.clobradar.com/api/v1/alpha-desk/preview",
      "https://api.clobradar.com/api/x402/weather-alpha?icao=ANONYMOUS",
      "https://api.clobradar.com/api/x402/weather-alpha?icao=LTFM&mode=LOCKOUT&min_edge_bps=300&limit=10",
      "https://api.clobradar.com/api/x402/ornn-oracle?gpu=B200&exclude_toxic=1&limit=8",
    ]);
  });
});
