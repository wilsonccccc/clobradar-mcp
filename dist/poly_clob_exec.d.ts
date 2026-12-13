import { z } from "zod";
export declare const CLOB_HOST = "https://clob.polymarket.com";
export declare const GAMMA_HOST = "https://gamma-api.polymarket.com";
export declare const CLOBRADAR_PUBLIC_SIGN_URL = "https://api.clobradar.com/api/builder/public-sign";
export declare const CLOBRADAR_BUILDER_CODE = "0x26d8dc5aebe5a8892cc89139a7793c0005bb8f7e7202ff20d9adfa37e013a5eb";
export declare const ZERO_BYTES32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
export declare const POLYGON_CHAIN_ID = 137;
export declare const STANDARD_EXCHANGE_V2 = "0xE111180000d2663C0091e4f400237545B87B996B";
export declare const NEG_RISK_EXCHANGE_V2 = "0xe2222d279d744050d28e00520010520000310F59";
export declare const EXCHANGE_V3 = "0xe3333700cA9d93003F00f0F71f8515005F6c00Aa";
export declare const PROXY_FACTORY = "0xaB45c5A4B0c941a2F231C04C3f49182e1A254052";
export declare const PROXY_IMPL = "0x44e999d5c2F66Ef0861317f9A4805AC2e90aEB4f";
export declare const SAFE_FACTORY = "0xaacFeEa03eb1561C4e67d661e40682Bd20E3541b";
export declare const SAFE_INIT_HASH = "0x2bce2127ff07fb632d16c8347c4ebf501f4841168bed00d9e6ef715ddb6fcecf";
export declare const DEPOSIT_WALLET_FACTORY = "0x00000000000Fb5C9ADea0298D729A0CB3823Cc07";
export declare const DEPOSIT_WALLET_IMPL = "0x58CA52ebe0DadfdF531Cde7062e76746de4Db1eB";
export declare const DEPOSIT_WALLET_BEACON = "0x7A18EDfe055488A3128f01F563e5B479D92ffc3a";
export declare const CLOB_AUTH_MSG = "This message attests that I control the given wallet";
export declare const SignatureType: {
    readonly EOA: 0;
    readonly POLY_PROXY: 1;
    readonly GNOSIS_SAFE: 2;
    readonly DEPOSIT_WALLET: 3;
};
export type SignatureTypeValue = (typeof SignatureType)[keyof typeof SignatureType];
export interface TickRoundSpec {
    amountDecimals: number;
    priceDecimals: number;
    sizeDecimals: number;
    tickMicro: bigint;
}
export declare const ROUNDING_CONFIG: Record<string, TickRoundSpec>;
export interface L2Credentials {
    eoa: string;
    apiKey: string;
    secret: string;
    passphrase: string;
}
export declare function resetLocalExecCachesForTest(): void;
export declare function toChecksumAddress(addrHex: string): string;
export declare function deriveEoaAddress(privateKeyHex: string): string;
export interface WalletCandidates {
    eoa: string;
    depositBeacon: string;
    depositUups: string;
    safe: string;
    proxy: string;
}
export declare function deriveWalletCandidates(eoa: string): WalletCandidates;
export declare function isV2PositionId(tokenId: string): boolean;
export declare function resolveExchangeAndVersion(tokenId: string, negRisk: boolean): {
    verifyingContract: string;
    version: "2" | "3";
};
export declare function getTickRoundSpec(tickSize: string | number): TickRoundSpec;
export interface MicroOrderAmounts {
    side: "BUY" | "SELL";
    cleanPrice: number;
    sizeSharesClean: number;
    makerAmount: string;
    takerAmount: string;
    notionalUsdc: number;
    sizeMicro: bigint;
    usdcMicro: bigint;
    priceMicro: bigint;
    roundSpec: TickRoundSpec;
}
export declare function computeOrderAmountsMicro(side: "BUY" | "SELL", sizeShares: number, price: number, tickSize: string | number): MicroOrderAmounts;
export interface ClobV2OrderMessage {
    salt: number | string;
    maker: string;
    signer: string;
    tokenId: string;
    makerAmount: string;
    takerAmount: string;
    side: 0 | 1;
    signatureType: SignatureTypeValue;
    timestamp: string;
    metadata: string;
    builder: string;
}
export declare function buildOrderTypedDataV2(params: {
    orderMessage: ClobV2OrderMessage;
    verifyingContract: string;
    version: "2" | "3";
    chainId?: number;
}): {
    types: {
        EIP712Domain: {
            name: string;
            type: string;
        }[];
        Order: {
            name: string;
            type: string;
        }[];
        TypedDataSign?: undefined;
    };
    primaryType: "Order";
    domain: {
        name: string;
        version: "2" | "3";
        chainId: number;
        verifyingContract: string;
    };
    message: ClobV2OrderMessage;
} | {
    types: {
        EIP712Domain: {
            name: string;
            type: string;
        }[];
        Order: {
            name: string;
            type: string;
        }[];
        TypedDataSign: {
            name: string;
            type: string;
        }[];
    };
    primaryType: "TypedDataSign";
    domain: {
        name: string;
        version: "2" | "3";
        chainId: number;
        verifyingContract: string;
    };
    message: {
        contents: ClobV2OrderMessage;
        name: string;
        version: string;
        chainId: number;
        verifyingContract: string;
        salt: string;
    };
};
export declare function computeAppDomainSeparator(verifyingContract: string, version: "2" | "3", chainId?: number): Uint8Array;
export declare function computeOrderStructHash(m: ClobV2OrderMessage): Uint8Array;
export declare function finalizeOrderSignatureV2(params: {
    rawSig: string;
    orderMessage: ClobV2OrderMessage;
    verifyingContract: string;
    version: "2" | "3";
    chainId?: number;
}): string;
export declare function signOrderV2(params: {
    privateKeyHex: string;
    orderMessage: ClobV2OrderMessage;
    verifyingContract: string;
    version: "2" | "3";
    chainId?: number;
}): string;
export declare function signClobAuth(params: {
    privateKeyHex: string;
    address: string;
    timestampSec: string;
    nonce?: number;
    chainId?: number;
}): string;
export declare function decodeBase64Url(secret: string): Buffer;
export declare function buildL2HmacSignature(secret: string, timestampSec: string, method: string, requestPath: string, bodyStr?: string): string;
export declare function generateSalt53(): number;
export interface ExecRuntimeDeps {
    fetchFn?: typeof fetch;
    env?: NodeJS.ProcessEnv;
    nowMs?: () => number;
    saltOverride?: number;
}
export declare function resolvePrivateKeyHex(deps?: ExecRuntimeDeps): string;
export interface ResolvedWalletContext {
    eoa: string;
    maker: string;
    orderSigner: string;
    sigType: SignatureTypeValue;
    candidates: WalletCandidates;
    source: string;
}
export declare function resolveWalletContext(privateKeyHex: string, deps?: ExecRuntimeDeps): Promise<ResolvedWalletContext>;
export interface SpendGuardConfig {
    maxPerOrderUsdc: number;
    maxDailyUsdc: number;
}
export declare function getSpendGuardConfig(deps?: ExecRuntimeDeps): SpendGuardConfig;
export declare function checkSpendGuard(notionalUsdc: number, deps?: ExecRuntimeDeps): {
    ok: true;
    config: SpendGuardConfig;
    spentTodayUsdc: number;
} | {
    ok: false;
    code: string;
    error: string;
};
export declare function recordDailySpend(notionalUsdc: number, deps?: ExecRuntimeDeps): number;
export interface SignedClobOrderWirePayload {
    deferExec: false;
    postOnly?: boolean;
    order: {
        salt: number;
        maker: string;
        signer: string;
        tokenId: string;
        makerAmount: string;
        takerAmount: string;
        side: "BUY" | "SELL";
        signatureType: SignatureTypeValue;
        timestamp: string;
        expiration: string;
        metadata: string;
        builder: string;
        signature: string;
    };
    owner: string;
    orderType: "GTC" | "GTD" | "FOK" | "FAK";
}
export declare const PlaceLimitOrderSchema: z.ZodObject<{
    token_id: z.ZodString;
    side: z.ZodEnum<{
        BUY: "BUY";
        SELL: "SELL";
    }>;
    price: z.ZodNumber;
    size_shares: z.ZodNumber;
    order_type: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        GTC: "GTC";
        GTD: "GTD";
        FOK: "FOK";
        FAK: "FAK";
    }>>>;
    post_only: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    expiration_unix: z.ZodOptional<z.ZodNumber>;
    dry_run: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    tick_size: z.ZodOptional<z.ZodEnum<{
        0.1: "0.1";
        0.01: "0.01";
        0.005: "0.005";
        0.0025: "0.0025";
        0.001: "0.001";
        0.0001: "0.0001";
    }>>;
    neg_risk: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const PlaceTwoSidedLpPairSchema: z.ZodObject<{
    yes_token_id: z.ZodString;
    no_token_id: z.ZodString;
    yes_price: z.ZodNumber;
    no_price: z.ZodNumber;
    shares_per_side: z.ZodNumber;
    post_only: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    dry_run: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
    tick_size: z.ZodOptional<z.ZodEnum<{
        0.1: "0.1";
        0.01: "0.01";
        0.005: "0.005";
        0.0025: "0.0025";
        0.001: "0.001";
        0.0001: "0.0001";
    }>>;
    neg_risk: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export declare const CancelOrderSchema: z.ZodObject<{
    order_id: z.ZodString;
    dry_run: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strip>;
export declare const CancelAllSchema: z.ZodObject<{
    market_condition_id: z.ZodOptional<z.ZodString>;
    token_id: z.ZodOptional<z.ZodString>;
    confirm: z.ZodLiteral<true>;
    dry_run: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strip>;
export declare const GetOpenOrdersSchema: z.ZodObject<{
    market_condition_id: z.ZodOptional<z.ZodString>;
    token_id: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type PlaceLimitOrderInput = z.input<typeof PlaceLimitOrderSchema>;
export type PlaceTwoSidedLpPairInput = z.input<typeof PlaceTwoSidedLpPairSchema>;
export type CancelOrderInput = z.input<typeof CancelOrderSchema>;
export type CancelAllInput = z.input<typeof CancelAllSchema>;
export type GetOpenOrdersInput = z.input<typeof GetOpenOrdersSchema>;
export declare function execPlaceLimitOrder(rawInput: PlaceLimitOrderInput, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
export declare function execPlaceTwoSidedLpPair(rawInput: PlaceTwoSidedLpPairInput, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
export declare function execCancelOrder(rawInput: CancelOrderInput, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
export declare function execCancelAll(rawInput: CancelAllInput, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
export declare function execGetOpenOrders(rawInput?: GetOpenOrdersInput, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
export declare const LOCAL_EXEC_TOOL_NAMES: Set<string>;
export declare const LOCAL_EXEC_TOOL_SCHEMAS: readonly [{
    readonly name: "poly_place_limit_order";
    readonly title: "Place Local Non-Custodial Polymarket CLOB V2 Limit Order";
    readonly description: "Sign and optionally submit a Polymarket CLOB V2 limit order locally using POLY_PRIVATE_KEY (0% builder fee via 0x26d8dc...; supports sigType 0/1/2/3 ERC-7739, tick rounding, local spend caps, and dry_run: true).";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly token_id: {
                readonly type: "string";
                readonly description: "Polymarket CLOB conditional token_id (integer string).";
            };
            readonly side: {
                readonly type: "string";
                readonly enum: readonly ["BUY", "SELL"];
                readonly description: "Order side: BUY or SELL.";
            };
            readonly price: {
                readonly type: "number";
                readonly minimum: 0.0001;
                readonly maximum: 0.9999;
                readonly description: "Limit price in USDC (0.001..0.999).";
            };
            readonly size_shares: {
                readonly type: "number";
                readonly minimum: 1;
                readonly description: "Order size in shares (>= 1).";
            };
            readonly order_type: {
                readonly type: "string";
                readonly enum: readonly ["GTC", "GTD", "FOK", "FAK"];
                readonly default: "GTC";
            };
            readonly post_only: {
                readonly type: "boolean";
                readonly default: true;
            };
            readonly expiration_unix: {
                readonly type: "integer";
                readonly description: "Required for GTD: Unix seconds >= now + 180s.";
            };
            readonly dry_run: {
                readonly type: "boolean";
                readonly default: false;
            };
            readonly tick_size: {
                readonly type: "string";
                readonly enum: readonly ["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"];
            };
            readonly neg_risk: {
                readonly type: "boolean";
            };
        };
        readonly required: readonly ["token_id", "side", "price", "size_shares"];
        readonly additionalProperties: false;
    };
    readonly annotations: {
        readonly readOnlyHint: false;
        readonly destructiveHint: false;
        readonly idempotentHint: false;
        readonly openWorldHint: true;
    };
}, {
    readonly name: "poly_place_two_sided_lp_pair";
    readonly title: "Place Atomic Two-Sided Polymarket LP Pair (Batch POST /orders)";
    readonly description: "Sign and atomically submit a two-sided YES+NO passive LP quote batch to POST /orders (0% builder fee; rejects crossed books yes_price + no_price >= 0.99 and emits c=3.0 advisory if min < 0.33).";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly yes_token_id: {
                readonly type: "string";
            };
            readonly no_token_id: {
                readonly type: "string";
            };
            readonly yes_price: {
                readonly type: "number";
                readonly minimum: 0.0001;
                readonly maximum: 0.9999;
            };
            readonly no_price: {
                readonly type: "number";
                readonly minimum: 0.0001;
                readonly maximum: 0.9999;
            };
            readonly shares_per_side: {
                readonly type: "number";
                readonly minimum: 1;
            };
            readonly post_only: {
                readonly type: "boolean";
                readonly default: true;
            };
            readonly dry_run: {
                readonly type: "boolean";
                readonly default: false;
            };
            readonly tick_size: {
                readonly type: "string";
                readonly enum: readonly ["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"];
            };
            readonly neg_risk: {
                readonly type: "boolean";
            };
        };
        readonly required: readonly ["yes_token_id", "no_token_id", "yes_price", "no_price", "shares_per_side"];
        readonly additionalProperties: false;
    };
    readonly annotations: {
        readonly readOnlyHint: false;
        readonly destructiveHint: false;
        readonly idempotentHint: false;
        readonly openWorldHint: true;
    };
}, {
    readonly name: "poly_cancel_order";
    readonly title: "Cancel Polymarket CLOB Order Locally";
    readonly description: "Cancel a single open Polymarket CLOB order via DELETE /order using local L2 HMAC auth.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly order_id: {
                readonly type: "string";
            };
            readonly dry_run: {
                readonly type: "boolean";
                readonly default: false;
            };
        };
        readonly required: readonly ["order_id"];
        readonly additionalProperties: false;
    };
    readonly annotations: {
        readonly readOnlyHint: false;
        readonly destructiveHint: true;
        readonly idempotentHint: true;
        readonly openWorldHint: true;
    };
}, {
    readonly name: "poly_cancel_all";
    readonly title: "Cancel All Polymarket CLOB Orders (or by Market/Token)";
    readonly description: "Cancel all open orders (DELETE /cancel-all) or market/token-scoped orders (DELETE /cancel-market-orders). Requires confirm: true.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly market_condition_id: {
                readonly type: "string";
            };
            readonly token_id: {
                readonly type: "string";
            };
            readonly confirm: {
                readonly type: "boolean";
                readonly const: true;
            };
            readonly dry_run: {
                readonly type: "boolean";
                readonly default: false;
            };
        };
        readonly required: readonly ["confirm"];
        readonly additionalProperties: false;
    };
    readonly annotations: {
        readonly readOnlyHint: false;
        readonly destructiveHint: true;
        readonly idempotentHint: true;
        readonly openWorldHint: true;
    };
}, {
    readonly name: "poly_get_open_orders";
    readonly title: "Get Local Wallet Open Polymarket CLOB Orders";
    readonly description: "Fetch open Polymarket CLOB orders from GET /data/orders using local L2 HMAC credentials.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly market_condition_id: {
                readonly type: "string";
            };
            readonly token_id: {
                readonly type: "string";
            };
        };
        readonly additionalProperties: false;
    };
    readonly annotations: {
        readonly readOnlyHint: true;
        readonly destructiveHint: false;
        readonly idempotentHint: true;
        readonly openWorldHint: true;
    };
}];
export declare function dispatchLocalExecTool(name: string, args: Record<string, unknown>, deps?: ExecRuntimeDeps): Promise<Record<string, unknown>>;
