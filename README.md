# clobradar-mcp (`v2.0.0`)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-basedrick-clobradar-mcp-a2833a40/badge.svg)](https://www.tensorblock.co/mcp/servers/github-basedrick-clobradar-mcp-a2833a40)

Official Model Context Protocol (MCP) server for **CLOB Radar** (`https://clobradar.com/`), providing AI agents, Polymarket liquidity-reward LPs, weather/GPU quant desks, and CLOB bots with **30 live market-telemetry tools** (`https://api.clobradar.com/mcp`) plus **5 local non-custodial `0 / 0 bps` Polymarket CLOB V2 execution tools**.

- **Zero-dependency GitHub Quickstart:** `npx -y github:basedrick/clobradar-mcp`
- **Official MCP Registry:** `com.clobradar/clobradar` (`v2.0.0`)
- **SDK & Integration Docs:** https://clobradar.com/docs
- **Verified `0 / 0 bps` Fee Proof:** [Polymarket Builder Fee Schedule](https://clob.polymarket.com/fees/builder-fees/0x26d8dc5aebe5a8892cc89139a7793c0005bb8f7e7202ff20d9adfa37e013a5eb) (`0 bps` maker / `0 bps` taker)
- **Chrome MV3 Overlay (`permissions: []`):** https://github.com/basedrick/clobradar-poly-overlay

---

## Glama MCP Listing

[![CLOB Radar MCP connector](https://glama.ai/mcp/connectors/com.clobradar/clobradar/badges/score.svg)](https://glama.ai/mcp/connectors/com.clobradar/clobradar)

Inspect and test **CLOB Radar** directly on the [Glama MCP connector listing](https://glama.ai/mcp/connectors/com.clobradar/clobradar):
- Browse the live server tool definitions and independent [tool definition quality](https://tdqs.dev) score badge
- Test the live `https://api.clobradar.com/mcp` endpoint interactively online using [MCP Inspector](https://glama.ai/mcp/inspector)

---

## Quickstart

### 1. Zero-Install Remote Streamable HTTP MCP (Recommended)

Connect directly to `com.clobradar/clobradar` (`30` read-only telemetry tools; supports free `?trial=1` calls + permissionless x402 v2 / MPP USDC):

```json
{
  "mcpServers": {
    "clobradar": {
      "url": "https://api.clobradar.com/mcp"
    }
  }
}
```

### 2. Local Stdio (`npx` directly from GitHub — zero npmjs dependency)

Run all `30` remote telemetry tools **plus `5` local non-custodial CLOB V2 signing tools** (`poly_place_limit_order`, `poly_place_two_sided_lp_pair`, `poly_cancel_order`, `poly_cancel_all`, `poly_get_open_orders`) with mandatory `dry_run: true` preview and hard local spend caps (`$50`/order, `$250`/day default):

```bash
npx -y github:basedrick/clobradar-mcp
```

Or configure inside Claude Desktop / Cursor / Windsurf / Cline `mcp.json`:

```json
{
  "mcpServers": {
    "clobradar": {
      "command": "npx",
      "args": ["-y", "github:basedrick/clobradar-mcp"],
      "env": {
        "CLOBRADAR_API_KEY": "cyr_live_optional_subscriber_key"
      }
    }
  }
}
```

---

## Key Capabilities (`35` Unified Tools)

- **Polymarket CLOB Liquidity Reward Radar:** `8,600+` pools ranked by quadratic Q-score share, FIFO queue shield depth, 7d 5c jump count, and fee regime
- **0 / 0 bps Non-Custodial CLOB V2 Execution (Local Only):** EOA (`sigType=0`), Proxy/Safe, and DepositWallet ERC-7739 (`sigType=3`) + `EXCHANGE_V3` parity via `POST https://api.clobradar.com/api/builder/public-sign` (`0` private keys ever touch remote servers)
- **Polymarket vs Kalshi & 15-Leg NegRisk Arb:** Real-time cross-venue dispersion and fee-adjusted net arbitrage bps
- **Weather 2.0 METAR & 122-Member Ensemble:** High-frequency airport station temperature & precipitation probability telemetry
- **Ornn Multi-Cloud GPU OCPI Spot Oracle:** Live H100/H200/B200/B300 rental midpoints & mispricing flags
- **Pre-Trade Toxicity & Resolution Audits:** Spread-Guard `HALT` alerts, Gamma UMA dispute rules, and Wallet Smart Scores (`-100` to `+100`)

---

## Safe Harbor & Non-Custodial Scope

`clobradar-mcp` publishes **impersonal market telemetry and non-custodial client signing tooling only**, pursuant to `15 U.S.C. § 80b-2(a)(11)(D)` (*Lowe v. SEC*, 472 U.S. 181 (1985)) and `17 CFR § 4.14(a)(9)`.

- Zero wallet custody: remote servers strictly reject private keys (`400 NON_CUSTODIAL_VIOLATION`)
- Strict `exclude_eu_west_2` compliance policy

---

## Free Trial, Passes & x402 / MPP Pricing

- **Free Tools & Trial:** `get_telemetry_summary`, `get_daily_digest`, `get_alpha_desk_preview`, `get_builder_attribution_spec`, and `claim_free_trial_key` (`$0` — `3` free live Pro calls/day/IP, also via `?trial=1`)
- **Prepaid Direct USDC Passes:** `$0.10` (1h Session) · `$0.49` (24h Agent Lite) · `$2.99` (24h Full) · `$15.00` (7d Pro Sprint) · `$49.00` (Full Dataset) at https://clobradar.com/#pricing
- **Pay-Per-Call (`x402 v2` & Tempo `MPP`):** `$0.001`–`$0.25` USDC on Base (`eip155:8453`), Polygon (`eip155:137`), Solana (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`), and Tempo (`tempo:4217`)

---

## Contact

- Website: https://clobradar.com/
- SDK Docs: https://clobradar.com/docs
- Developer Reference: https://clobradar.com/developers/
- Support: `CLOB Radar Team <team@clobradar.com>`
