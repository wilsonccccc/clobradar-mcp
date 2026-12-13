import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ClobRadarApiClient } from "./client.js";
import { CancelAllSchema, CancelOrderSchema, GetOpenOrdersSchema, PlaceLimitOrderSchema, PlaceTwoSidedLpPairSchema, execCancelAll, execCancelOrder, execGetOpenOrders, execPlaceLimitOrder, execPlaceTwoSidedLpPair, } from "./poly_clob_exec.js";
const READ_ONLY_ANNOTATIONS = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
};
function toToolResponse(result) {
    if (result.ok) {
        const payload = result.paymentResponse
            ? { ...result.data, payment_response: result.paymentResponse }
            : result.data;
        return {
            content: [
                {
                    type: "text",
                    text: JSON.stringify(payload, null, 2),
                },
            ],
        };
    }
    return {
        isError: true,
        content: [
            {
                type: "text",
                text: JSON.stringify(result, null, 2),
            },
        ],
    };
}
function toLocalExecResponse(result) {
    if (result.ok === false) {
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: JSON.stringify(result, null, 2),
                },
            ],
        };
    }
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify(result, null, 2),
            },
        ],
    };
}
export function createClobRadarMcpServer(config = {}) {
    const client = new ClobRadarApiClient(config);
    const server = new McpServer({
        name: "com.clobradar/clobradar",
        version: "2.0.0",
    });
    server.registerTool("get_telemetry_summary", {
        title: "Get Polymarket CLOB Reward Telemetry Summary",
        description: "Fetch the free 15-minute Polymarket CLOB liquidity-reward universe census, rank bands, fee-regime histograms, and 3 delayed exemplar pools from GET /api/v1/telemetry/summary (read-only impersonal telemetry).",
        inputSchema: {
            fee_family: z
                .enum(["all", "crypto", "sports", "politics", "finance", "entertainment", "tech", "none", "zero", "other"])
                .optional()
                .describe("Normalized fee-regime family filter ('zero' aliases 'none')."),
            paired: z.boolean().optional().describe("When true, restrict exemplar sampling to two-sided eligible pools."),
            q: z.string().max(80).optional().describe("Case-insensitive substring search over title, slugs, or cluster."),
            sort: z
                .enum(["est_daily_usd", "pool_daily_usd", "shield_usdc", "jumps_5c_7d"])
                .optional()
                .describe("Exemplar sort metric."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getTelemetrySummary(args)));
    server.registerTool("get_daily_digest", {
        title: "Get Daily Top-3 Low-Jump Reward Pools Digest",
        description: "Fetch the free ($0) daily Top-3 low-jump, thick-shield Polymarket liquidity-reward pools digest and shareable briefs from GET /api/v1/telemetry/daily-digest.",
        inputSchema: {},
        annotations: READ_ONLY_ANNOTATIONS,
    }, async () => toToolResponse(await client.getDailyDigest()));
    server.registerTool("get_x402_catalog", {
        title: "Get x402 v2 Payment Discovery Catalog",
        description: "Fetch machine-readable x402 v2 USDC payment discovery metadata (payTo recipient, $0.03 top-pools & $0.25 full snapshot/lenses USDC prices, Base eip155:8453 & Polygon eip155:137 assets) from GET /.well-known/x402.json.",
        inputSchema: {},
        annotations: READ_ONLY_ANNOTATIONS,
    }, async () => toToolResponse(await client.getX402Catalog()));
    server.registerTool("get_builder_attribution_spec", {
        title: "Get Non-Custodial Polymarket Builder Attribution Spec",
        description: "Fetch the non-custodial Polymarket CLOB_V2 bytes32 builder order schema, RemoteBuilderConfig endpoint details, and exclude_eu_west_2 region policy from GET /api/builder/attribution-spec.",
        inputSchema: {},
        annotations: READ_ONLY_ANNOTATIONS,
    }, async () => toToolResponse(await client.getBuilderAttributionSpec()));
    server.registerTool("check_spread_guard", {
        title: "Check Polymarket Pre-Quote Spread Guard ($0.001 x402)",
        description: "Ultra-low-cost ($0.001 / 1000 atomic Base/Polygon/Solana USDC or Bearer key) 1ms pre-quote heartbeat guard from GET /api/x402/spread-guard: green/caution/halt status, safe_to_quote boolean, toxicity score, bid/ask, FIFO shield depth, and 7d 5c jumps.",
        inputSchema: {
            condition_id: z.string().optional().describe("Optional Polymarket condition_id (0x...)."),
            slug: z.string().optional().describe("Optional market_slug or event_slug filter."),
            max_toxicity: z.number().int().min(0).max(100).optional().describe("Max toxicity score for green status (default 45)."),
            limit: z.number().int().min(1).max(10).optional().describe("Max guarded pools returned (1..10, default 5)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.001 / 1000 atomic Base/Polygon/Solana USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.checkSpreadGuard(args)));
    server.registerTool("get_odds_pulse", {
        title: "Get Polymarket Real-Money Odds Pulse & 24h Movers ($0.002 x402)",
        description: "Broad-audience ($0.002 / 2000 atomic Base/Polygon/Solana USDC or Bearer key) Polymarket real-money implied probability, 24h movers, liquidity confidence bands, and jump-volatility scanner from GET /api/x402/odds-pulse.",
        inputSchema: {
            q: z.string().max(80).optional().describe("Optional keyword search across title, slugs, and semantic cluster."),
            slug: z.string().optional().describe("Optional market_slug or event_slug filter."),
            condition_id: z.string().optional().describe("Optional Polymarket condition_id (0x...)."),
            cluster: z.string().optional().describe("Optional semantic cluster filter."),
            min_volume_24h: z.number().min(0).optional().describe("Optional minimum 24h USDC volume filter."),
            sort: z.enum(["movers", "volume", "rewards", "confidence"]).optional().describe("Ranking metric (default movers)."),
            limit: z.number().int().min(1).max(25).optional().describe("Max markets returned (1..25, default 10)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.002 / 2000 atomic Base/Polygon/Solana USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getOddsPulse(args)));
    server.registerTool("check_pool_toxicity", {
        title: "Check Polymarket Pool Toxicity & Jump Risk ($0.002 x402)",
        description: "High-frequency ($0.002 / 2000 atomic Base/Polygon USDC or Bearer key) microstructure adverse-selection probe from GET /api/x402/toxicity-check: 0-100 toxicity score, book skew, turnover-to-shield ratio, and calm/moderate/elevated band.",
        inputSchema: {
            condition_id: z.string().optional().describe("Optional Polymarket condition_id (0x...)."),
            slug: z.string().optional().describe("Optional market_slug or event_slug filter."),
            limit: z.number().int().min(1).max(25).optional().describe("Max pools when no slug/condition_id supplied (default 10)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.002 / 2000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.checkPoolToxicity(args)));
    server.registerTool("scan_negrisk_dispersion", {
        title: "Scan Multi-Outcome NegRisk Implied-Yes Dispersion ($0.005 x402)",
        description: "High-frequency ($0.005 / 5000 atomic Base/Polygon USDC or Bearer key) scanner from GET /api/x402/negrisk-arb computing sum of implied-Yes midpoints and unit-sum dispersion across multi-outcome Polymarket events.",
        inputSchema: {
            event_slug: z.string().optional().describe("Optional event_slug substring filter."),
            min_legs: z.number().int().min(2).max(20).optional().describe("Minimum distinct conditions in event (default 2)."),
            limit: z.number().int().min(1).max(50).optional().describe("Max multi-leg events returned (default 20)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.005 / 5000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.scanNegRiskDispersion(args)));
    server.registerTool("simulate_lp_quote_plan", {
        title: "Simulate Passive LP Q-Score Share & Unsigned CLOB_V2 Template ($0.005 x402)",
        description: "High-frequency ($0.005 / 5000 atomic Base/Polygon USDC or Bearer key) quadratic Q-score share calculator and non-custodial unsigned CLOB_V2 passive quote parameter template from GET /api/x402/lp-quote-plan.",
        inputSchema: {
            size_usdc: z.number().min(10).max(100000).optional().describe("Hypothetical passive LP notional in USDC (default 250)."),
            two_sided: z.boolean().optional().describe("Split symmetrically across both sides on eligible pools (default true)."),
            condition_id: z.string().optional().describe("Optional condition_id filter."),
            slug: z.string().optional().describe("Optional market_slug or event_slug filter."),
            limit: z.number().int().min(1).max(25).optional().describe("Max pool plans returned (default 10)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.005 / 5000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.simulateLpQuotePlan(args)));
    server.registerTool("get_top_pools", {
        title: "Get Lightweight Top-25 Uncrowded Polymarket Reward Pools ($0.03 x402)",
        description: "Fetch compact 18-field top-25 uncrowded Polymarket CLOB liquidity-reward pools from GET /api/x402/top-pools. Authenticates via payment_signature (x402 $0.03 / 30000 atomic Base/Polygon USDC) or any active CLOBRADAR_API_KEY ($15 7d Sprint, $39/mo LP Starter, $99-$599/mo); unpaid calls return a structured HTTP 402 payment challenge.",
        inputSchema: {
            limit: z.number().int().min(1).max(25).optional().describe("Max compact pool rows to return (1..25, default 25)."),
            min_daily_usd: z.number().min(0).optional().describe("Minimum modeled daily reward USD at a $250 slot."),
            min_shield_usdc: z.number().min(0).optional().describe("Minimum FIFO queue shield depth in USDC."),
            two_sided_only: z.boolean().optional().describe("Filter to two-sided 3x Q-score eligible pools."),
            fee_type: z
                .string()
                .optional()
                .describe("Canonical fee regime (e.g. zero_fees, fee_free, maker_rebate_crypto, sports_fee)."),
            cluster: z.string().optional().describe("Exact semantic cluster identifier (e.g. CLUSTER:FOMC_RATES)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.03 / 30000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getTopPools(args)));
    server.registerTool("get_smart_money_rewards", {
        title: "Get Polymarket Smart-Money Positions x Active Reward Pools ($0.05 x402)",
        description: "CLOB Radar (clobradar) ($0.05 / 50000 atomic Base/Polygon USDC or Bearer key) cross-reference of top Polymarket PnL leaderboard wallet positions against active CLOB liquidity-reward pools, FIFO queue shields, and 7d jump-risk scores from GET /api/x402/smart-money-rewards.",
        inputSchema: {
            time_period: z.enum(["DAY", "WEEK", "MONTH", "ALL"]).optional().describe("Leaderboard PnL window (default WEEK)."),
            whale_count: z.number().int().min(3).max(10).optional().describe("Top PnL wallets sampled (default 5)."),
            limit: z.number().int().min(1).max(25).optional().describe("Max consensus markets returned (1..25, default 15)."),
            reward_only: z.boolean().optional().describe("Restrict results to active reward-pool overlaps (default false)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.05 / 50000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getSmartMoneyRewards(args)));
    server.registerTool("get_maker_bundle", {
        title: "Get All-in-One Polymarket Market-Maker Decision Bundle ($0.08 x402)",
        description: "CLOB Radar (clobradar) all-in-one ($0.08 / 80000 atomic Base/Polygon USDC or Bearer key) decision bundle from GET /api/x402/maker-bundle: top uncrowded reward pools, 0-100 toxicity & jump-risk scores, NegRisk dispersion, and unsigned CLOB_V2 quote templates in 1 call.",
        inputSchema: {
            size_usdc: z.number().min(10).max(100000).optional().describe("Hypothetical passive LP notional in USDC (default 250)."),
            two_sided: z.boolean().optional().describe("Split symmetrically across both sides on eligible pools (default true)."),
            max_toxicity: z.number().int().min(0).max(100).optional().describe("Max 0-100 toxicity score filter (default 45)."),
            limit: z.number().int().min(1).max(25).optional().describe("Max bundled pools returned (1..25, default 10)."),
            fee_type: z.string().optional().describe("Optional fee regime filter (zero_fees, maker_rebate_crypto, sports_fee)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.08 / 80000 atomic Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getMakerBundle(args)));
    server.registerTool("get_yield_radar", {
        title: "Get Full 41-Field CLOB Yield Radar Snapshot",
        description: "Fetch the full 41-field ranked Polymarket CLOB liquidity-reward telemetry feed from GET /api/x402/yield-radar. Authenticates via payment_signature (x402 $0.25 Base/Polygon USDC) or CLOBRADAR_API_KEY ($15 7d Sprint / $39 LP Starter / $99-$599/mo); unpaid calls return a structured HTTP 402 payment challenge.",
        inputSchema: {
            limit: z.number().int().min(1).max(500).optional().describe("Max pool rows to return (1..500, default 50)."),
            min_daily_usd: z.number().min(0).optional().describe("Minimum modeled daily reward USD at a $250 slot."),
            min_shield_usdc: z.number().min(0).optional().describe("Minimum FIFO queue shield depth in USDC."),
            two_sided_only: z.boolean().optional().describe("Filter to two-sided 3x Q-score eligible pools."),
            fee_type: z
                .string()
                .optional()
                .describe("Canonical fee regime (e.g. zero_fees, fee_free, maker_rebate_crypto, sports_fee)."),
            cluster: z.string().optional().describe("Exact semantic cluster identifier (e.g. CLUSTER:FOMC_RATES)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.25 Base/Polygon USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getYieldRadar(args)));
    server.registerTool("get_telemetry_lenses", {
        title: "Get Top-60 5-Level Orderbook Depth Lenses & 24h History",
        description: "Fetch 5-level orderbook depth lenses (top 60 markets) and the 24h snapshot history ring from GET /api/v1/telemetry/lenses. Requires 7-Day Pro Sprint Pass ($15), Builder Pro ($249/mo), Quant Desk ($599/mo), or x402/MPP $0.25 payment; Starter/Day Pass keys receive structured 403 PRO_TIER_REQUIRED.",
        inputSchema: {
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.25 Base/Polygon/Solana USDC); overrides Bearer key."),
            condition_id: z
                .string()
                .optional()
                .describe("Optional client-side filter to return a single market's lens by condition_id."),
            max_lenses: z
                .number()
                .int()
                .min(1)
                .max(60)
                .optional()
                .describe("Optional client-side limit on number of orderbook lenses returned (1..60)."),
            include_history: z
                .boolean()
                .optional()
                .default(true)
                .describe("Client-side toggle: set false to omit the 96-point 24h history_ring to save context tokens."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getTelemetryLenses(args)));
    server.registerTool("scan_cross_venue_arb", {
        title: "Scan Polymarket vs Kalshi Cross-Venue Net Arb ($0.05 x402/MPP)",
        description: "Compare Polymarket CLOB pools against clean non-parlay Kalshi binary markets ($0.05 / 50000 atomic USDC or Bearer key): conservative entity/strike match confidence, gross_arb_bps, fee-adjusted net_arb_bps, leg direction, and venue URLs.",
        inputSchema: {
            q: z.string().max(80).optional().describe("Optional keyword search."),
            min_net_bps: z.number().int().min(0).max(5000).optional().describe("Minimum net edge in bps (default 0)."),
            category: z
                .enum(["all", "politics", "crypto", "sports", "finance", "tech", "other"])
                .optional()
                .describe("Optional category filter."),
            limit: z.number().int().min(1).max(25).optional().describe("Max matched pairs (1..25, default 10)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.05 USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.scanCrossVenueArb(args)));
    server.registerTool("audit_pre_trade_risk", {
        title: "Audit Polymarket Pre-Trade Risk & Resolution Traps ($0.09 x402/MPP)",
        description: "Deterministic pre-execution risk & UMA resolution-trap audit ($0.09 / 90000 atomic USDC or Bearer key): toxicity, FIFO shield vs size_usdc slippage, fee breakeven, NegRisk dispersion, PASS/CAUTION/BLOCK verdict, and verifiable SHA-256 audit_hash.",
        inputSchema: {
            condition_id: z.string().optional().describe("Optional Polymarket condition_id (0x...)."),
            slug: z.string().optional().describe("Optional market_slug or event_slug filter."),
            side: z.enum(["YES", "NO", "LP_TWO_SIDED"]).optional().describe("Trade or LP side (default YES)."),
            size_usdc: z.number().min(10).max(100000).optional().describe("Intended position or LP slot notional in USDC (default 250)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.09 USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.auditPreTradeRisk(args)));
    server.registerTool("mint_day_pass", {
        title: "Mint 24h Prepaid API Day Pass ($2.99 x402/MPP)",
        description: "Purchase a 24-hour cyr_live_* Bearer key (5,000 req/24h across all telemetry & decision routes) via one $2.99 x402/MPP USDC call to eliminate per-call 402 settlement latency.",
        inputSchema: {
            label: z.string().max(64).optional().describe("Optional non-PII client label."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($2.99 USDC)."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.mintDayPass(args)));
    server.registerTool("mint_sprint_pass", {
        title: "Mint 7-Day Pro Sprint Pass ($15.00 x402/MPP)",
        description: "Purchase a 7-day Pro cyr_live_* Bearer key (unlocks Top-60 5-level orderbook lenses, 24h history, full snapshot, all micro-probes, decision engines, and Builder signing) via one $15.00 x402/MPP USDC call.",
        inputSchema: {
            label: z.string().max(64).optional().describe("Optional non-PII desk/bot label."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($15.00 USDC)."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.mintSprintPass(args)));
    server.registerTool("get_alpha_desk_preview", {
        title: "Get Live Alpha Desk Preview ($0)",
        description: "Fetch the free ($0) Live Alpha Desk summary: 4-GPU multi-cloud OCPI spot rates (H100/H200/B200/B300), Weather 2.0 settled track record, inactive 30m historical tape, and redacted active signal counts.",
        inputSchema: {},
        annotations: READ_ONLY_ANNOTATIONS,
    }, async () => toToolResponse(await client.getAlphaDeskPreview()));
    server.registerTool("get_weather_alpha", {
        title: "Get Weather 2.0 METAR Alpha Feed ($0.08 x402/MPP)",
        description: "Unlock live Weather 2.0 METAR & 122-member NWP ensemble telemetry signals, posterior probabilities, net edge bps, and non-custodial CLOB_V2 limit-order templates ($0.08 USDC via x402/MPP or active Bearer key).",
        inputSchema: {
            icao: z.string().optional().describe("Optional ICAO weather station code filter (e.g. RJTT, KJFK, LTFM)."),
            mode: z.string().optional().describe("Optional signal mode filter (e.g. LOCKOUT, ENSEMBLE)."),
            min_edge_bps: z.number().int().min(0).max(5000).optional().describe("Minimum model-vs-market net edge bps."),
            limit: z.number().int().min(1).max(50).optional().describe("Max delayed signals returned (1..50)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.08 USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getWeatherAlpha(args)));
    server.registerTool("get_ornn_oracle", {
        title: "Get Ornn Multi-Cloud GPU Fair-Value Oracle ($0.08 x402/MPP)",
        description: "Unlock Ornn Asian GPU rental (H100/H200/B200/B300) fair-value probabilities, mispricing bps, adverse-selection toxicity shield, and non-custodial CLOB_V2 quote templates ($0.08 USDC via x402/MPP or active Bearer key).",
        inputSchema: {
            gpu: z.string().optional().describe("Optional GPU filter (ALL, H100, H200, B200, B300)."),
            exclude_toxic: z.boolean().optional().describe("Exclude TOXIC_YES_OVERPRICED contracts."),
            limit: z.number().int().min(1).max(50).optional().describe("Max Ornn contracts returned (1..50)."),
            payment_signature: z
                .string()
                .optional()
                .describe("Optional x402 v2 PAYMENT-SIGNATURE header payload ($0.08 USDC); overrides Bearer key."),
        },
        annotations: READ_ONLY_ANNOTATIONS,
    }, async (args) => toToolResponse(await client.getOrnnOracle(args)));
    // ============================================================================
    // Local Non-Custodial Polymarket CLOB V2 Execution Tools (POLY_PRIVATE_KEY)
    // ============================================================================
    server.registerTool("poly_place_limit_order", {
        title: "Place Local Non-Custodial Polymarket CLOB V2 Limit Order",
        description: "Sign and optionally submit a Polymarket CLOB V2 limit order locally using POLY_PRIVATE_KEY (0% builder fee via 0x26d8dc...; supports sigType 0/1/2/3 ERC-7739, tick rounding, local spend caps, and dry_run: true).",
        inputSchema: PlaceLimitOrderSchema.shape,
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async (args) => toLocalExecResponse(await execPlaceLimitOrder(args)));
    server.registerTool("poly_place_two_sided_lp_pair", {
        title: "Place Atomic Two-Sided Polymarket LP Pair (Batch POST /orders)",
        description: "Sign and atomically submit a two-sided YES+NO passive LP quote batch to POST /orders (0% builder fee; rejects crossed books yes_price + no_price >= 0.99 and attaches c_3_0_warning if min < 0.33).",
        inputSchema: PlaceTwoSidedLpPairSchema.shape,
        annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
    }, async (args) => toLocalExecResponse(await execPlaceTwoSidedLpPair(args)));
    server.registerTool("poly_cancel_order", {
        title: "Cancel Polymarket CLOB Order Locally",
        description: "Cancel a single open Polymarket CLOB order via DELETE /order using local L2 HMAC auth.",
        inputSchema: CancelOrderSchema.shape,
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, async (args) => toLocalExecResponse(await execCancelOrder(args)));
    server.registerTool("poly_cancel_all", {
        title: "Cancel All Polymarket CLOB Orders (or by Market/Token)",
        description: "Cancel all open orders (DELETE /cancel-all) or market/token-scoped orders (DELETE /cancel-market-orders). Requires confirm: true.",
        inputSchema: CancelAllSchema.shape,
        annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, async (args) => toLocalExecResponse(await execCancelAll(args)));
    server.registerTool("poly_get_open_orders", {
        title: "Get Local Wallet Open Polymarket CLOB Orders",
        description: "Fetch open Polymarket CLOB orders from GET /data/orders using local L2 HMAC credentials.",
        inputSchema: GetOpenOrdersSchema.shape,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
    }, async (args) => toLocalExecResponse(await execGetOpenOrders(args)));
    return server;
}
