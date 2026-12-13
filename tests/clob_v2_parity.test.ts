import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forwardMcpRpcWithAutoPay } from "../src/cli_wallet.js";
import {
  CLOBRADAR_BUILDER_CODE,
  EXCHANGE_V3,
  NEG_RISK_EXCHANGE_V2,
  ROUNDING_CONFIG,
  STANDARD_EXCHANGE_V2,
  SignatureType,
  ZERO_BYTES32,
  buildL2HmacSignature,
  computeAppDomainSeparator,
  computeOrderAmountsMicro,
  computeOrderStructHash,
  deriveEoaAddress,
  deriveWalletCandidates,
  execCancelAll,
  execCancelOrder,
  execGetOpenOrders,
  execPlaceLimitOrder,
  execPlaceTwoSidedLpPair,
  isV2PositionId,
  resetLocalExecCachesForTest,
  resolveExchangeAndVersion,
  resolveWalletContext,
  signOrderV2,
} from "../src/poly_clob_exec.js";
import { createClobRadarMcpServer } from "../src/server.js";

const HARDHAT_0_PRIV =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const HARDHAT_0_EOA = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const V1_TOKEN_ID =
  "21742633143463906290569050155826241533067272736897614950488156847949938836455";

const VEC_SIGTYPE0_EOA =
  "0x8f63d381a9546781ba0b419d9e083aea77ae1a979435087075362f38fe289a052d230249db08df8664f12b30373b4e5df197544ab2655d34ce3daa88fe1320501b";
const VEC_APP_DOMAIN_SEP =
  "0x3264e159346253e26a64e00b69032db0e7d32f94628de3e6eecb50304d7af3d2";
const VEC_CONTENTS_HASH =
  "0x9ab15dc1a04a35d09ef0cba15d037e8116ad4548858294dbc52f8538bbf2f6f8";
const VEC_SIGTYPE3_317B =
  "0x34c556f9e91af9a1981d22880037844c1f8ff15f459dce12d7c1a5b16fb9fcfc28d6c2fa48d34fbae0ce860befee1de1e99f37a87147641c2bb5e6066c2576411b3264e159346253e26a64e00b69032db0e7d32f94628de3e6eecb50304d7af3d29ab15dc1a04a35d09ef0cba15d037e8116ad4548858294dbc52f8538bbf2f6f84f726465722875696e743235362073616c742c61646472657373206d616b65722c61646472657373207369676e65722c75696e7432353620746f6b656e49642c75696e74323536206d616b6572416d6f756e742c75696e743235362074616b6572416d6f756e742c75696e743820736964652c75696e7438207369676e6174757265547970652c75696e743235362074696d657374616d702c62797465733332206d657461646174612c62797465733332206275696c6465722900ba";

describe("CLOB V2 cryptographic parity & execution guardrails", () => {
  beforeEach(() => {
    resetLocalExecCachesForTest();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.POLY_PRIVATE_KEY;
    delete process.env.POLY_SIG_TYPE;
    delete process.env.POLY_FUNDER_ADDRESS;
    delete process.env.CLOBRADAR_MAX_ORDER_USDC;
    delete process.env.CLOBRADAR_MAX_DAILY_USDC;
  });

  it("matches all 4 CREATE2 wallet derivation vectors for Hardhat #0 (§1C)", () => {
    expect(deriveEoaAddress(HARDHAT_0_PRIV)).toBe(HARDHAT_0_EOA);
    const c = deriveWalletCandidates(HARDHAT_0_EOA);
    expect(c.eoa).toBe(HARDHAT_0_EOA);
    expect(c.proxy).toBe("0x365f0CA36Ae1f641E02fE3B7743673da42A13A70");
    expect(c.safe).toBe("0xd93B25cb943D14d0d34FBaF01Fc93a0f8b5F6E47");
    expect(c.depositBeacon).toBe("0xBc0fF067b7740Eff76C1ca93c875Ba6B890d6B50");
    expect(c.depositUups).toBe("0xdf8b9E8f9AB23f261F6e1B171B7454ae6E46Ba76");
  });

  it("matches sigType=0 EOA 65-byte signature vector verbatim (§1C)", () => {
    const sig = signOrderV2({
      privateKeyHex: HARDHAT_0_PRIV,
      verifyingContract: STANDARD_EXCHANGE_V2,
      version: "2",
      chainId: 137,
      orderMessage: {
        salt: 123456789012345,
        maker: HARDHAT_0_EOA,
        signer: HARDHAT_0_EOA,
        tokenId: V1_TOKEN_ID,
        makerAmount: "5000000",
        takerAmount: "10000000",
        side: 0,
        signatureType: SignatureType.EOA,
        timestamp: "1797072000000",
        metadata: ZERO_BYTES32,
        builder: CLOBRADAR_BUILDER_CODE,
      },
    });
    expect(sig).toBe(VEC_SIGTYPE0_EOA);
    expect(sig.length).toBe(132); // 0x + 65 bytes
  });

  it("matches sigType=3 DepositWallet ERC-7739 317-byte signature vector verbatim (§1C)", () => {
    const depositWallet = "0xBc0fF067b7740Eff76C1ca93c875Ba6B890d6B50";
    const orderMessage = {
      salt: 123456789012345,
      maker: depositWallet,
      signer: depositWallet,
      tokenId: V1_TOKEN_ID,
      makerAmount: "5000000",
      takerAmount: "10000000",
      side: 0 as const,
      signatureType: SignatureType.DEPOSIT_WALLET,
      timestamp: "1797072000000",
      metadata: ZERO_BYTES32,
      builder: CLOBRADAR_BUILDER_CODE,
    };

    const appDomainSep = `0x${Buffer.from(
      computeAppDomainSeparator(STANDARD_EXCHANGE_V2, "2", 137),
    ).toString("hex")}`;
    const contentsHash = `0x${Buffer.from(computeOrderStructHash(orderMessage)).toString("hex")}`;
    expect(appDomainSep).toBe(VEC_APP_DOMAIN_SEP);
    expect(contentsHash).toBe(VEC_CONTENTS_HASH);

    const finalSig = signOrderV2({
      privateKeyHex: HARDHAT_0_PRIV,
      verifyingContract: STANDARD_EXCHANGE_V2,
      version: "2",
      chainId: 137,
      orderMessage,
    });
    expect(finalSig).toBe(VEC_SIGTYPE3_317B);
    expect(finalSig.length).toBe(2 + 317 * 2); // 636 hex chars = 317 bytes exact
  });

  it("switches verifyingContract to EXCHANGE_V3 and version '3' for V2 position IDs (§1A/§1C)", () => {
    expect(isV2PositionId(V1_TOKEN_ID)).toBe(false);
    expect(resolveExchangeAndVersion(V1_TOKEN_ID, false)).toEqual({
      verifyingContract: STANDARD_EXCHANGE_V2,
      version: "2",
    });
    expect(resolveExchangeAndVersion(V1_TOKEN_ID, true)).toEqual({
      verifyingContract: NEG_RISK_EXCHANGE_V2,
      version: "2",
    });

    const v2TokenId = (1n << 200n).toString();
    expect(isV2PositionId(v2TokenId)).toBe(true);
    expect(resolveExchangeAndVersion(v2TokenId, false)).toEqual({
      verifyingContract: EXCHANGE_V3,
      version: "3",
    });
    expect(resolveExchangeAndVersion(v2TokenId, true)).toEqual({
      verifyingContract: EXCHANGE_V3,
      version: "3",
    });
  });

  it("enforces exact integer micro-unit tick-grid rounding without floating-point drift", () => {
    expect(ROUNDING_CONFIG["0.1"]).toMatchObject({ amountDecimals: 3, priceDecimals: 1, sizeDecimals: 2 });
    expect(ROUNDING_CONFIG["0.01"]).toMatchObject({ amountDecimals: 4, priceDecimals: 2, sizeDecimals: 2 });
    expect(ROUNDING_CONFIG["0.005"]).toMatchObject({ amountDecimals: 5, priceDecimals: 3, sizeDecimals: 2 });
    expect(ROUNDING_CONFIG["0.0025"]).toMatchObject({ amountDecimals: 6, priceDecimals: 4, sizeDecimals: 2 });
    expect(ROUNDING_CONFIG["0.001"]).toMatchObject({ amountDecimals: 5, priceDecimals: 3, sizeDecimals: 2 });
    expect(ROUNDING_CONFIG["0.0001"]).toMatchObject({ amountDecimals: 6, priceDecimals: 4, sizeDecimals: 2 });

    // Classic float drift case: 0.29 * 100 in IEEE-754 is 28.999999999999996
    const a = computeOrderAmountsMicro("BUY", 100, 0.29, "0.01");
    expect(a.cleanPrice).toBe(0.29);
    expect(a.makerAmount).toBe("29000000");
    expect(a.takerAmount).toBe("100000000");
    expect(a.notionalUsdc).toBe(29);

    // 0.0025 tick snap
    const b = computeOrderAmountsMicro("SELL", 12.349, 0.5012, "0.0025");
    expect(b.cleanPrice).toBe(0.5);
    expect(b.sizeSharesClean).toBe(12.34);
    expect(b.makerAmount).toBe("12340000");
    expect(b.takerAmount).toBe("6170000");
  });

  it("preserves '=' padding in base64url L2 HMAC signatures", () => {
    const secret = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
    const sig = buildL2HmacSignature(secret, "1700000000", "GET", "/data/orders", "");
    expect(sig.endsWith("=")).toBe(true);
    expect(sig).not.toMatch(/[+/]/);
  });

  it("rejects crossed LP books (yes_price + no_price >= 0.99) and emits c_3_0_warning when min < 0.33", async () => {
    const crossed = await execPlaceTwoSidedLpPair(
      {
        yes_token_id: V1_TOKEN_ID,
        no_token_id: "12345",
        yes_price: 0.5,
        no_price: 0.49,
        shares_per_side: 10,
        dry_run: true,
      },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" } },
    );
    expect(crossed.ok).toBe(false);
    expect(crossed.code).toBe("CROSSED_BOOK");

    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    const asymmetric = await execPlaceTwoSidedLpPair(
      {
        yes_token_id: V1_TOKEN_ID,
        no_token_id: "12345",
        yes_price: 0.25,
        no_price: 0.72,
        shares_per_side: 10,
        dry_run: true,
        tick_size: "0.01",
        neg_risk: false,
      },
      {
        env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" },
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );
    expect(asymmetric.ok).toBe(true);
    expect(asymmetric.submitted).toBe(false);
    expect(asymmetric.collateral_usdc).toBe(9.7);
    expect(String(asymmetric.c_3_0_warning)).toContain("0.33");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("enforces maxOrderUsdc and maxDailyUsdc spend caps before any submission call", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/auth/derive-api-key")) {
        return new Response(
          JSON.stringify({
            apiKey: "k",
            secret: Buffer.from("secret_32_bytes_secret_32_bytes!").toString("base64"),
            passphrase: "p",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/builder/public-sign")) {
        return new Response("{}", { status: 500 });
      }
      if (url.includes("/order")) {
        return new Response(JSON.stringify({ success: true, orderID: "0xord1" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const overPerOrder = await execPlaceLimitOrder(
      {
        token_id: V1_TOKEN_ID,
        side: "BUY",
        price: 0.5,
        size_shares: 30, // $15 > $10 cap
        dry_run: true,
        tick_size: "0.01",
        neg_risk: false,
      },
      {
        env: {
          POLY_PRIVATE_KEY: HARDHAT_0_PRIV,
          POLY_SIG_TYPE: "0",
          CLOBRADAR_MAX_ORDER_USDC: "10",
          CLOBRADAR_MAX_DAILY_USDC: "250",
        },
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );
    expect(overPerOrder.ok).toBe(false);
    expect(overPerOrder.code).toBe("SPEND_LIMIT_EXCEEDED");
    expect(fetchMock).not.toHaveBeenCalled();

    // First real-mode mocked order ($10) succeeds within daily cap ($15)
    const firstOrder = await execPlaceLimitOrder(
      {
        token_id: V1_TOKEN_ID,
        side: "BUY",
        price: 0.5,
        size_shares: 20, // $10
        dry_run: false,
        tick_size: "0.01",
        neg_risk: false,
      },
      {
        env: {
          POLY_PRIVATE_KEY: HARDHAT_0_PRIV,
          POLY_SIG_TYPE: "0",
          CLOBRADAR_MAX_ORDER_USDC: "12",
          CLOBRADAR_MAX_DAILY_USDC: "15",
        },
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );
    expect(firstOrder.ok).toBe(true);
    expect(firstOrder.submitted).toBe(true);

    // Second order ($10) exceeds remaining daily cap ($15) before hitting /order
    const callsBefore = fetchMock.mock.calls.length;
    const secondOrder = await execPlaceLimitOrder(
      {
        token_id: V1_TOKEN_ID,
        side: "BUY",
        price: 0.5,
        size_shares: 20,
        dry_run: false,
        tick_size: "0.01",
        neg_risk: false,
      },
      {
        env: {
          POLY_PRIVATE_KEY: HARDHAT_0_PRIV,
          POLY_SIG_TYPE: "0",
          CLOBRADAR_MAX_ORDER_USDC: "12",
          CLOBRADAR_MAX_DAILY_USDC: "15",
        },
        fetchFn: fetchMock as unknown as typeof fetch,
      },
    );
    expect(secondOrder.ok).toBe(false);
    expect(secondOrder.code).toBe("DAILY_SPEND_LIMIT_EXCEEDED");
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("runs poly_place_limit_order dry_run: true via McpServer without touching CLOB", async () => {
    process.env.POLY_PRIVATE_KEY = HARDHAT_0_PRIV;
    process.env.POLY_SIG_TYPE = "0";

    const server = createClobRadarMcpServer({
      baseUrl: "https://api.clobradar.com",
      fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    const client = new Client({ name: "parity-test", version: "2.0.0" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const res = await client.callTool({
        name: "poly_place_limit_order",
        arguments: {
          token_id: V1_TOKEN_ID,
          side: "BUY",
          price: 0.5,
          size_shares: 10,
          order_type: "GTC",
          post_only: true,
          dry_run: true,
          tick_size: "0.01",
          neg_risk: false,
        },
      });
      expect(res.isError).not.toBe(true);
      const parsed = JSON.parse((res.content[0] as { text: string }).text);
      expect(parsed.ok).toBe(true);
      expect(parsed.dry_run).toBe(true);
      expect(parsed.submitted).toBe(false);
      expect(parsed.builder_code).toBe(CLOBRADAR_BUILDER_CODE);
      expect(parsed.order.builder).toBe(CLOBRADAR_BUILDER_CODE);
      expect(parsed.order.signature).toHaveLength(132);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("validates cancel_all confirm: true and cancel_order dry_run: true", async () => {
    const missingConfirm = await execCancelAll(
      { confirm: false as unknown as true },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" } },
    );
    expect(missingConfirm.ok).toBe(false);
    expect(missingConfirm.code).toBe("CONFIRMATION_REQUIRED");

    const cancelOne = await execCancelOrder(
      { order_id: "0xabc123", dry_run: true },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" } },
    );
    expect(cancelOne).toMatchObject({
      ok: true,
      dry_run: true,
      submitted: false,
      method: "DELETE",
      path: "/order",
      body: { orderID: "0xabc123" },
    });
  });

  it("cli_wallet forwardMcpRpcWithAutoPay appends 5 local tools (30 -> 35) and executes poly_* locally without remote forwarding", async () => {
    process.env.POLY_PRIVATE_KEY = HARDHAT_0_PRIV;
    process.env.POLY_SIG_TYPE = "0";

    const remoteTools = Array.from({ length: 30 }, (_, i) => ({
      name: `remote_tool_${i}`,
      description: "Remote telemetry tool",
      inputSchema: { type: "object", properties: {} },
    }));

    const seenRemoteCalls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        seenRemoteCalls.push(url);
        if (url.endsWith("/mcp")) {
          const body = JSON.parse(String(init?.body || "{}")) as { id: number; method: string };
          if (body.method === "tools/list") {
            return new Response(
              JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools: remoteTools } }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
        }
        return new Response(JSON.stringify({ ok: false }), { status: 500 });
      }),
    );

    const listResp = await forwardMcpRpcWithAutoPay({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const tools = (listResp?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools).toHaveLength(35);
    expect(tools.map((t) => t.name)).toContain("poly_place_limit_order");
    expect(tools.map((t) => t.name)).toContain("poly_get_open_orders");

    const callsBeforeLocal = seenRemoteCalls.length;
    const callResp = await forwardMcpRpcWithAutoPay({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "poly_place_limit_order",
        arguments: {
          token_id: V1_TOKEN_ID,
          side: "BUY",
          price: 0.5,
          size_shares: 10,
          dry_run: true,
          tick_size: "0.01",
          neg_risk: false,
        },
      },
    });
    // Must NEVER forward poly_* tool calls to api.clobradar.com/mcp
    expect(seenRemoteCalls.length).toBe(callsBeforeLocal);
    const contentText = ((callResp?.result as { content: Array<{ text: string }> }).content[0]!).text;
    const parsed = JSON.parse(contentText);
    expect(parsed.ok).toBe(true);
    expect(parsed.submitted).toBe(false);
    expect(parsed.order.builder).toBe(CLOBRADAR_BUILDER_CODE);
  });

  it("rejects out-of-tick prices, malformed POLY_FUNDER_ADDRESS, zero/invalid spend caps, and duplicate YES/NO token IDs", async () => {
    expect(() => computeOrderAmountsMicro("BUY", 10, 0.001, "0.1")).toThrow(/outside valid tick grid/i);

    await expect(
      resolveWalletContext(HARDHAT_0_PRIV, { env: { POLY_FUNDER_ADDRESS: "0xnot_an_address" } }),
    ).rejects.toThrow(/Invalid POLY_FUNDER_ADDRESS/);

    const zeroCap = await execPlaceLimitOrder(
      { token_id: V1_TOKEN_ID, side: "BUY", price: 0.5, size_shares: 10, dry_run: true, tick_size: "0.01", neg_risk: false },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0", CLOBRADAR_MAX_ORDER_USDC: "0" } },
    );
    expect(zeroCap.ok).toBe(false);
    expect(zeroCap.code).toBe("SPEND_LIMIT_EXCEEDED");

    const badCap = await execPlaceLimitOrder(
      { token_id: V1_TOKEN_ID, side: "BUY", price: 0.5, size_shares: 10, dry_run: true, tick_size: "0.01", neg_risk: false },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0", CLOBRADAR_MAX_ORDER_USDC: "abc" } },
    );
    expect(badCap.ok).toBe(false);
    expect(badCap.code).toBe("EXECUTION_ERROR");

    const dupPair = await execPlaceTwoSidedLpPair(
      { yes_token_id: V1_TOKEN_ID, no_token_id: V1_TOKEN_ID, yes_price: 0.4, no_price: 0.4, shares_per_side: 10, dry_run: true },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" } },
    );
    expect(dupPair.ok).toBe(false);
    expect(dupPair.code).toBe("INVALID_INPUT");
  });

  it("auto-detects sigType=3 DepositWallet via gamma-api and supports CLOBRADAR_USE_LOCAL_WALLET=1", async () => {
    const candidates = deriveWalletCandidates(HARDHAT_0_EOA);
    const gammaFetch = vi.fn(async () =>
      new Response(JSON.stringify({ proxyWallet: candidates.depositBeacon }), { status: 200 }),
    );
    const resolved = await resolveWalletContext(HARDHAT_0_PRIV, {
      env: {},
      fetchFn: gammaFetch as unknown as typeof fetch,
    });
    expect(resolved.sigType).toBe(SignatureType.DEPOSIT_WALLET);
    expect(resolved.maker).toBe(candidates.depositBeacon);
    expect(resolved.orderSigner).toBe(candidates.depositBeacon);

    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "clobradar-wallet-test-"));
    try {
      fs.writeFileSync(
        path.join(tmpHome, "wallet.json"),
        JSON.stringify({ version: 1, address: HARDHAT_0_EOA, signerHex: HARDHAT_0_PRIV }),
        "utf8",
      );
      const res = await execPlaceLimitOrder(
        { token_id: V1_TOKEN_ID, side: "BUY", price: 0.5, size_shares: 10, dry_run: true, tick_size: "0.01", neg_risk: false },
        { env: { CLOBRADAR_USE_LOCAL_WALLET: "1", CLOBRADAR_HOME: tmpHome, POLY_SIG_TYPE: "0" } },
      );
      expect(res.ok).toBe(true);
      expect((res.order as { signature: string }).signature).toHaveLength(132);
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it("handles CLOB batch rejection/partial failure, scoped cancel_all, and get_open_orders L2 HMAC", async () => {
    const requests: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
    let batchMode: "all_fail" | "partial" = "all_fail";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || "GET";
      const hdrs = Object.fromEntries(new Headers(init?.headers).entries());
      requests.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined, headers: hdrs });
      if (url.includes("/auth/derive-api-key")) {
        return new Response(
          JSON.stringify({
            apiKey: "k_test",
            secret: Buffer.from("secret_32_bytes_secret_32_bytes!").toString("base64"),
            passphrase: "p_test",
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/builder/public-sign")) {
        return new Response("{}", { status: 500 });
      }
      if (url.endsWith("/orders")) {
        if (batchMode === "all_fail") {
          return new Response(
            JSON.stringify([
              { success: false, errorMsg: "not enough balance" },
              { success: false, errorMsg: "not enough balance" },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify([
            { success: true, orderID: "0xyes1" },
            { success: false, errorMsg: "invalid tick" },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith("/cancel-market-orders")) {
        return new Response(JSON.stringify({ canceled: ["0x1"] }), { status: 200 });
      }
      if (url.includes("/data/orders")) {
        return new Response(JSON.stringify([{ id: "0xopen1", price: "0.45" }]), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const allRejected = await execPlaceTwoSidedLpPair(
      { yes_token_id: V1_TOKEN_ID, no_token_id: "12345", yes_price: 0.4, no_price: 0.5, shares_per_side: 10, dry_run: false, tick_size: "0.01", neg_risk: false },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0", CLOBRADAR_MAX_DAILY_USDC: "12" }, fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(allRejected.ok).toBe(false);
    expect(allRejected.code).toBe("CLOB_BATCH_REJECTED");

    // Daily spend was NOT incremented by rejected batch, so partial ($4 accepted, $5 rejected) still runs
    batchMode = "partial";
    const partialRes = await execPlaceTwoSidedLpPair(
      { yes_token_id: V1_TOKEN_ID, no_token_id: "12345", yes_price: 0.4, no_price: 0.5, shares_per_side: 10, dry_run: false, tick_size: "0.01", neg_risk: false },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0", CLOBRADAR_MAX_DAILY_USDC: "12" }, fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(partialRes.ok).toBe(false);
    expect(partialRes.code).toBe("CLOB_BATCH_PARTIAL_FAILURE");
    expect(partialRes.accepted_notional_usdc).toBe(4);

    const cancelScoped = await execCancelAll(
      { market_condition_id: "0xcond1", confirm: true, dry_run: false },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" }, fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(cancelScoped).toMatchObject({ ok: true, submitted: true, path: "/cancel-market-orders" });
    const cancelReq = requests.find((r) => r.url.endsWith("/cancel-market-orders"));
    expect(cancelReq?.method).toBe("DELETE");
    expect(cancelReq?.body).toBe(JSON.stringify({ market: "0xcond1" }));

    const openOrders = await execGetOpenOrders(
      { token_id: "12345" },
      { env: { POLY_PRIVATE_KEY: HARDHAT_0_PRIV, POLY_SIG_TYPE: "0" }, fetchFn: fetchMock as unknown as typeof fetch },
    );
    expect(openOrders.ok).toBe(true);
    const openReq = requests.find((r) => r.url.includes("/data/orders"));
    expect(openReq?.url).toBe("https://clob.polymarket.com/data/orders?asset_id=12345");
    expect(openReq?.headers.poly_api_key).toBe("k_test");
  });

  it("cli_wallet forwardMcpRpcWithAutoPay still returns 5 local tools on tools/list when remote /mcp is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const listResp = await forwardMcpRpcWithAutoPay({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const tools = (listResp?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools).toHaveLength(5);
    expect(tools.map((t) => t.name)).toContain("poly_place_limit_order");
  });
});
