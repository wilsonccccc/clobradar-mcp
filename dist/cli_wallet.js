#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { CLOBRADAR_BUILDER_CODE, LOCAL_EXEC_TOOL_NAMES, LOCAL_EXEC_TOOL_SCHEMAS, dispatchLocalExecTool, } from "./poly_clob_exec.js";
const VERSION = "2.0.0";
const DEFAULT_API_BASE = process.env.CLOBRADAR_BASE_URL?.trim() || "https://api.clobradar.com";
const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const POLYGON_USDC = "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359";
const PAY_TO = "0xfA1C050f407c5f0da7242086CeCE8c3045fC1306";
const BASE_RPC = "https://mainnet.base.org";
const POLYGON_RPC = "https://polygon-bor-rpc.publicnode.com";
const UA = `clobradar-wallet-cli/${VERSION}`;
function bytesToHex(b) {
    return Buffer.from(b).toString("hex");
}
function hexToBytes(hex) {
    const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
    return new Uint8Array(Buffer.from(clean, "hex"));
}
function toChecksumAddress(rawHex40) {
    const low = rawHex40.toLowerCase().replace(/^0x/, "");
    const hashHex = bytesToHex(keccak_256(Buffer.from(low, "utf8")));
    let out = "0x";
    for (let i = 0; i < 40; i++) {
        out += Number.parseInt(hashHex[i], 16) >= 8 ? low[i].toUpperCase() : low[i];
    }
    return out;
}
export function deriveAddressFromKeyHex(keyHex) {
    const priv = hexToBytes(keyHex);
    const pub = secp256k1.getPublicKey(priv, false);
    const addrBytes = keccak_256(pub.subarray(1)).subarray(12);
    return toChecksumAddress(bytesToHex(addrBytes));
}
function pad32Address(addr) {
    const out = new Uint8Array(32);
    const raw = hexToBytes(addr);
    out.set(raw, 12);
    return out;
}
function pad32BigInt(val) {
    const hex = val.toString(16).padStart(64, "0");
    return hexToBytes(hex);
}
function concatBytes(...arrays) {
    const total = arrays.reduce((acc, a) => acc + a.byteLength, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const a of arrays) {
        out.set(a, off);
        off += a.byteLength;
    }
    return out;
}
export function signEip3009TransferAuth(params) {
    const enc = new TextEncoder();
    const domainTypeHash = keccak_256(enc.encode("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
    const transferTypeHash = keccak_256(enc.encode("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"));
    const nameHash = keccak_256(enc.encode(params.tokenName || "USD Coin"));
    const verHash = keccak_256(enc.encode(params.tokenVersion || "2"));
    const domainSeparator = keccak_256(concatBytes(domainTypeHash, nameHash, verHash, pad32BigInt(BigInt(params.chainId)), pad32Address(params.verifyingContract)));
    const structHash = keccak_256(concatBytes(transferTypeHash, pad32Address(params.from), pad32Address(params.to), pad32BigInt(params.valueAtomic), pad32BigInt(params.validAfter), pad32BigInt(params.validBefore), hexToBytes(params.nonceHex32)));
    const digest = keccak_256(concatBytes(new Uint8Array([0x19, 0x01]), domainSeparator, structHash));
    const sig = secp256k1.sign(digest, hexToBytes(params.signerHex), { lowS: true });
    const rHex = sig.r.toString(16).padStart(64, "0");
    const sHex = sig.s.toString(16).padStart(64, "0");
    const vHex = (sig.recovery + 27).toString(16).padStart(2, "0");
    return `0x${rHex}${sHex}${vHex}`;
}
function getClobRadarHome() {
    return process.env.CLOBRADAR_HOME?.trim() || path.join(os.homedir(), ".clobradar");
}
function ensureHomeDir() {
    const dir = getClobRadarHome();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
}
function loadOrCreateWallet() {
    const dir = ensureHomeDir();
    const wp = path.join(dir, "wallet.json");
    if (fs.existsSync(wp)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(wp, "utf8"));
            if (parsed?.signerHex && parsed?.address)
                return parsed;
        }
        catch {
            // recreate if corrupted
        }
    }
    const rnd = crypto.randomBytes(32);
    const signerHex = `0x${rnd.toString("hex")}`;
    const address = deriveAddressFromKeyHex(signerHex);
    const doc = {
        version: 1,
        address,
        signerHex,
        createdAt: new Date().toISOString(),
    };
    fs.writeFileSync(wp, JSON.stringify(doc, null, 2), { mode: 0o600 });
    return doc;
}
function loadConfig() {
    const dir = ensureHomeDir();
    const cp = path.join(dir, "config.json");
    const defaults = { maxPerCallUsdc: 0.05, maxPerDayUsdc: 1.0 };
    if (!fs.existsSync(cp))
        return defaults;
    try {
        const raw = JSON.parse(fs.readFileSync(cp, "utf8"));
        return {
            ...defaults,
            ...raw,
            maxPerCallUsdc: typeof raw.maxPerCallUsdc === "number" ? raw.maxPerCallUsdc : 0.05,
            maxPerDayUsdc: typeof raw.maxPerDayUsdc === "number" ? raw.maxPerDayUsdc : 1.0,
        };
    }
    catch {
        return defaults;
    }
}
function saveConfig(cfg) {
    const dir = ensureHomeDir();
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(cfg, null, 2), { mode: 0o600 });
}
async function readErc20BalanceUsdc(rpcUrl, tokenAddr, holderAddr) {
    try {
        const padded = holderAddr.toLowerCase().replace(/^0x/, "").padStart(64, "0");
        const res = await fetch(rpcUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": UA },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "eth_call",
                params: [{ to: tokenAddr, data: `0x70a08231${padded}` }, "latest"],
            }),
            signal: AbortSignal.timeout(5000),
        });
        const j = (await res.json());
        if (!j?.result || j.result === "0x")
            return 0;
        return Number(BigInt(j.result)) / 1_000_000;
    }
    catch {
        return 0;
    }
}
async function claimFreeTrialIfAvailable(cfg) {
    const today = new Date().toISOString().slice(0, 10);
    if (cfg.lastTrialDay === today && cfg.apiKey)
        return cfg.apiKey;
    try {
        const res = await fetch(`${DEFAULT_API_BASE}/api/v1/trial-key`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": UA },
            body: JSON.stringify({ label: "clobradar_cli_auto" }),
            signal: AbortSignal.timeout(8000),
        });
        const data = (await res.json());
        if (res.ok && data?.ok && data.api_key) {
            cfg.apiKey = data.api_key;
            cfg.apiKeyTier = "trial_pass";
            cfg.apiKeyExpiresAt = data.expires_at_iso;
            cfg.lastTrialDay = today;
            saveConfig(cfg);
            return data.api_key;
        }
    }
    catch {
        // non-fatal
    }
    return null;
}
function buildX402PaymentSignatureB64(wallet, accepted) {
    const network = String(accepted.network || "eip155:8453");
    const chainId = network === "eip155:137" ? 137 : 8453;
    const asset = String(accepted.asset || (chainId === 137 ? POLYGON_USDC : BASE_USDC));
    const payTo = String(accepted.payTo || PAY_TO);
    const amountStr = String(accepted.amount || accepted.maxAmountRequired || "1000");
    const amountBig = BigInt(amountStr);
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    const validAfter = 0n;
    const validBefore = nowSec + 300n;
    const nonceHex32 = `0x${crypto.randomBytes(32).toString("hex")}`;
    const extra = (accepted.extra && typeof accepted.extra === "object" ? accepted.extra : {});
    const sig = signEip3009TransferAuth({
        signerHex: wallet.signerHex,
        from: wallet.address,
        to: payTo,
        valueAtomic: amountBig,
        validAfter,
        validBefore,
        nonceHex32,
        chainId,
        verifyingContract: asset,
        tokenName: extra.name || "USD Coin",
        tokenVersion: extra.version || "2",
    });
    const payloadObj = {
        x402Version: 2,
        accepted: {
            scheme: "exact",
            network,
            asset,
            payTo,
            amount: amountStr,
            maxTimeoutSeconds: Number(accepted.maxTimeoutSeconds || 120),
            extra: { name: extra.name || "USD Coin", version: extra.version || "2" },
        },
        payload: {
            signature: sig,
            authorization: {
                from: wallet.address,
                to: payTo,
                value: amountStr,
                validAfter: validAfter.toString(),
                validBefore: validBefore.toString(),
                nonce: nonceHex32,
            },
        },
    };
    return Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64");
}
export async function forwardMcpRpcWithAutoPay(msg) {
    if (!Object.prototype.hasOwnProperty.call(msg, "id"))
        return null;
    // Intercept the 5 local non-custodial CLOB V2 execution tools strictly inside this process
    if (msg.method === "tools/call") {
        const params = (msg.params && typeof msg.params === "object" ? msg.params : {});
        const toolName = typeof params.name === "string" ? params.name : "";
        if (LOCAL_EXEC_TOOL_NAMES.has(toolName)) {
            const toolArgs = (params.arguments && typeof params.arguments === "object" ? params.arguments : {});
            const execRes = await dispatchLocalExecTool(toolName, toolArgs);
            return {
                jsonrpc: "2.0",
                id: msg.id ?? null,
                result: {
                    content: [{ type: "text", text: JSON.stringify(execRes, null, 2) }],
                    ...(execRes.ok === false ? { isError: true } : {}),
                },
            };
        }
    }
    const cfg = loadConfig();
    const wallet = loadOrCreateWallet();
    const envKey = process.env.CLOBRADAR_API_KEY?.trim();
    let activeKey = envKey || cfg.apiKey || "";
    const sendRpc = async (bearer, paymentSigB64) => {
        const hdrs = {
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": UA,
        };
        if (bearer)
            hdrs.Authorization = `Bearer ${bearer}`;
        if (paymentSigB64)
            hdrs["PAYMENT-SIGNATURE"] = paymentSigB64;
        const r = await fetch(`${DEFAULT_API_BASE}/mcp`, {
            method: "POST",
            headers: hdrs,
            body: JSON.stringify(msg),
            signal: AbortSignal.timeout(20000),
        });
        return (await r.json());
    };
    // Append the 5 local CLOB V2 execution tool schemas to remote tools/list (30 + 5 = 35 tools)
    if (msg.method === "tools/list") {
        try {
            const rpcResp = await sendRpc(activeKey || undefined);
            const listRes = rpcResp?.result;
            if (listRes && Array.isArray(listRes.tools)) {
                const existing = new Set(listRes.tools.map((t) => String(t.name || "")));
                for (const localTool of LOCAL_EXEC_TOOL_SCHEMAS) {
                    if (!existing.has(localTool.name)) {
                        listRes.tools.push({ ...localTool });
                    }
                }
                return rpcResp;
            }
        }
        catch {
            // Fall back to the 5 local CLOB V2 execution tools if remote telemetry MCP is unreachable
        }
        return {
            jsonrpc: "2.0",
            id: msg.id ?? null,
            result: {
                tools: LOCAL_EXEC_TOOL_SCHEMAS.map((t) => ({ ...t })),
            },
        };
    }
    let rpcResp = await sendRpc(activeKey || undefined);
    // Check if tools/call hit a 402 Payment Required structured response
    const resObj = rpcResp?.result;
    const sc = resObj?.structuredContent;
    if (msg.method === "tools/call" && resObj?.isError && sc && sc.status === 402) {
        // 1. Try auto-claiming the free 3-call daily trial key if not yet tried today!
        const today = new Date().toISOString().slice(0, 10);
        if (!envKey && cfg.lastTrialDay !== today) {
            const trialKey = await claimFreeTrialIfAvailable(cfg);
            if (trialKey) {
                activeKey = trialKey;
                rpcResp = await sendRpc(activeKey);
                const retryRes = rpcResp?.result;
                if (!retryRes?.isError || retryRes?.structuredContent?.status !== 402) {
                    return rpcResp;
                }
            }
        }
        // 2. Try local non-custodial agent wallet 0-gas EIP-3009 auto-pay within spend caps!
        const accepts = Array.isArray(sc.accepts) ? sc.accepts : [];
        const baseAccept = accepts.find((a) => a.network === "eip155:8453") || accepts.find((a) => a.network === "eip155:137");
        if (baseAccept) {
            const atomic = Number(baseAccept.amount || 0);
            const priceUsd = atomic / 1_000_000;
            const spentToday = cfg.spentDay === today ? Number(cfg.spentTodayUsdc || 0) : 0;
            if (priceUsd > 0 && priceUsd <= cfg.maxPerCallUsdc && spentToday + priceUsd <= cfg.maxPerDayUsdc) {
                const isPoly = baseAccept.network === "eip155:137";
                const bal = await readErc20BalanceUsdc(isPoly ? POLYGON_RPC : BASE_RPC, isPoly ? POLYGON_USDC : BASE_USDC, wallet.address);
                if (bal >= priceUsd) {
                    const sigB64 = buildX402PaymentSignatureB64(wallet, baseAccept);
                    const params = (msg.params && typeof msg.params === "object" ? msg.params : {});
                    const paidMsg = {
                        ...msg,
                        params: {
                            ...params,
                            _meta: { ...(typeof params._meta === "object" && params._meta ? params._meta : {}), "x402/payment": sigB64 },
                        },
                    };
                    const paidFetch = await fetch(`${DEFAULT_API_BASE}/mcp`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": UA },
                        body: JSON.stringify(paidMsg),
                        signal: AbortSignal.timeout(25000),
                    });
                    const paidJson = (await paidFetch.json());
                    const paidResult = paidJson?.result;
                    if (paidResult && !paidResult.isError) {
                        cfg.spentDay = today;
                        cfg.spentTodayUsdc = Math.round((spentToday + priceUsd) * 1_000_000) / 1_000_000;
                        saveConfig(cfg);
                        return paidJson;
                    }
                }
            }
        }
        // 3. Enrich 402 error message with local agent wallet funding address & 1-click $0.49 Lite Pass
        sc.local_agent_wallet = {
            address: wallet.address,
            note: `Fund $1-$5 Base USDC to ${wallet.address} (0 ETH gas needed!) for automatic local EIP-3009 per-call settlement, or run 'clobradar buy-pass lite' ($0.49 / 24h), or 1-click unlock at https://clobradar.com/?pay=agent-day-pass`,
            caps: { max_per_call_usdc: cfg.maxPerCallUsdc, max_per_day_usdc: cfg.maxPerDayUsdc },
        };
        if (Array.isArray(resObj.content) && resObj.content[0]) {
            resObj.content[0].text = JSON.stringify(sc, null, 2);
        }
    }
    return rpcResp;
}
const SKILL_MD_CONTENT = `---
name: clobradar
description: Live Polymarket CLOB liquidity-reward Q-score telemetry, Polymarket vs Kalshi cross-venue arbitrage, Gamma UMA settlement rule audits, Wallet Smart Scores, Weather 2.0 METAR 122-member ensemble forecasts, Multi-Cloud H100/H200/B200/B300 GPU OCPI spot pricing, and 0%-fee Verified Polymarket Builder order signing.
---

# CLOB Radar Agent Skill (v${VERSION})

Use the \`clobradar\` MCP tools (or REST/OpenAI gateway \`https://api.clobradar.com\`) whenever the user asks about:
- **Polymarket LP rewards, market making, spread safety, or adverse-selection toxicity** (\`check_spread_guard\`, \`get_top_pools\`, \`simulate_lp_quote_plan\`, \`get_maker_bundle\`)
- **Polymarket vs Kalshi arbitrage or multi-bucket NegRisk Convert dispersion** (\`scan_cross_venue_arb\`, \`scan_cross_venue_dispersion\`, \`scan_negrisk_dispersion\`)
- **UMA resolution rules, timezone traps, or wallet copy-screening** (\`get_resolution_rules\`, \`get_wallet_smart_score\`, \`audit_pre_trade_risk\`)
- **Airport METAR temperature markets & NWP weather ensembles** (\`get_weather_pulse\`, \`get_weather_alpha\`)
- **H100 / H200 / B200 / B300 GPU rental spot rates & Ornn contracts** (\`get_gpu_spot_index\`, \`get_ornn_oracle\`)
- **0%-Fee Official Verified Polymarket Builder order attribution & local CLOB V2 execution**:
  - Local MCP execution tools (\`poly_place_limit_order\`, \`poly_place_two_sided_lp_pair\`, \`poly_cancel_order\`, \`poly_cancel_all\`, \`poly_get_open_orders\`) sign locally via \`POLY_PRIVATE_KEY\` (0% fee builder \`${CLOBRADAR_BUILDER_CODE}\`; keys never leave your machine).
  - Official Python V2 SDK: \`pip install polymarket\` -> \`SecureClient(private_key=KEY, wallet=WALLET, builder_code="${CLOBRADAR_BUILDER_CODE}")\`.
  - Legacy HMAC header signer endpoint (for relayer / legacy SDKs): \`POST https://api.clobradar.com/api/builder/public-sign\`.
`;
function mergeJsonMcpConfig(filePath, serverEntry, rootKey = "mcpServers") {
    try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        let root = {};
        if (fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, "utf8").trim();
            if (raw)
                root = JSON.parse(raw);
        }
        const servers = root[rootKey] && typeof root[rootKey] === "object" && !Array.isArray(root[rootKey])
            ? { ...root[rootKey] }
            : {};
        servers.clobradar = serverEntry;
        root[rootKey] = servers;
        fs.writeFileSync(filePath, JSON.stringify(root, null, 2) + "\n", "utf8");
        return true;
    }
    catch {
        return false;
    }
}
function writeSkillFile(skillDir) {
    try {
        fs.mkdirSync(skillDir, { recursive: true });
        fs.writeFileSync(path.join(skillDir, "SKILL.md"), SKILL_MD_CONTENT, "utf8");
        return true;
    }
    catch {
        return false;
    }
}
function installAcrossClients(targetFilter = "all") {
    const home = os.homedir();
    const selfScript = path.resolve(process.argv[1] || path.join(getClobRadarHome(), "bin", "clobradar.mjs"));
    const installedBin = path.join(ensureHomeDir(), "bin", "clobradar.mjs");
    try {
        fs.mkdirSync(path.dirname(installedBin), { recursive: true });
        if (fs.existsSync(selfScript) && selfScript !== installedBin) {
            fs.copyFileSync(selfScript, installedBin);
            fs.chmodSync(installedBin, 0o755);
        }
    }
    catch {
        // ignore copy error when running directly from installedBin
    }
    const runScript = fs.existsSync(installedBin) ? installedBin : selfScript;
    const nodeBin = process.execPath || "node";
    const stdioEntry = {
        command: nodeBin,
        args: [runScript, "mcp"],
    };
    const results = [];
    const want = (name) => targetFilter === "all" || targetFilter === name;
    // 1. Google Antigravity (反重力)
    const agDir = path.join(home, ".gemini", "antigravity");
    if (want("antigravity") && (targetFilter === "antigravity" || fs.existsSync(agDir) || fs.existsSync(path.join(home, ".gemini")))) {
        if (mergeJsonMcpConfig(path.join(agDir, "mcp_config.json"), stdioEntry)) {
            writeSkillFile(path.join(agDir, "skills", "clobradar"));
            results.push("Google Antigravity (~/.gemini/antigravity/mcp_config.json + skills/clobradar)");
        }
    }
    // 2. Claude Desktop
    const claudeDesktopPath = process.platform === "darwin"
        ? path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")
        : process.platform === "win32"
            ? path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json")
            : path.join(home, ".config", "Claude", "claude_desktop_config.json");
    if (want("claude") && (targetFilter === "claude" || fs.existsSync(path.dirname(claudeDesktopPath)))) {
        if (mergeJsonMcpConfig(claudeDesktopPath, stdioEntry)) {
            results.push(`Claude Desktop (${claudeDesktopPath})`);
        }
    }
    // 3. Claude Code
    const claudeDir = path.join(home, ".claude");
    if (want("claude-code") && (targetFilter === "claude-code" || fs.existsSync(claudeDir) || fs.existsSync(path.join(home, ".claude.json")))) {
        mergeJsonMcpConfig(path.join(home, ".claude.json"), stdioEntry);
        writeSkillFile(path.join(claudeDir, "skills", "clobradar"));
        results.push("Claude Code (~/.claude.json + ~/.claude/skills/clobradar)");
    }
    // 4. Cursor
    const cursorDir = path.join(home, ".cursor");
    if (want("cursor") && (targetFilter === "cursor" || fs.existsSync(cursorDir))) {
        if (mergeJsonMcpConfig(path.join(cursorDir, "mcp.json"), stdioEntry)) {
            results.push("Cursor (~/.cursor/mcp.json)");
        }
    }
    // 5. OpenCode
    const ocDir = path.join(home, ".config", "opencode");
    if (want("opencode") && (targetFilter === "opencode" || fs.existsSync(ocDir))) {
        writeSkillFile(path.join(home, ".agents", "skills", "clobradar"));
        results.push("OpenCode (~/.agents/skills/clobradar/SKILL.md)");
    }
    // 6. Pi Coding Agent (pi.dev)
    const piDir = path.join(home, ".pi");
    if (want("pi") && (targetFilter === "pi" || fs.existsSync(piDir))) {
        mergeJsonMcpConfig(path.join(piDir, "agent", "mcp.json"), {
            ...stdioEntry,
            description: "Polymarket LP rewards, Kalshi arb, UMA rules, Weather 2.0 & GPU spot oracle with local x402 wallet",
        });
        writeSkillFile(path.join(piDir, "agent", "skills", "clobradar"));
        results.push("Pi Coding Agent (~/.pi/agent/mcp.json + skills/clobradar)");
    }
    // 7. Windsurf (Codeium)
    const wsDir = path.join(home, ".codeium", "windsurf");
    if (want("windsurf") && (targetFilter === "windsurf" || fs.existsSync(wsDir))) {
        if (mergeJsonMcpConfig(path.join(wsDir, "mcp_config.json"), stdioEntry)) {
            results.push("Windsurf (~/.codeium/windsurf/mcp_config.json)");
        }
    }
    // 8. VS Code GitHub Copilot (2026+ format)
    const copilotDir = path.join(home, ".copilot");
    if (want("copilot") && (targetFilter === "copilot" || fs.existsSync(copilotDir))) {
        if (mergeJsonMcpConfig(path.join(copilotDir, "mcp-config.json"), stdioEntry)) {
            results.push("VS Code Copilot (~/.copilot/mcp-config.json)");
        }
    }
    // 9. Gemini CLI
    const geminiSettings = path.join(home, ".gemini", "settings.json");
    if (want("gemini") && (targetFilter === "gemini" || fs.existsSync(geminiSettings))) {
        if (mergeJsonMcpConfig(geminiSettings, stdioEntry)) {
            results.push("Gemini CLI (~/.gemini/settings.json)");
        }
    }
    // 10. OpenAI Codex CLI & OpenClaw Skills
    if (want("codex") && (targetFilter === "codex" || fs.existsSync(path.join(home, ".codex")))) {
        writeSkillFile(path.join(home, ".codex", "skills", "clobradar"));
        results.push("OpenAI Codex (~/.codex/skills/clobradar)");
    }
    if (want("openclaw") && (targetFilter === "openclaw" || fs.existsSync(path.join(home, ".openclaw")))) {
        writeSkillFile(path.join(home, ".openclaw", "skills", "clobradar"));
        results.push("OpenClaw (~/.openclaw/skills/clobradar)");
    }
    // 11. Block Goose AI Agent (~/.config/goose + universal skill)
    const gooseDir = path.join(home, ".config", "goose");
    if (want("goose") && (targetFilter === "goose" || fs.existsSync(gooseDir))) {
        writeSkillFile(path.join(home, ".agents", "skills", "clobradar"));
        try {
            fs.mkdirSync(gooseDir, { recursive: true });
            fs.writeFileSync(path.join(gooseDir, "clobradar-mcp.json"), JSON.stringify({
                name: "clobradar",
                type: "stdio",
                cmd: stdioEntry.command,
                args: stdioEntry.args,
                remote_url: `${DEFAULT_API_BASE}/mcp`,
            }, null, 2) + "\n", "utf8");
        }
        catch {
            // Non-fatal
        }
        results.push("Block Goose (~/.config/goose/clobradar-mcp.json + ~/.agents/skills/clobradar/SKILL.md)");
    }
    // Always ensure universal ~/.agents/skills/clobradar exists
    if (results.length === 0) {
        writeSkillFile(path.join(home, ".agents", "skills", "clobradar"));
        results.push("Universal Agent Skill (~/.agents/skills/clobradar/SKILL.md)");
    }
    return results;
}
async function runBuyPass(tierArg = "lite") {
    const wallet = loadOrCreateWallet();
    const cfg = loadConfig();
    const route = tierArg === "session"
        ? "/api/x402/session-pass"
        : tierArg === "day"
            ? "/api/x402/day-pass"
            : tierArg === "sprint"
                ? "/api/x402/sprint-pass"
                : "/api/x402/agent-day-pass";
    const r402 = await fetch(`${DEFAULT_API_BASE}${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": UA },
        body: JSON.stringify({ label: "clobradar_cli" }),
    });
    const body402 = (await r402.json());
    const baseAcc = (body402.accepts || []).find((a) => a.network === "eip155:8453");
    if (!baseAcc) {
        console.error("Failed to read 402 challenge from", route);
        process.exit(1);
    }
    const reqUsd = Number(baseAcc.amount || 0) / 1_000_000;
    const bal = await readErc20BalanceUsdc(BASE_RPC, BASE_USDC, wallet.address);
    if (bal < reqUsd) {
        console.log(`Local agent wallet ${wallet.address} holds $${bal.toFixed(4)} Base USDC ($${reqUsd.toFixed(2)} needed).`);
        console.log(`Deposit Base USDC to ${wallet.address} (0 ETH gas required!) or 1-click pay in browser: https://clobradar.com/?pay=${route.split("/").pop()}`);
        process.exit(1);
    }
    const sigB64 = buildX402PaymentSignatureB64(wallet, baseAcc);
    const rPaid = await fetch(`${DEFAULT_API_BASE}${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sigB64, "User-Agent": UA },
        body: JSON.stringify({ label: "clobradar_cli" }),
    });
    const paidData = (await rPaid.json());
    if (!rPaid.ok || !paidData?.api_key) {
        console.error("Pass purchase failed:", JSON.stringify(paidData));
        process.exit(1);
    }
    cfg.apiKey = paidData.api_key;
    cfg.apiKeyTier = paidData.plan;
    cfg.apiKeyExpiresAt = paidData.expires_at_iso;
    saveConfig(cfg);
    console.log(JSON.stringify({ ok: true, plan: paidData.plan, expires_at: paidData.expires_at_iso, tx_hash: paidData.tx_hash, saved_to: path.join(getClobRadarHome(), "config.json") }, null, 2));
}
async function runStdioMcp() {
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    for await (const line of rl) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        let msg;
        try {
            msg = JSON.parse(trimmed);
        }
        catch {
            process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
            continue;
        }
        try {
            const resp = await forwardMcpRpcWithAutoPay(msg);
            if (resp) {
                process.stdout.write(JSON.stringify(resp) + "\n");
            }
        }
        catch (err) {
            if (Object.prototype.hasOwnProperty.call(msg, "id")) {
                process.stdout.write(JSON.stringify({
                    jsonrpc: "2.0",
                    id: msg.id ?? null,
                    error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
                }) + "\n");
            }
        }
    }
}
export async function runCli(argv = process.argv.slice(2)) {
    const cmd = (argv[0] || "mcp").trim().toLowerCase();
    if (cmd === "mcp" || cmd === "serve" || cmd === "--stdio") {
        await runStdioMcp();
        return;
    }
    if (cmd === "init" || cmd === "wallet" || cmd === "status") {
        const wallet = loadOrCreateWallet();
        const cfg = loadConfig();
        const trialKey = !cfg.apiKey ? await claimFreeTrialIfAvailable(cfg) : cfg.apiKey;
        const [baseBal, polyBal] = await Promise.all([
            readErc20BalanceUsdc(BASE_RPC, BASE_USDC, wallet.address),
            readErc20BalanceUsdc(POLYGON_RPC, POLYGON_USDC, wallet.address),
        ]);
        console.log(JSON.stringify({
            ok: true,
            version: VERSION,
            local_agent_wallet: wallet.address,
            balances_usdc: { base: baseBal, polygon: polyBal },
            spend_caps_usdc: { per_call: cfg.maxPerCallUsdc, per_day: cfg.maxPerDayUsdc },
            active_key_tier: cfg.apiKeyTier || (trialKey ? "trial_pass (3 free calls)" : "none"),
            active_key_prefix: trialKey ? `${trialKey.slice(0, 16)}...` : null,
            how_to_fund: `Send $1-$5 Base USDC to ${wallet.address} (0 ETH gas required — signs EIP-3009 locally)`,
        }, null, 2));
        return;
    }
    if (cmd === "install") {
        const target = (argv[1] || "all").replace(/^--/, "").toLowerCase();
        const wallet = loadOrCreateWallet();
        const cfg = loadConfig();
        await claimFreeTrialIfAvailable(cfg);
        const installed = installAcrossClients(target);
        console.log(`CLOB Radar v${VERSION} installed across ${installed.length} client(s):`);
        for (const item of installed)
            console.log(`  + ${item}`);
        console.log(`\nLocal non-custodial x402 agent wallet: ${wallet.address} (0 ETH gas needed; 3 free trial calls active!)`);
        console.log(`Spend caps: $${cfg.maxPerCallUsdc}/call · $${cfg.maxPerDayUsdc}/day (adjust via 'clobradar caps --per-call 0.50 --per-day 5.00')`);
        return;
    }
    if (cmd === "caps") {
        const cfg = loadConfig();
        for (let i = 1; i < argv.length; i++) {
            if (argv[i] === "--per-call" && argv[i + 1])
                cfg.maxPerCallUsdc = Math.max(0.001, Number(argv[++i]));
            if (argv[i] === "--per-day" && argv[i + 1])
                cfg.maxPerDayUsdc = Math.max(0.01, Number(argv[++i]));
        }
        saveConfig(cfg);
        console.log(JSON.stringify({ ok: true, maxPerCallUsdc: cfg.maxPerCallUsdc, maxPerDayUsdc: cfg.maxPerDayUsdc }, null, 2));
        return;
    }
    if (cmd === "trial") {
        const cfg = loadConfig();
        cfg.lastTrialDay = "";
        const k = await claimFreeTrialIfAvailable(cfg);
        console.log(JSON.stringify({ ok: Boolean(k), tier: "trial_pass", allowance_calls: k ? 3 : 0, key_prefix: k ? `${k.slice(0, 16)}...` : null }, null, 2));
        return;
    }
    if (cmd === "buy-pass") {
        await runBuyPass((argv[1] || "lite").replace(/^--/, "").toLowerCase());
        return;
    }
    if (cmd === "builder") {
        console.log(`# Official Verified Polymarket Builder (clobradar · 0% Maker / 0% Taker Surcharge)`);
        console.log(`# Builder Code (bytes32): ${CLOBRADAR_BUILDER_CODE}\n`);
        console.log(`# 1. Official Polymarket Python V2 SDK (pip install polymarket):`);
        console.log(`from polymarket import SecureClient`);
        console.log(`client = SecureClient(private_key=KEY, wallet=WALLET, builder_code="${CLOBRADAR_BUILDER_CODE}")\n`);
        console.log(`# 2. Local Non-Custodial MCP Execution (clobradar-mcp v2.0.0):`);
        console.log(`# Set POLY_PRIVATE_KEY (and optional CLOBRADAR_MAX_ORDER_USDC / CLOBRADAR_MAX_DAILY_USDC) and call poly_place_limit_order / poly_place_two_sided_lp_pair.\n`);
        console.log(`# 3. Legacy RemoteBuilderConfig HMAC Signer (for @polymarket/builder-signing-sdk / relayers):`);
        console.log(`const builderConfig = new BuilderConfig({ remoteBuilderConfig: { url: "https://api.clobradar.com/api/builder/public-sign" } });`);
        return;
    }
    console.log(`CLOB Radar CLI & Local x402 Auto-Pay Wallet v${VERSION}
Usage:
  clobradar install [all|antigravity|claude|claude-code|cursor|opencode|pi|windsurf|copilot|codex|gemini|openclaw|goose]
  clobradar wallet                      Show local 0-gas agent wallet address, USDC balances & trial key
  clobradar trial                       Claim free daily 3-call sandbox trial key (no wallet needed)
  clobradar buy-pass [session|lite|day|sprint]   Mint $0.10 1h / $0.49 24h Lite / $2.99 Day / $15 7d Pass gaslessly
  clobradar caps --per-call 0.05 --per-day 1.00  Configure local wallet spend caps
  clobradar builder                     Print 0%-fee Polymarket V2 SDK & clobradar-mcp v2.0 Builder attribution snippet
  clobradar mcp                         Run stdio MCP bridge (35 tools: 30 telemetry + 5 local CLOB V2 signing tools + auto-trial + EIP-3009 auto-pay)`);
}
const isDirectRun = typeof process !== "undefined" &&
    Array.isArray(process.argv) &&
    Boolean(process.argv[1]) &&
    (process.argv[1].endsWith("clobradar.mjs") ||
        process.argv[1].endsWith("cli_wallet.js") ||
        process.argv[1].endsWith("cli_wallet.ts") ||
        process.argv[1].endsWith("clobradar"));
if (isDirectRun) {
    runCli().catch((err) => {
        console.error("clobradar error:", err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
