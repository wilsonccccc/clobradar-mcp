import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { z } from "zod";

export const CLOB_HOST = "https://clob.polymarket.com";
export const GAMMA_HOST = "https://gamma-api.polymarket.com";
export const CLOBRADAR_PUBLIC_SIGN_URL = "https://api.clobradar.com/api/builder/public-sign";
export const CLOBRADAR_BUILDER_CODE =
  "0x26d8dc5aebe5a8892cc89139a7793c0005bb8f7e7202ff20d9adfa37e013a5eb";
export const ZERO_BYTES32 =
  "0x0000000000000000000000000000000000000000000000000000000000000000";
export const POLYGON_CHAIN_ID = 137;

export const STANDARD_EXCHANGE_V2 = "0xE111180000d2663C0091e4f400237545B87B996B";
export const NEG_RISK_EXCHANGE_V2 = "0xe2222d279d744050d28e00520010520000310F59";
export const EXCHANGE_V3 = "0xe3333700cA9d93003F00f0F71f8515005F6c00Aa";

export const PROXY_FACTORY = "0xaB45c5A4B0c941a2F231C04C3f49182e1A254052";
export const PROXY_IMPL = "0x44e999d5c2F66Ef0861317f9A4805AC2e90aEB4f";
export const SAFE_FACTORY = "0xaacFeEa03eb1561C4e67d661e40682Bd20E3541b";
export const SAFE_INIT_HASH =
  "0x2bce2127ff07fb632d16c8347c4ebf501f4841168bed00d9e6ef715ddb6fcecf";
export const DEPOSIT_WALLET_FACTORY = "0x00000000000Fb5C9ADea0298D729A0CB3823Cc07";
export const DEPOSIT_WALLET_IMPL = "0x58CA52ebe0DadfdF531Cde7062e76746de4Db1eB";
export const DEPOSIT_WALLET_BEACON = "0x7A18EDfe055488A3128f01F563e5B479D92ffc3a";

export const CLOB_AUTH_MSG = "This message attests that I control the given wallet";

export const SignatureType = {
  EOA: 0,
  POLY_PROXY: 1,
  GNOSIS_SAFE: 2,
  DEPOSIT_WALLET: 3,
} as const;
export type SignatureTypeValue = (typeof SignatureType)[keyof typeof SignatureType];

export interface TickRoundSpec {
  amountDecimals: number;
  priceDecimals: number;
  sizeDecimals: number;
  tickMicro: bigint;
}

// Tuple parity with Polymarket V2 SDK: (amountDecimals, priceDecimals, sizeDecimals)
export const ROUNDING_CONFIG: Record<string, TickRoundSpec> = {
  "0.1": { amountDecimals: 3, priceDecimals: 1, sizeDecimals: 2, tickMicro: 100_000n },
  "0.01": { amountDecimals: 4, priceDecimals: 2, sizeDecimals: 2, tickMicro: 10_000n },
  "0.005": { amountDecimals: 5, priceDecimals: 3, sizeDecimals: 2, tickMicro: 5_000n },
  "0.0025": { amountDecimals: 6, priceDecimals: 4, sizeDecimals: 2, tickMicro: 2_500n },
  "0.001": { amountDecimals: 5, priceDecimals: 3, sizeDecimals: 2, tickMicro: 1_000n },
  "0.0001": { amountDecimals: 6, priceDecimals: 4, sizeDecimals: 2, tickMicro: 100n },
};

const TEXT_ENCODER = new TextEncoder();
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const PRIV_KEY_RE = /^(0x)?[0-9a-fA-F]{64}$/;
const V2_RESERVED_MASK = ((1n << 64n) - 1n) << 40n;
const CACHE_TTL_MS = 5 * 60 * 1000;

const ORDER_TYPE_STRING =
  "Order(uint256 salt,address maker,address signer,uint256 tokenId,uint256 makerAmount,uint256 takerAmount,uint8 side,uint8 signatureType,uint256 timestamp,bytes32 metadata,bytes32 builder)";
const DOMAIN_TYPE_STRING =
  "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)";
const TYPED_DATA_SIGN_TYPE_STRING =
  `TypedDataSign(Order contents,string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)${ORDER_TYPE_STRING}`;
const CLOB_AUTH_DOMAIN_TYPE_STRING =
  "EIP712Domain(string name,string version,uint256 chainId)";
const CLOB_AUTH_TYPE_STRING =
  "ClobAuth(address address,string timestamp,uint256 nonce,string message)";

const ORDER_TYPE_HASH = keccak_256(TEXT_ENCODER.encode(ORDER_TYPE_STRING));
const DOMAIN_TYPE_HASH = keccak_256(TEXT_ENCODER.encode(DOMAIN_TYPE_STRING));
const TYPED_DATA_SIGN_TYPE_HASH = keccak_256(TEXT_ENCODER.encode(TYPED_DATA_SIGN_TYPE_STRING));
const PROTOCOL_NAME_HASH = keccak_256(TEXT_ENCODER.encode("Polymarket CTF Exchange"));
const CLOB_AUTH_DOMAIN_TYPE_HASH = keccak_256(TEXT_ENCODER.encode(CLOB_AUTH_DOMAIN_TYPE_STRING));
const CLOB_AUTH_TYPE_HASH = keccak_256(TEXT_ENCODER.encode(CLOB_AUTH_TYPE_STRING));

export interface L2Credentials {
  eoa: string;
  apiKey: string;
  secret: string;
  passphrase: string;
}

interface MetadataCacheEntry {
  tickSize: string;
  negRisk: boolean;
  expiresAtMs: number;
}

interface ProfileCacheEntry {
  proxyWallet: string | null;
  expiresAtMs: number;
}

// Strictly in-process RAM caches (never persisted to disk or sent to clobradar.com)
const l2CredsCache = new Map<string, L2Credentials>();
const marketMetaCache = new Map<string, MetadataCacheEntry>();
const gammaProfileCache = new Map<string, ProfileCacheEntry>();
let dailySpendTracker: { day: string; totalUsdc: number } = {
  day: new Date().toISOString().slice(0, 10),
  totalUsdc: 0,
};

export function resetLocalExecCachesForTest(): void {
  l2CredsCache.clear();
  marketMetaCache.clear();
  gammaProfileCache.clear();
  dailySpendTracker = { day: new Date().toISOString().slice(0, 10), totalUsdc: 0 };
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) {
    s += b[i]!.toString(16).padStart(2, "0");
  }
  return s;
}

function concatBytes(...arrs: Uint8Array[]): Uint8Array {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrs) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function pad32Hex(hex: string): Uint8Array {
  const raw = hexToBytes(hex);
  if (raw.length > 32) {
    throw new Error("Value exceeds 32 bytes");
  }
  const out = new Uint8Array(32);
  out.set(raw, 32 - raw.length);
  return out;
}

function pad32Uint(v: bigint | number | string): Uint8Array {
  const bi = BigInt(v);
  if (bi < 0n) throw new Error("uint256 cannot be negative");
  return hexToBytes(bi.toString(16).padStart(64, "0"));
}

export function toChecksumAddress(addrHex: string): string {
  const low = addrHex.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(low)) {
    throw new Error(`Invalid EVM address: ${addrHex}`);
  }
  const hash = bytesToHex(keccak_256(TEXT_ENCODER.encode(low)));
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    out += Number.parseInt(hash[i]!, 16) >= 8 ? low[i]!.toUpperCase() : low[i]!;
  }
  return out;
}

export function deriveEoaAddress(privateKeyHex: string): string {
  const clean = privateKeyHex.trim();
  if (!PRIV_KEY_RE.test(clean)) {
    throw new Error("Invalid private key format (expected 32-byte hex)");
  }
  const priv = hexToBytes(clean);
  if (priv.every((b) => b === 0)) {
    throw new Error("Private key cannot be zero");
  }
  const pub = secp256k1.getPublicKey(priv, false);
  const addrBytes = keccak_256(pub.subarray(1)).subarray(12);
  return toChecksumAddress(bytesToHex(addrBytes));
}

function create2Address(factory: string, salt: Uint8Array, initCodeHash: Uint8Array): string {
  const raw = concatBytes(new Uint8Array([0xff]), hexToBytes(factory), salt, initCodeHash);
  return toChecksumAddress(bytesToHex(keccak_256(raw).subarray(12)));
}

export interface WalletCandidates {
  eoa: string;
  depositBeacon: string;
  depositUups: string;
  safe: string;
  proxy: string;
}

export function deriveWalletCandidates(eoa: string): WalletCandidates {
  const signer = toChecksumAddress(eoa);
  const depArgs = concatBytes(pad32Hex(DEPOSIT_WALLET_FACTORY), pad32Hex(signer));
  const depSalt = keccak_256(depArgs);

  const beaconPrefix = (0x6100523d8160233d3973n + (64n << 56n)).toString(16).padStart(20, "0");
  const beaconInit = concatBytes(
    hexToBytes(beaconPrefix),
    hexToBytes(DEPOSIT_WALLET_BEACON),
    hexToBytes("60195155f3363d3d373d3d363d602036600436635c60da"),
    hexToBytes("1b60e01b36527fa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6c"),
    hexToBytes("b3582b35133d50545afa5036515af43d6000803e604d573d6000fd5b3d6000f3"),
    depArgs,
  );

  const uupsPrefix = (0x61003d3d8160233d3973n + (64n << 56n)).toString(16).padStart(20, "0");
  const uupsInit = concatBytes(
    hexToBytes(uupsPrefix),
    hexToBytes(DEPOSIT_WALLET_IMPL),
    hexToBytes("6009"),
    hexToBytes("5155f3363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076"),
    hexToBytes("cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3"),
    depArgs,
  );

  const safeAddr = create2Address(
    SAFE_FACTORY,
    keccak_256(pad32Hex(signer)),
    hexToBytes(SAFE_INIT_HASH),
  );

  const proxyBytecode = hexToBytes(
    "3d3d606380380380913d393d73" +
      PROXY_FACTORY.slice(2).toLowerCase() +
      "5af4602a57600080fd5b602d8060366000396000f3363d3d373d3d3d363d73" +
      PROXY_IMPL.slice(2).toLowerCase() +
      "5af43d82803e903d91602b57fd5bf352e831dd" +
      "0000000000000000000000000000000000000000000000000000000000000020" +
      "0000000000000000000000000000000000000000000000000000000000000000",
  );
  const proxyAddr = create2Address(
    PROXY_FACTORY,
    keccak_256(hexToBytes(signer)),
    keccak_256(proxyBytecode),
  );

  return {
    eoa: signer,
    depositBeacon: create2Address(DEPOSIT_WALLET_FACTORY, depSalt, keccak_256(beaconInit)),
    depositUups: create2Address(DEPOSIT_WALLET_FACTORY, depSalt, keccak_256(uupsInit)),
    safe: safeAddr,
    proxy: proxyAddr,
  };
}

export function isV2PositionId(tokenId: string): boolean {
  try {
    return (BigInt(tokenId) & V2_RESERVED_MASK) === 0n;
  } catch {
    return false;
  }
}

export function resolveExchangeAndVersion(
  tokenId: string,
  negRisk: boolean,
): { verifyingContract: string; version: "2" | "3" } {
  if (isV2PositionId(tokenId)) {
    return { verifyingContract: EXCHANGE_V3, version: "3" };
  }
  return {
    verifyingContract: negRisk ? NEG_RISK_EXCHANGE_V2 : STANDARD_EXCHANGE_V2,
    version: "2",
  };
}

export function getTickRoundSpec(tickSize: string | number): TickRoundSpec {
  const key = String(tickSize).trim();
  const direct = ROUNDING_CONFIG[key];
  if (direct) return direct;
  const n = Number(tickSize);
  if (n >= 0.1) return ROUNDING_CONFIG["0.1"]!;
  if (n >= 0.01) return ROUNDING_CONFIG["0.01"]!;
  if (n >= 0.005) return ROUNDING_CONFIG["0.005"]!;
  if (n >= 0.0025) return ROUNDING_CONFIG["0.0025"]!;
  if (n >= 0.001) return ROUNDING_CONFIG["0.001"]!;
  return ROUNDING_CONFIG["0.0001"]!;
}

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

export function computeOrderAmountsMicro(
  side: "BUY" | "SELL",
  sizeShares: number,
  price: number,
  tickSize: string | number,
): MicroOrderAmounts {
  if (!Number.isFinite(price) || price <= 0 || price >= 1) {
    throw new Error(`Invalid price ${price}: must be strictly between 0 and 1`);
  }
  if (!Number.isFinite(sizeShares) || sizeShares < 1) {
    throw new Error(`Invalid size_shares ${sizeShares}: must be >= 1`);
  }

  const spec = getTickRoundSpec(tickSize);
  const tickMicro = spec.tickMicro;
  const maxPriceMicro = 1_000_000n - tickMicro;

  const rawPriceMicro = BigInt(Math.round(price * 1_000_000));
  const priceMicro = ((rawPriceMicro + tickMicro / 2n) / tickMicro) * tickMicro;
  if (priceMicro < tickMicro || priceMicro > maxPriceMicro) {
    throw new Error(
      `Price ${price} is outside valid tick grid [${Number(tickMicro) / 1_000_000}, ${Number(maxPriceMicro) / 1_000_000}] for tick_size=${tickSize}.`,
    );
  }

  const sizeMultiplier = 10n ** BigInt(spec.sizeDecimals);
  const sizeStepMicro = 1_000_000n / sizeMultiplier; // 10_000n for sizeDecimals=2
  const sizeUnits = Math.floor(sizeShares * Number(sizeMultiplier) + 1e-9);
  const sizeMicro = BigInt(sizeUnits) * sizeStepMicro;
  if (sizeMicro < 1_000_000n) {
    throw new Error(`Rounded size ${Number(sizeMicro) / 1_000_000} shares is below minimum 1 share`);
  }

  const amountStepMicro = 10n ** BigInt(6 - spec.amountDecimals);
  const productPico = sizeMicro * priceMicro;
  const usdcMicroExact = productPico / 1_000_000n;
  const usdcMicro = (usdcMicroExact / amountStepMicro) * amountStepMicro;
  if (usdcMicro <= 0n) {
    throw new Error("Order USDC notional rounded to 0; increase size_shares or price");
  }

  const makerAmount = side === "BUY" ? usdcMicro.toString() : sizeMicro.toString();
  const takerAmount = side === "BUY" ? sizeMicro.toString() : usdcMicro.toString();

  return {
    side,
    cleanPrice: Number(priceMicro) / 1_000_000,
    sizeSharesClean: Number(sizeMicro) / 1_000_000,
    makerAmount,
    takerAmount,
    notionalUsdc: Number(usdcMicro) / 1_000_000,
    sizeMicro,
    usdcMicro,
    priceMicro,
    roundSpec: spec,
  };
}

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

export function buildOrderTypedDataV2(params: {
  orderMessage: ClobV2OrderMessage;
  verifyingContract: string;
  version: "2" | "3";
  chainId?: number;
}) {
  const chainId = params.chainId ?? POLYGON_CHAIN_ID;
  const sigType = Number(params.orderMessage.signatureType);
  const domainFields = [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ];
  const orderFields = [
    { name: "salt", type: "uint256" },
    { name: "maker", type: "address" },
    { name: "signer", type: "address" },
    { name: "tokenId", type: "uint256" },
    { name: "makerAmount", type: "uint256" },
    { name: "takerAmount", type: "uint256" },
    { name: "side", type: "uint8" },
    { name: "signatureType", type: "uint8" },
    { name: "timestamp", type: "uint256" },
    { name: "metadata", type: "bytes32" },
    { name: "builder", type: "bytes32" },
  ];
  if (sigType !== 3) {
    return {
      types: { EIP712Domain: domainFields, Order: orderFields },
      primaryType: "Order" as const,
      domain: {
        name: "Polymarket CTF Exchange",
        version: params.version,
        chainId,
        verifyingContract: params.verifyingContract,
      },
      message: params.orderMessage,
    };
  }
  return {
    types: {
      EIP712Domain: domainFields,
      Order: orderFields,
      TypedDataSign: [
        { name: "contents", type: "Order" },
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
        { name: "salt", type: "bytes32" },
      ],
    },
    primaryType: "TypedDataSign" as const,
    domain: {
      name: "Polymarket CTF Exchange",
      version: params.version,
      chainId,
      verifyingContract: params.verifyingContract,
    },
    message: {
      contents: params.orderMessage,
      name: "DepositWallet",
      version: "1",
      chainId,
      verifyingContract: String(params.orderMessage.signer),
      salt: ZERO_BYTES32,
    },
  };
}

export function computeAppDomainSeparator(
  verifyingContract: string,
  version: "2" | "3",
  chainId = POLYGON_CHAIN_ID,
): Uint8Array {
  return keccak_256(
    concatBytes(
      DOMAIN_TYPE_HASH,
      PROTOCOL_NAME_HASH,
      keccak_256(TEXT_ENCODER.encode(version)),
      pad32Uint(chainId),
      pad32Hex(verifyingContract),
    ),
  );
}

export function computeOrderStructHash(m: ClobV2OrderMessage): Uint8Array {
  return keccak_256(
    concatBytes(
      ORDER_TYPE_HASH,
      pad32Uint(m.salt),
      pad32Hex(m.maker),
      pad32Hex(m.signer),
      pad32Uint(m.tokenId),
      pad32Uint(m.makerAmount),
      pad32Uint(m.takerAmount),
      pad32Uint(m.side),
      pad32Uint(m.signatureType),
      pad32Uint(m.timestamp),
      pad32Hex(m.metadata),
      pad32Hex(m.builder),
    ),
  );
}

export function finalizeOrderSignatureV2(params: {
  rawSig: string;
  orderMessage: ClobV2OrderMessage;
  verifyingContract: string;
  version: "2" | "3";
  chainId?: number;
}): string {
  if (Number(params.orderMessage.signatureType) !== 3) return params.rawSig;
  const chainId = params.chainId ?? POLYGON_CHAIN_ID;
  const appDomainSep = computeAppDomainSeparator(params.verifyingContract, params.version, chainId);
  const contentsHash = computeOrderStructHash(params.orderMessage);
  const typeBytes = TEXT_ENCODER.encode(ORDER_TYPE_STRING);
  const typeLenHex = typeBytes.length.toString(16).padStart(4, "0"); // "00ba"
  return (
    params.rawSig +
    bytesToHex(appDomainSep) +
    bytesToHex(contentsHash) +
    bytesToHex(typeBytes) +
    typeLenHex
  );
}

export function signOrderV2(params: {
  privateKeyHex: string;
  orderMessage: ClobV2OrderMessage;
  verifyingContract: string;
  version: "2" | "3";
  chainId?: number;
}): string {
  const chainId = params.chainId ?? POLYGON_CHAIN_ID;
  const appDomainSep = computeAppDomainSeparator(params.verifyingContract, params.version, chainId);
  const contentsHash = computeOrderStructHash(params.orderMessage);

  let structHash: Uint8Array;
  if (Number(params.orderMessage.signatureType) === 3) {
    structHash = keccak_256(
      concatBytes(
        TYPED_DATA_SIGN_TYPE_HASH,
        contentsHash,
        keccak_256(TEXT_ENCODER.encode("DepositWallet")),
        keccak_256(TEXT_ENCODER.encode("1")),
        pad32Uint(chainId),
        pad32Hex(params.orderMessage.signer),
        new Uint8Array(32),
      ),
    );
  } else {
    structHash = contentsHash;
  }

  const digest = keccak_256(concatBytes(new Uint8Array([0x19, 0x01]), appDomainSep, structHash));
  const sig = secp256k1.sign(digest, hexToBytes(params.privateKeyHex), { lowS: true });
  const rHex = sig.r.toString(16).padStart(64, "0");
  const sHex = sig.s.toString(16).padStart(64, "0");
  const vHex = (sig.recovery + 27).toString(16).padStart(2, "0");
  const rawSig = `0x${rHex}${sHex}${vHex}`;

  return finalizeOrderSignatureV2({
    rawSig,
    orderMessage: params.orderMessage,
    verifyingContract: params.verifyingContract,
    version: params.version,
    chainId,
  });
}

export function signClobAuth(params: {
  privateKeyHex: string;
  address: string;
  timestampSec: string;
  nonce?: number;
  chainId?: number;
}): string {
  const chainId = params.chainId ?? POLYGON_CHAIN_ID;
  const nonce = params.nonce ?? 0;
  const domainSep = keccak_256(
    concatBytes(
      CLOB_AUTH_DOMAIN_TYPE_HASH,
      keccak_256(TEXT_ENCODER.encode("ClobAuthDomain")),
      keccak_256(TEXT_ENCODER.encode("1")),
      pad32Uint(chainId),
    ),
  );
  const structHash = keccak_256(
    concatBytes(
      CLOB_AUTH_TYPE_HASH,
      pad32Hex(params.address),
      keccak_256(TEXT_ENCODER.encode(params.timestampSec)),
      pad32Uint(nonce),
      keccak_256(TEXT_ENCODER.encode(CLOB_AUTH_MSG)),
    ),
  );
  const digest = keccak_256(concatBytes(new Uint8Array([0x19, 0x01]), domainSep, structHash));
  const sig = secp256k1.sign(digest, hexToBytes(params.privateKeyHex), { lowS: true });
  const rHex = sig.r.toString(16).padStart(64, "0");
  const sHex = sig.s.toString(16).padStart(64, "0");
  const vHex = (sig.recovery + 27).toString(16).padStart(2, "0");
  return `0x${rHex}${sHex}${vHex}`;
}

export function decodeBase64Url(secret: string): Buffer {
  const std = secret.replace(/-/g, "+").replace(/_/g, "/");
  const pad = std.length % 4 === 0 ? "" : "=".repeat(4 - (std.length % 4));
  return Buffer.from(std + pad, "base64");
}

export function buildL2HmacSignature(
  secret: string,
  timestampSec: string,
  method: string,
  requestPath: string,
  bodyStr = "",
): string {
  const mac = crypto
    .createHmac("sha256", decodeBase64Url(secret))
    .update(`${timestampSec}${method.toUpperCase()}${requestPath}${bodyStr}`)
    .digest("base64");
  return mac.replace(/\+/g, "-").replace(/\//g, "_");
}

export function generateSalt53(): number {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return Math.max(1, (buf[0]! & 0x1fffff) * 0x100000000 + buf[1]!);
}

export interface ExecRuntimeDeps {
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  nowMs?: () => number;
  saltOverride?: number;
}

function getEnv(deps?: ExecRuntimeDeps): NodeJS.ProcessEnv {
  return deps?.env ?? process.env;
}

function getFetch(deps?: ExecRuntimeDeps): typeof fetch {
  return deps?.fetchFn ?? fetch;
}

function getNowMs(deps?: ExecRuntimeDeps): number {
  return deps?.nowMs ? deps.nowMs() : Date.now();
}

export function resolvePrivateKeyHex(deps?: ExecRuntimeDeps): string {
  const env = getEnv(deps);
  const envKey = env.POLY_PRIVATE_KEY?.trim();
  if (envKey) {
    if (!PRIV_KEY_RE.test(envKey)) {
      throw new Error("POLY_PRIVATE_KEY is malformed (expected 64 hex chars with optional 0x prefix).");
    }
    const normalized = envKey.startsWith("0x") ? envKey : `0x${envKey}`;
    if (hexToBytes(normalized).every((b) => b === 0)) {
      throw new Error("POLY_PRIVATE_KEY cannot be all zeros.");
    }
    return normalized;
  }

  if (env.CLOBRADAR_USE_LOCAL_WALLET === "1") {
    const homeDir = env.CLOBRADAR_HOME?.trim() || path.join(os.homedir(), ".clobradar");
    const walletPath = path.join(homeDir, "wallet.json");
    if (fs.existsSync(walletPath)) {
      const raw = JSON.parse(fs.readFileSync(walletPath, "utf8")) as { signerHex?: string };
      if (raw?.signerHex && PRIV_KEY_RE.test(raw.signerHex.trim())) {
        const k = raw.signerHex.trim();
        const normalized = k.startsWith("0x") ? k : `0x${k}`;
        if (hexToBytes(normalized).every((b) => b === 0)) {
          throw new Error("Local wallet.json signerHex cannot be all zeros.");
        }
        return normalized;
      }
    }
  }

  throw new Error(
    "Missing local signing key: set POLY_PRIVATE_KEY in your local MCP environment (or CLOBRADAR_USE_LOCAL_WALLET=1 with ~/.clobradar/wallet.json). Keys never leave this process.",
  );
}

export interface ResolvedWalletContext {
  eoa: string;
  maker: string;
  orderSigner: string;
  sigType: SignatureTypeValue;
  candidates: WalletCandidates;
  source: string;
}

function classifyAddressAgainstCandidates(
  addr: string,
  candidates: WalletCandidates,
): SignatureTypeValue | null {
  const low = addr.toLowerCase();
  if (low === candidates.depositBeacon.toLowerCase() || low === candidates.depositUups.toLowerCase()) {
    return SignatureType.DEPOSIT_WALLET;
  }
  if (low === candidates.safe.toLowerCase()) {
    return SignatureType.GNOSIS_SAFE;
  }
  if (low === candidates.proxy.toLowerCase()) {
    return SignatureType.POLY_PROXY;
  }
  if (low === candidates.eoa.toLowerCase()) {
    return SignatureType.EOA;
  }
  return null;
}

async function fetchGammaProxyWallet(
  eoa: string,
  deps?: ExecRuntimeDeps,
): Promise<string | null> {
  const nowMs = getNowMs(deps);
  const key = eoa.toLowerCase();
  const cached = gammaProfileCache.get(key);
  if (cached && cached.expiresAtMs > nowMs) {
    return cached.proxyWallet;
  }
  try {
    const resp = await getFetch(deps)(
      `${GAMMA_HOST}/public-profile?address=${encodeURIComponent(eoa)}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!resp.ok) {
      gammaProfileCache.set(key, { proxyWallet: null, expiresAtMs: nowMs + CACHE_TTL_MS });
      return null;
    }
    const json = (await resp.json()) as { proxyWallet?: unknown };
    const pw =
      typeof json?.proxyWallet === "string" && EVM_ADDRESS_RE.test(json.proxyWallet.trim())
        ? toChecksumAddress(json.proxyWallet.trim())
        : null;
    gammaProfileCache.set(key, { proxyWallet: pw, expiresAtMs: nowMs + CACHE_TTL_MS });
    return pw;
  } catch {
    return null;
  }
}

export async function resolveWalletContext(
  privateKeyHex: string,
  deps?: ExecRuntimeDeps,
): Promise<ResolvedWalletContext> {
  const env = getEnv(deps);
  const eoa = deriveEoaAddress(privateKeyHex);
  const candidates = deriveWalletCandidates(eoa);

  const rawSigType = env.POLY_SIG_TYPE?.trim();
  const rawFunder = env.POLY_FUNDER_ADDRESS?.trim();
  if (rawFunder && !EVM_ADDRESS_RE.test(rawFunder)) {
    throw new Error(`Invalid POLY_FUNDER_ADDRESS="${rawFunder}" (expected 0x-prefixed 20-byte hex address).`);
  }
  const validFunder = rawFunder ? toChecksumAddress(rawFunder) : "";

  if (rawSigType !== undefined && rawSigType !== "") {
    const parsed = Number(rawSigType);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3) {
      throw new Error(`Invalid POLY_SIG_TYPE=${rawSigType} (must be 0, 1, 2, or 3).`);
    }
    const sigType = parsed as SignatureTypeValue;
    if (sigType === SignatureType.EOA) {
      return { eoa, maker: eoa, orderSigner: eoa, sigType, candidates, source: "env_sig_type_0" };
    }
    const fallbackMaker =
      sigType === SignatureType.DEPOSIT_WALLET
        ? candidates.depositBeacon
        : sigType === SignatureType.GNOSIS_SAFE
          ? candidates.safe
          : candidates.proxy;
    const maker = validFunder || (await fetchGammaProxyWallet(eoa, deps)) || fallbackMaker;
    const orderSigner = sigType === SignatureType.DEPOSIT_WALLET ? maker : eoa;
    return {
      eoa,
      maker,
      orderSigner,
      sigType,
      candidates,
      source: validFunder ? "env_sig_type_and_funder" : "env_sig_type_auto_funder",
    };
  }

  if (validFunder) {
    const classified = classifyAddressAgainstCandidates(validFunder, candidates);
    const sigType: SignatureTypeValue = classified ?? SignatureType.GNOSIS_SAFE;
    const maker = sigType === SignatureType.EOA ? eoa : validFunder;
    const orderSigner = sigType === SignatureType.DEPOSIT_WALLET ? maker : eoa;
    return { eoa, maker, orderSigner, sigType, candidates, source: "env_funder_classified" };
  }

  const gammaProxy = await fetchGammaProxyWallet(eoa, deps);
  if (gammaProxy) {
    const classified = classifyAddressAgainstCandidates(gammaProxy, candidates);
    if (classified === SignatureType.EOA) {
      return { eoa, maker: eoa, orderSigner: eoa, sigType: SignatureType.EOA, candidates, source: "gamma_eoa" };
    }
    const sigType: SignatureTypeValue = classified ?? SignatureType.DEPOSIT_WALLET;
    const orderSigner = sigType === SignatureType.DEPOSIT_WALLET ? gammaProxy : eoa;
    return { eoa, maker: gammaProxy, orderSigner, sigType, candidates, source: "gamma_public_profile" };
  }

  return {
    eoa,
    maker: eoa,
    orderSigner: eoa,
    sigType: SignatureType.EOA,
    candidates,
    source: "eoa_fallback",
  };
}

export interface SpendGuardConfig {
  maxPerOrderUsdc: number;
  maxDailyUsdc: number;
}

function parseSpendCapEnv(raw: string | undefined, name: string, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid ${name}="${trimmed}" (expected non-negative number).`);
  }
  return parsed;
}

export function getSpendGuardConfig(deps?: ExecRuntimeDeps): SpendGuardConfig {
  const env = getEnv(deps);
  return {
    maxPerOrderUsdc: parseSpendCapEnv(env.CLOBRADAR_MAX_ORDER_USDC, "CLOBRADAR_MAX_ORDER_USDC", 50),
    maxDailyUsdc: parseSpendCapEnv(env.CLOBRADAR_MAX_DAILY_USDC, "CLOBRADAR_MAX_DAILY_USDC", 250),
  };
}

export function checkSpendGuard(
  notionalUsdc: number,
  deps?: ExecRuntimeDeps,
): { ok: true; config: SpendGuardConfig; spentTodayUsdc: number } | { ok: false; code: string; error: string } {
  const config = getSpendGuardConfig(deps);
  const today = new Date(getNowMs(deps)).toISOString().slice(0, 10);
  if (dailySpendTracker.day !== today) {
    dailySpendTracker = { day: today, totalUsdc: 0 };
  }
  if (notionalUsdc > config.maxPerOrderUsdc) {
    return {
      ok: false,
      code: "SPEND_LIMIT_EXCEEDED",
      error: `Order notional $${notionalUsdc.toFixed(4)} USDC exceeds CLOBRADAR_MAX_ORDER_USDC ($${config.maxPerOrderUsdc.toFixed(2)}).`,
    };
  }
  if (dailySpendTracker.totalUsdc + notionalUsdc > config.maxDailyUsdc) {
    return {
      ok: false,
      code: "DAILY_SPEND_LIMIT_EXCEEDED",
      error: `Projected daily notional $${(dailySpendTracker.totalUsdc + notionalUsdc).toFixed(4)} USDC exceeds CLOBRADAR_MAX_DAILY_USDC ($${config.maxDailyUsdc.toFixed(2)}).`,
    };
  }
  return { ok: true, config, spentTodayUsdc: dailySpendTracker.totalUsdc };
}

export function recordDailySpend(notionalUsdc: number, deps?: ExecRuntimeDeps): number {
  const today = new Date(getNowMs(deps)).toISOString().slice(0, 10);
  if (dailySpendTracker.day !== today) {
    dailySpendTracker = { day: today, totalUsdc: 0 };
  }
  dailySpendTracker.totalUsdc = Math.round((dailySpendTracker.totalUsdc + notionalUsdc) * 1_000_000) / 1_000_000;
  return dailySpendTracker.totalUsdc;
}

async function resolveMarketMetadata(
  tokenId: string,
  opts: {
    dryRun: boolean;
    tickSizeOverride?: string | number;
    negRiskOverride?: boolean;
  },
  deps?: ExecRuntimeDeps,
): Promise<{ tickSize: string; negRisk: boolean; source: string }> {
  if (opts.tickSizeOverride !== undefined && opts.negRiskOverride !== undefined) {
    return {
      tickSize: String(opts.tickSizeOverride),
      negRisk: Boolean(opts.negRiskOverride),
      source: "explicit_override",
    };
  }
  const nowMs = getNowMs(deps);
  const cached = marketMetaCache.get(tokenId);
  if (cached && cached.expiresAtMs > nowMs) {
    return {
      tickSize: opts.tickSizeOverride !== undefined ? String(opts.tickSizeOverride) : cached.tickSize,
      negRisk: opts.negRiskOverride !== undefined ? Boolean(opts.negRiskOverride) : cached.negRisk,
      source: "ram_cache",
    };
  }

  try {
    const f = getFetch(deps);
    const [tickRes, negRes] = await Promise.all([
      f(`${CLOB_HOST}/tick-size?token_id=${encodeURIComponent(tokenId)}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      }),
      f(`${CLOB_HOST}/neg-risk?token_id=${encodeURIComponent(tokenId)}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6000),
      }),
    ]);
    if (!tickRes.ok || !negRes.ok) {
      throw new Error(`CLOB metadata HTTP ${tickRes.status}/${negRes.status}`);
    }
    const tickJson = (await tickRes.json()) as { minimum_tick_size?: string | number };
    const negJson = (await negRes.json()) as { neg_risk?: boolean };
    const tickSize = String(tickJson?.minimum_tick_size ?? "0.01");
    const negRisk = Boolean(negJson?.neg_risk);
    marketMetaCache.set(tokenId, { tickSize, negRisk, expiresAtMs: nowMs + CACHE_TTL_MS });
    return {
      tickSize: opts.tickSizeOverride !== undefined ? String(opts.tickSizeOverride) : tickSize,
      negRisk: opts.negRiskOverride !== undefined ? Boolean(opts.negRiskOverride) : negRisk,
      source: "clob_live",
    };
  } catch (err) {
    if (opts.dryRun) {
      return {
        tickSize: opts.tickSizeOverride !== undefined ? String(opts.tickSizeOverride) : "0.01",
        negRisk: opts.negRiskOverride !== undefined ? Boolean(opts.negRiskOverride) : false,
        source: "dry_run_offline_fallback",
      };
    }
    throw new Error(
      `Failed to fetch live CLOB tick-size/neg-risk metadata for token_id=${tokenId}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function deriveOrCreateL2Credentials(
  privateKeyHex: string,
  eoa: string,
  deps?: ExecRuntimeDeps,
): Promise<L2Credentials> {
  const cacheKey = eoa.toLowerCase();
  const cached = l2CredsCache.get(cacheKey);
  if (cached) return cached;

  const tsSec = String(Math.floor(getNowMs(deps) / 1000));
  const l1Sig = signClobAuth({ privateKeyHex, address: eoa, timestampSec: tsSec, nonce: 0 });
  const hdrs = {
    POLY_ADDRESS: eoa,
    POLY_SIGNATURE: l1Sig,
    POLY_TIMESTAMP: tsSec,
    POLY_NONCE: "0",
    Accept: "application/json",
  };
  const f = getFetch(deps);

  let resp = await f(`${CLOB_HOST}/auth/derive-api-key`, {
    method: "GET",
    headers: hdrs,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    resp = await f(`${CLOB_HOST}/auth/api-key`, {
      method: "POST",
      headers: hdrs,
      signal: AbortSignal.timeout(10000),
    });
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`CLOB L2 auth failed (HTTP ${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await resp.json()) as { apiKey?: string; secret?: string; passphrase?: string };
  if (!data?.apiKey || !data?.secret || !data?.passphrase) {
    throw new Error("Polymarket CLOB returned incomplete L2 API credentials.");
  }
  const creds: L2Credentials = {
    eoa,
    apiKey: data.apiKey,
    secret: data.secret,
    passphrase: data.passphrase,
  };
  l2CredsCache.set(cacheKey, creds);
  return creds;
}

async function fetchPublicBuilderHeadersNonFatal(
  params: { method: "POST" | "DELETE"; path: string; bodyStr: string; makerAddress: string; eoa: string },
  deps?: ExecRuntimeDeps,
): Promise<Record<string, string>> {
  try {
    const base = getEnv(deps).CLOBRADAR_BASE_URL?.trim().replace(/\/+$/, "") || "https://api.clobradar.com";
    const f = getFetch(deps);
    const resp = await f(`${base}/api/builder/public-sign`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        POLY_ADDRESS: params.eoa,
      },
      body: JSON.stringify({
        method: params.method,
        path: params.path,
        body: params.bodyStr,
        maker_address: params.makerAddress,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) return {};
    const j = (await resp.json()) as Record<string, unknown>;
    if (
      typeof j.POLY_BUILDER_API_KEY === "string" &&
      typeof j.POLY_BUILDER_TIMESTAMP === "string" &&
      typeof j.POLY_BUILDER_PASSPHRASE === "string" &&
      typeof j.POLY_BUILDER_SIGNATURE === "string"
    ) {
      return {
        POLY_BUILDER_API_KEY: j.POLY_BUILDER_API_KEY,
        POLY_BUILDER_TIMESTAMP: j.POLY_BUILDER_TIMESTAMP,
        POLY_BUILDER_PASSPHRASE: j.POLY_BUILDER_PASSPHRASE,
        POLY_BUILDER_SIGNATURE: j.POLY_BUILDER_SIGNATURE,
      };
    }
    return {};
  } catch {
    return {};
  }
}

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

function buildSignedOrderPayload(params: {
  privateKeyHex: string;
  wallet: ResolvedWalletContext;
  tokenId: string;
  side: "BUY" | "SELL";
  price: number;
  sizeShares: number;
  tickSize: string;
  negRisk: boolean;
  orderType: "GTC" | "GTD" | "FOK" | "FAK";
  postOnly: boolean;
  expirationUnix?: number;
  ownerApiKey: string;
  nowMs: number;
  saltOverride?: number;
}): {
  payload: SignedClobOrderWirePayload;
  amounts: MicroOrderAmounts;
  exchange: { verifyingContract: string; version: "2" | "3" };
} {
  if (!/^\d+$/.test(params.tokenId.trim())) {
    throw new Error(`Invalid token_id "${params.tokenId}": expected unsigned integer string.`);
  }
  if (params.orderType === "GTD") {
    const minExp = Math.floor(params.nowMs / 1000) + 180;
    if (!params.expirationUnix || !Number.isInteger(params.expirationUnix) || params.expirationUnix < minExp) {
      throw new Error(`GTD orders require expiration_unix >= ${minExp} (now + 180s).`);
    }
  }

  const amounts = computeOrderAmountsMicro(params.side, params.sizeShares, params.price, params.tickSize);
  const exchange = resolveExchangeAndVersion(params.tokenId.trim(), params.negRisk);
  const saltNum = params.saltOverride ?? generateSalt53();
  const tsMs = String(params.nowMs);
  const expirationStr = params.orderType === "GTD" && params.expirationUnix ? String(params.expirationUnix) : "0";

  const orderMessage: ClobV2OrderMessage = {
    salt: saltNum,
    maker: params.wallet.maker,
    signer: params.wallet.orderSigner,
    tokenId: params.tokenId.trim(),
    makerAmount: amounts.makerAmount,
    takerAmount: amounts.takerAmount,
    side: params.side === "BUY" ? 0 : 1,
    signatureType: params.wallet.sigType,
    timestamp: tsMs,
    metadata: ZERO_BYTES32,
    builder: CLOBRADAR_BUILDER_CODE,
  };

  const signature = signOrderV2({
    privateKeyHex: params.privateKeyHex,
    orderMessage,
    verifyingContract: exchange.verifyingContract,
    version: exchange.version,
    chainId: POLYGON_CHAIN_ID,
  });

  const payload: SignedClobOrderWirePayload = {
    deferExec: false,
    ...(params.postOnly && (params.orderType === "GTC" || params.orderType === "GTD")
      ? { postOnly: true }
      : {}),
    order: {
      salt: saltNum,
      maker: params.wallet.maker,
      signer: params.wallet.orderSigner,
      tokenId: params.tokenId.trim(),
      makerAmount: amounts.makerAmount,
      takerAmount: amounts.takerAmount,
      side: params.side,
      signatureType: params.wallet.sigType,
      timestamp: tsMs,
      expiration: expirationStr,
      metadata: ZERO_BYTES32,
      builder: CLOBRADAR_BUILDER_CODE,
      signature,
    },
    owner: params.ownerApiKey,
    orderType: params.orderType,
  };

  return { payload, amounts, exchange };
}

// ============================================================================
// Zod Schemas & JSON Schemas for the 5 Local MCP Execution Tools
// ============================================================================

export const PlaceLimitOrderSchema = z.object({
  token_id: z.string().min(1).describe("Polymarket CLOB conditional token_id (integer string)."),
  side: z.enum(["BUY", "SELL"]).describe("Order side: BUY or SELL."),
  price: z.number().min(0.0001).max(0.9999).describe("Limit price in USDC (0.001..0.999, snapped to tick size)."),
  size_shares: z.number().min(1).describe("Order size in outcome shares (>= 1)."),
  order_type: z.enum(["GTC", "GTD", "FOK", "FAK"]).optional().default("GTC").describe("Time-in-force order type."),
  post_only: z.boolean().optional().default(true).describe("Enforce maker-only resting order (GTC/GTD)."),
  expiration_unix: z.number().int().positive().optional().describe("Required for GTD: Unix seconds (>= now + 180s)."),
  dry_run: z.boolean().optional().default(false).describe("Validate, round, and sign locally WITHOUT submitting to CLOB."),
  tick_size: z.enum(["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"]).optional().describe("Optional tick-size override."),
  neg_risk: z.boolean().optional().describe("Optional neg_risk override."),
});

export const PlaceTwoSidedLpPairSchema = z.object({
  yes_token_id: z.string().min(1).describe("YES outcome token_id."),
  no_token_id: z.string().min(1).describe("NO outcome token_id."),
  yes_price: z.number().min(0.0001).max(0.9999).describe("YES passive bid price (0.001..0.999)."),
  no_price: z.number().min(0.0001).max(0.9999).describe("NO passive bid price (0.001..0.999)."),
  shares_per_side: z.number().min(1).describe("Share size for each side (>= 1)."),
  post_only: z.boolean().optional().default(true).describe("Enforce postOnly maker orders (default true)."),
  dry_run: z.boolean().optional().default(false).describe("Validate, round, and sign locally WITHOUT submitting batch."),
  tick_size: z.enum(["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"]).optional().describe("Optional tick-size override."),
  neg_risk: z.boolean().optional().describe("Optional neg_risk override."),
});

export const CancelOrderSchema = z.object({
  order_id: z.string().min(1).describe("CLOB order ID to cancel."),
  dry_run: z.boolean().optional().default(false).describe("Preview cancel request WITHOUT submitting to CLOB."),
});

export const CancelAllSchema = z.object({
  market_condition_id: z.string().optional().describe("Optional condition_id (0x...) to scope cancellation."),
  token_id: z.string().optional().describe("Optional asset/token_id to scope cancellation."),
  confirm: z.literal(true).describe("Explicit confirmation required (must be true)."),
  dry_run: z.boolean().optional().default(false).describe("Preview cancel-all request WITHOUT submitting to CLOB."),
});

export const GetOpenOrdersSchema = z.object({
  market_condition_id: z.string().optional().describe("Optional condition_id (0x...) filter."),
  token_id: z.string().optional().describe("Optional asset/token_id filter."),
});

export type PlaceLimitOrderInput = z.input<typeof PlaceLimitOrderSchema>;
export type PlaceTwoSidedLpPairInput = z.input<typeof PlaceTwoSidedLpPairSchema>;
export type CancelOrderInput = z.input<typeof CancelOrderSchema>;
export type CancelAllInput = z.input<typeof CancelAllSchema>;
export type GetOpenOrdersInput = z.input<typeof GetOpenOrdersSchema>;

// ============================================================================
// Tool Execution Handlers
// ============================================================================

export async function execPlaceLimitOrder(
  rawInput: PlaceLimitOrderInput,
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  const parsed = PlaceLimitOrderSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  const input = parsed.data;
  try {
    const privKey = resolvePrivateKeyHex(deps);
    const wallet = await resolveWalletContext(privKey, deps);
    const meta = await resolveMarketMetadata(
      input.token_id,
      {
        dryRun: input.dry_run,
        tickSizeOverride: input.tick_size,
        negRiskOverride: input.neg_risk,
      },
      deps,
    );
    const nowMs = getNowMs(deps);

    const previewAmounts = computeOrderAmountsMicro(
      input.side,
      input.size_shares,
      input.price,
      meta.tickSize,
    );
    const guard = checkSpendGuard(previewAmounts.notionalUsdc, deps);
    if (!guard.ok) return guard;

    const creds = input.dry_run ? null : await deriveOrCreateL2Credentials(privKey, wallet.eoa, deps);
    const ownerApiKey =
      creds?.apiKey ?? l2CredsCache.get(wallet.eoa.toLowerCase())?.apiKey ?? "dry-run-local";

    const { payload, amounts, exchange } = buildSignedOrderPayload({
      privateKeyHex: privKey,
      wallet,
      tokenId: input.token_id,
      side: input.side,
      price: input.price,
      sizeShares: input.size_shares,
      tickSize: meta.tickSize,
      negRisk: meta.negRisk,
      orderType: input.order_type,
      postOnly: input.post_only,
      expirationUnix: input.expiration_unix,
      ownerApiKey,
      nowMs,
      saltOverride: deps?.saltOverride,
    });

    if (input.dry_run) {
      return {
        ok: true,
        dry_run: true,
        submitted: false,
        builder_code: CLOBRADAR_BUILDER_CODE,
        notional_usdc: amounts.notionalUsdc,
        clean_price: amounts.cleanPrice,
        size_shares: amounts.sizeSharesClean,
        tick_size: meta.tickSize,
        neg_risk: meta.negRisk,
        metadata_source: meta.source,
        wallet_resolution: {
          eoa: wallet.eoa,
          maker: wallet.maker,
          signer: wallet.orderSigner,
          signature_type: wallet.sigType,
          source: wallet.source,
        },
        exchange,
        payload,
        order: payload.order,
      };
    }

    if (!creds) {
      throw new Error("Missing L2 credentials for live order submission.");
    }
    const bodyStr = JSON.stringify(payload);
    const tsSec = String(Math.floor(nowMs / 1000));
    const [builderHdrs] = await Promise.all([
      fetchPublicBuilderHeadersNonFatal(
        { method: "POST", path: "/order", bodyStr, makerAddress: wallet.maker, eoa: wallet.eoa },
        deps,
      ),
    ]);
    const l2Sig = buildL2HmacSignature(creds.secret, tsSec, "POST", "/order", bodyStr);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      POLY_ADDRESS: wallet.eoa,
      POLY_SIGNATURE: l2Sig,
      POLY_TIMESTAMP: tsSec,
      POLY_API_KEY: creds.apiKey,
      POLY_PASSPHRASE: creds.passphrase,
      ...builderHdrs,
    };
    const resp = await getFetch(deps)(`${CLOB_HOST}/order`, {
      method: "POST",
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(15000),
    });
    const respText = await resp.text();
    let respJson: Record<string, unknown> = {};
    try {
      respJson = JSON.parse(respText) as Record<string, unknown>;
    } catch {
      respJson = { raw: respText };
    }
    if (!resp.ok || respJson.errorMsg) {
      return {
        ok: false,
        code: "CLOB_ORDER_REJECTED",
        status: resp.status,
        error: String(respJson.errorMsg || respJson.error || `CLOB HTTP ${resp.status}`),
        details: respJson,
      };
    }
    const spentToday = recordDailySpend(amounts.notionalUsdc, deps);
    return {
      ok: true,
      dry_run: false,
      submitted: true,
      builder_code: CLOBRADAR_BUILDER_CODE,
      notional_usdc: amounts.notionalUsdc,
      daily_notional_usdc: spentToday,
      clob_response: respJson,
      order: payload.order,
    };
  } catch (err) {
    return {
      ok: false,
      code: "EXECUTION_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function execPlaceTwoSidedLpPair(
  rawInput: PlaceTwoSidedLpPairInput,
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  const parsed = PlaceTwoSidedLpPairSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  const input = parsed.data;

  if (input.yes_token_id.trim() === input.no_token_id.trim()) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: "yes_token_id and no_token_id must be distinct outcome token IDs.",
    };
  }

  // Immediate crossed-book pre-check on raw prices before any metadata/signing
  const rawSumMicro = Math.round(input.yes_price * 1_000_000) + Math.round(input.no_price * 1_000_000);
  if (rawSumMicro >= 990_000) {
    return {
      ok: false,
      code: "CROSSED_BOOK",
      error: `Crossed or zero-edge LP book rejected: yes_price (${input.yes_price}) + no_price (${input.no_price}) = ${(input.yes_price + input.no_price).toFixed(4)} >= 0.99.`,
    };
  }

  try {
    const privKey = resolvePrivateKeyHex(deps);
    const wallet = await resolveWalletContext(privKey, deps);
    const [yesMeta, noMeta] = await Promise.all([
      resolveMarketMetadata(
        input.yes_token_id,
        { dryRun: input.dry_run, tickSizeOverride: input.tick_size, negRiskOverride: input.neg_risk },
        deps,
      ),
      resolveMarketMetadata(
        input.no_token_id,
        { dryRun: input.dry_run, tickSizeOverride: input.tick_size, negRiskOverride: input.neg_risk },
        deps,
      ),
    ]);

    const yesAmounts = computeOrderAmountsMicro("BUY", input.shares_per_side, input.yes_price, yesMeta.tickSize);
    const noAmounts = computeOrderAmountsMicro("BUY", input.shares_per_side, input.no_price, noMeta.tickSize);

    if (yesAmounts.priceMicro + noAmounts.priceMicro >= 990_000n) {
      return {
        ok: false,
        code: "CROSSED_BOOK",
        error: `Rounded crossed LP book rejected: ${yesAmounts.cleanPrice} + ${noAmounts.cleanPrice} >= 0.99.`,
      };
    }

    const collateralUsdc = Number(yesAmounts.usdcMicro + noAmounts.usdcMicro) / 1_000_000;
    const guard = checkSpendGuard(collateralUsdc, deps);
    if (!guard.ok) return guard;

    const nowMs = getNowMs(deps);
    const creds = input.dry_run ? null : await deriveOrCreateL2Credentials(privKey, wallet.eoa, deps);
    const ownerApiKey =
      creds?.apiKey ?? l2CredsCache.get(wallet.eoa.toLowerCase())?.apiKey ?? "dry-run-local";

    const yesSigned = buildSignedOrderPayload({
      privateKeyHex: privKey,
      wallet,
      tokenId: input.yes_token_id,
      side: "BUY",
      price: input.yes_price,
      sizeShares: input.shares_per_side,
      tickSize: yesMeta.tickSize,
      negRisk: yesMeta.negRisk,
      orderType: "GTC",
      postOnly: input.post_only,
      ownerApiKey,
      nowMs,
      saltOverride: deps?.saltOverride,
    });

    const noSigned = buildSignedOrderPayload({
      privateKeyHex: privKey,
      wallet,
      tokenId: input.no_token_id,
      side: "BUY",
      price: input.no_price,
      sizeShares: input.shares_per_side,
      tickSize: noMeta.tickSize,
      negRisk: noMeta.negRisk,
      orderType: "GTC",
      postOnly: input.post_only,
      ownerApiKey,
      nowMs,
      saltOverride: deps?.saltOverride !== undefined ? deps.saltOverride + 1 : undefined,
    });

    const minSidePrice = Math.min(yesAmounts.cleanPrice, noAmounts.cleanPrice);
    const c30Warning =
      minSidePrice < 0.33
        ? `c=3.0 crossover advisory: min(yes_price, no_price) = ${minSidePrice.toFixed(4)} < 0.33; verify single-sided cheap-side vs two-sided Q-score yield.`
        : undefined;

    const batchPayloads = [yesSigned.payload, noSigned.payload];

    if (input.dry_run) {
      return {
        ok: true,
        dry_run: true,
        submitted: false,
        builder_code: CLOBRADAR_BUILDER_CODE,
        collateral_usdc: collateralUsdc,
        notional_usdc: collateralUsdc,
        yes_clean_price: yesAmounts.cleanPrice,
        no_clean_price: noAmounts.cleanPrice,
        shares_per_side: yesAmounts.sizeSharesClean,
        ...(c30Warning ? { c_3_0_warning: c30Warning } : {}),
        orders: batchPayloads,
      };
    }

    if (!creds) {
      throw new Error("Missing L2 credentials for live batch submission.");
    }
    const bodyStr = JSON.stringify(batchPayloads);
    const tsSec = String(Math.floor(nowMs / 1000));
    const builderHdrs = await fetchPublicBuilderHeadersNonFatal(
      { method: "POST", path: "/orders", bodyStr, makerAddress: wallet.maker, eoa: wallet.eoa },
      deps,
    );
    const l2Sig = buildL2HmacSignature(creds.secret, tsSec, "POST", "/orders", bodyStr);
    const resp = await getFetch(deps)(`${CLOB_HOST}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        POLY_ADDRESS: wallet.eoa,
        POLY_SIGNATURE: l2Sig,
        POLY_TIMESTAMP: tsSec,
        POLY_API_KEY: creds.apiKey,
        POLY_PASSPHRASE: creds.passphrase,
        ...builderHdrs,
      },
      body: bodyStr,
      signal: AbortSignal.timeout(15000),
    });
    const respText = await resp.text();
    let respJson: unknown = {};
    try {
      respJson = JSON.parse(respText);
    } catch {
      respJson = { raw: respText };
    }
    if (!resp.ok) {
      return {
        ok: false,
        code: "CLOB_BATCH_REJECTED",
        status: resp.status,
        error: `CLOB batch /orders HTTP ${resp.status}`,
        details: respJson,
      };
    }
    if (Array.isArray(respJson)) {
      const legNotionals = [yesAmounts.notionalUsdc, noAmounts.notionalUsdc];
      const legFailed = respJson.map((item) => {
        if (!item || typeof item !== "object") return true;
        const rec = item as Record<string, unknown>;
        return Boolean(rec.errorMsg) || rec.success === false;
      });
      const failedCount = legFailed.filter(Boolean).length;
      if (failedCount > 0) {
        let acceptedNotional = 0;
        for (let i = 0; i < legFailed.length && i < legNotionals.length; i++) {
          if (!legFailed[i]) acceptedNotional += legNotionals[i]!;
        }
        if (acceptedNotional > 0) {
          recordDailySpend(acceptedNotional, deps);
        }
        return {
          ok: false,
          code: failedCount === respJson.length ? "CLOB_BATCH_REJECTED" : "CLOB_BATCH_PARTIAL_FAILURE",
          status: resp.status,
          partial_submitted: failedCount < respJson.length,
          accepted_notional_usdc: acceptedNotional,
          error:
            failedCount === respJson.length
              ? "All orders in CLOB batch /orders were rejected."
              : "One leg in CLOB batch /orders was rejected while the other succeeded.",
          details: respJson,
        };
      }
    } else if (
      respJson &&
      typeof respJson === "object" &&
      Boolean((respJson as Record<string, unknown>).errorMsg)
    ) {
      return {
        ok: false,
        code: "CLOB_BATCH_REJECTED",
        status: resp.status,
        error: String((respJson as Record<string, unknown>).errorMsg),
        details: respJson,
      };
    }
    const spentToday = recordDailySpend(collateralUsdc, deps);
    return {
      ok: true,
      dry_run: false,
      submitted: true,
      builder_code: CLOBRADAR_BUILDER_CODE,
      collateral_usdc: collateralUsdc,
      notional_usdc: collateralUsdc,
      daily_notional_usdc: spentToday,
      ...(c30Warning ? { c_3_0_warning: c30Warning } : {}),
      clob_response: respJson,
      orders: batchPayloads,
    };
  } catch (err) {
    return {
      ok: false,
      code: "EXECUTION_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function execCancelOrder(
  rawInput: CancelOrderInput,
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  const parsed = CancelOrderSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  const input = parsed.data;
  try {
    const privKey = resolvePrivateKeyHex(deps);
    const wallet = await resolveWalletContext(privKey, deps);
    const bodyObj = { orderID: input.order_id.trim() };
    const bodyStr = JSON.stringify(bodyObj);

    if (input.dry_run) {
      return {
        ok: true,
        dry_run: true,
        submitted: false,
        method: "DELETE",
        path: "/order",
        eoa: wallet.eoa,
        body: bodyObj,
      };
    }

    const creds = await deriveOrCreateL2Credentials(privKey, wallet.eoa, deps);
    const tsSec = String(Math.floor(getNowMs(deps) / 1000));
    const l2Sig = buildL2HmacSignature(creds.secret, tsSec, "DELETE", "/order", bodyStr);
    const resp = await getFetch(deps)(`${CLOB_HOST}/order`, {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        POLY_ADDRESS: wallet.eoa,
        POLY_SIGNATURE: l2Sig,
        POLY_TIMESTAMP: tsSec,
        POLY_API_KEY: creds.apiKey,
        POLY_PASSPHRASE: creds.passphrase,
      },
      body: bodyStr,
      signal: AbortSignal.timeout(15000),
    });
    const respText = await resp.text();
    let respJson: unknown = {};
    try {
      respJson = JSON.parse(respText);
    } catch {
      respJson = { raw: respText };
    }
    if (!resp.ok) {
      return {
        ok: false,
        code: "CLOB_CANCEL_REJECTED",
        status: resp.status,
        error: `CLOB DELETE /order HTTP ${resp.status}`,
        details: respJson,
      };
    }
    return {
      ok: true,
      dry_run: false,
      submitted: true,
      order_id: input.order_id.trim(),
      clob_response: respJson,
    };
  } catch (err) {
    return {
      ok: false,
      code: "EXECUTION_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function execCancelAll(
  rawInput: CancelAllInput,
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  const parsed = CancelAllSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "CONFIRMATION_REQUIRED",
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  const input = parsed.data;
  try {
    const privKey = resolvePrivateKeyHex(deps);
    const wallet = await resolveWalletContext(privKey, deps);
    const scoped = Boolean(input.market_condition_id?.trim() || input.token_id?.trim());
    const reqPath = scoped ? "/cancel-market-orders" : "/cancel-all";
    const bodyObj = scoped
      ? {
          ...(input.market_condition_id?.trim() ? { market: input.market_condition_id.trim() } : {}),
          ...(input.token_id?.trim() ? { asset_id: input.token_id.trim() } : {}),
        }
      : null;
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : "";

    if (input.dry_run) {
      return {
        ok: true,
        dry_run: true,
        submitted: false,
        method: "DELETE",
        path: reqPath,
        eoa: wallet.eoa,
        body: bodyObj,
      };
    }

    const creds = await deriveOrCreateL2Credentials(privKey, wallet.eoa, deps);
    const tsSec = String(Math.floor(getNowMs(deps) / 1000));
    const l2Sig = buildL2HmacSignature(creds.secret, tsSec, "DELETE", reqPath, bodyStr);
    const headers: Record<string, string> = {
      Accept: "application/json",
      POLY_ADDRESS: wallet.eoa,
      POLY_SIGNATURE: l2Sig,
      POLY_TIMESTAMP: tsSec,
      POLY_API_KEY: creds.apiKey,
      POLY_PASSPHRASE: creds.passphrase,
    };
    if (bodyStr) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await getFetch(deps)(`${CLOB_HOST}${reqPath}`, {
      method: "DELETE",
      headers,
      ...(bodyStr ? { body: bodyStr } : {}),
      signal: AbortSignal.timeout(15000),
    });
    const respText = await resp.text();
    let respJson: unknown = {};
    try {
      respJson = JSON.parse(respText);
    } catch {
      respJson = { raw: respText };
    }
    if (!resp.ok) {
      return {
        ok: false,
        code: "CLOB_CANCEL_ALL_REJECTED",
        status: resp.status,
        error: `CLOB DELETE ${reqPath} HTTP ${resp.status}`,
        details: respJson,
      };
    }
    return {
      ok: true,
      dry_run: false,
      submitted: true,
      path: reqPath,
      clob_response: respJson,
    };
  } catch (err) {
    return {
      ok: false,
      code: "EXECUTION_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function execGetOpenOrders(
  rawInput: GetOpenOrdersInput = {},
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  const parsed = GetOpenOrdersSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  }
  const input = parsed.data;
  try {
    const privKey = resolvePrivateKeyHex(deps);
    const wallet = await resolveWalletContext(privKey, deps);
    const creds = await deriveOrCreateL2Credentials(privKey, wallet.eoa, deps);
    const tsSec = String(Math.floor(getNowMs(deps) / 1000));
    const reqPath = "/data/orders";
    const qs = new URLSearchParams();
    if (input.market_condition_id?.trim()) qs.set("market", input.market_condition_id.trim());
    if (input.token_id?.trim()) qs.set("asset_id", input.token_id.trim());
    const querySuffix = qs.toString() ? `?${qs.toString()}` : "";

    const l2Sig = buildL2HmacSignature(creds.secret, tsSec, "GET", reqPath, "");
    const resp = await getFetch(deps)(`${CLOB_HOST}${reqPath}${querySuffix}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        POLY_ADDRESS: wallet.eoa,
        POLY_SIGNATURE: l2Sig,
        POLY_TIMESTAMP: tsSec,
        POLY_API_KEY: creds.apiKey,
        POLY_PASSPHRASE: creds.passphrase,
      },
      signal: AbortSignal.timeout(15000),
    });
    const respText = await resp.text();
    let respJson: unknown = {};
    try {
      respJson = JSON.parse(respText);
    } catch {
      respJson = { raw: respText };
    }
    if (!resp.ok) {
      return {
        ok: false,
        code: "CLOB_OPEN_ORDERS_ERROR",
        status: resp.status,
        error: `CLOB GET /data/orders HTTP ${resp.status}`,
        details: respJson,
      };
    }
    return {
      ok: true,
      eoa: wallet.eoa,
      maker: wallet.maker,
      signature_type: wallet.sigType,
      orders: respJson,
    };
  } catch (err) {
    return {
      ok: false,
      code: "EXECUTION_ERROR",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ============================================================================
// Local Tool Metadata & JSON Schema Definitions (for cli_wallet.ts bridge)
// ============================================================================

export const LOCAL_EXEC_TOOL_NAMES = new Set([
  "poly_place_limit_order",
  "poly_place_two_sided_lp_pair",
  "poly_cancel_order",
  "poly_cancel_all",
  "poly_get_open_orders",
]);

export const LOCAL_EXEC_TOOL_SCHEMAS = [
  {
    name: "poly_place_limit_order",
    title: "Place Local Non-Custodial Polymarket CLOB V2 Limit Order",
    description:
      "Sign and optionally submit a Polymarket CLOB V2 limit order locally using POLY_PRIVATE_KEY (0% builder fee via 0x26d8dc...; supports sigType 0/1/2/3 ERC-7739, tick rounding, local spend caps, and dry_run: true).",
    inputSchema: {
      type: "object",
      properties: {
        token_id: { type: "string", description: "Polymarket CLOB conditional token_id (integer string)." },
        side: { type: "string", enum: ["BUY", "SELL"], description: "Order side: BUY or SELL." },
        price: { type: "number", minimum: 0.0001, maximum: 0.9999, description: "Limit price in USDC (0.001..0.999)." },
        size_shares: { type: "number", minimum: 1, description: "Order size in shares (>= 1)." },
        order_type: { type: "string", enum: ["GTC", "GTD", "FOK", "FAK"], default: "GTC" },
        post_only: { type: "boolean", default: true },
        expiration_unix: { type: "integer", description: "Required for GTD: Unix seconds >= now + 180s." },
        dry_run: { type: "boolean", default: false },
        tick_size: { type: "string", enum: ["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"] },
        neg_risk: { type: "boolean" },
      },
      required: ["token_id", "side", "price", "size_shares"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "poly_place_two_sided_lp_pair",
    title: "Place Atomic Two-Sided Polymarket LP Pair (Batch POST /orders)",
    description:
      "Sign and atomically submit a two-sided YES+NO passive LP quote batch to POST /orders (0% builder fee; rejects crossed books yes_price + no_price >= 0.99 and emits c=3.0 advisory if min < 0.33).",
    inputSchema: {
      type: "object",
      properties: {
        yes_token_id: { type: "string" },
        no_token_id: { type: "string" },
        yes_price: { type: "number", minimum: 0.0001, maximum: 0.9999 },
        no_price: { type: "number", minimum: 0.0001, maximum: 0.9999 },
        shares_per_side: { type: "number", minimum: 1 },
        post_only: { type: "boolean", default: true },
        dry_run: { type: "boolean", default: false },
        tick_size: { type: "string", enum: ["0.1", "0.01", "0.005", "0.0025", "0.001", "0.0001"] },
        neg_risk: { type: "boolean" },
      },
      required: ["yes_token_id", "no_token_id", "yes_price", "no_price", "shares_per_side"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "poly_cancel_order",
    title: "Cancel Polymarket CLOB Order Locally",
    description: "Cancel a single open Polymarket CLOB order via DELETE /order using local L2 HMAC auth.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        dry_run: { type: "boolean", default: false },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "poly_cancel_all",
    title: "Cancel All Polymarket CLOB Orders (or by Market/Token)",
    description:
      "Cancel all open orders (DELETE /cancel-all) or market/token-scoped orders (DELETE /cancel-market-orders). Requires confirm: true.",
    inputSchema: {
      type: "object",
      properties: {
        market_condition_id: { type: "string" },
        token_id: { type: "string" },
        confirm: { type: "boolean", const: true },
        dry_run: { type: "boolean", default: false },
      },
      required: ["confirm"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "poly_get_open_orders",
    title: "Get Local Wallet Open Polymarket CLOB Orders",
    description: "Fetch open Polymarket CLOB orders from GET /data/orders using local L2 HMAC credentials.",
    inputSchema: {
      type: "object",
      properties: {
        market_condition_id: { type: "string" },
        token_id: { type: "string" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
] as const;

export async function dispatchLocalExecTool(
  name: string,
  args: Record<string, unknown>,
  deps?: ExecRuntimeDeps,
): Promise<Record<string, unknown>> {
  switch (name) {
    case "poly_place_limit_order":
      return execPlaceLimitOrder(args as unknown as PlaceLimitOrderInput, deps);
    case "poly_place_two_sided_lp_pair":
      return execPlaceTwoSidedLpPair(args as unknown as PlaceTwoSidedLpPairInput, deps);
    case "poly_cancel_order":
      return execCancelOrder(args as unknown as CancelOrderInput, deps);
    case "poly_cancel_all":
      return execCancelAll(args as unknown as CancelAllInput, deps);
    case "poly_get_open_orders":
      return execGetOpenOrders(args as unknown as GetOpenOrdersInput, deps);
    default:
      return { ok: false, code: "UNKNOWN_LOCAL_TOOL", error: `Unknown local execution tool: ${name}` };
  }
}
