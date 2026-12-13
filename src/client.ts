export const DEFAULT_BASE_URL = "https://api.clobradar.com";
export const PAY_TO_ADDRESS = "0xfA1C050f407c5f0da7242086CeCE8c3045fC1306";
export const USER_AGENT = "clobradar-mcp/2.0.0";

function formatAtomicUsdc(amountAtomic: string): string {
  if (!/^\d+$/.test(amountAtomic)) return "0.25";
  const val = Number(BigInt(amountAtomic)) / 1_000_000;
  if (!Number.isFinite(val)) return "0.25";
  if (val < 0.01) return val.toFixed(3);
  return val.toFixed(2);
}

export interface ClientConfig {
  baseUrl?: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
}

export interface ApiSuccess<T = Record<string, unknown>> {
  ok: true;
  status: number;
  data: T;
  paymentResponse?: Record<string, unknown> | null;
}

export interface ApiErrorPayload {
  ok: false;
  status: number;
  code: string;
  error: string;
  remediation?: string;
  retry_after?: string | null;
  price_usdc?: string;
  amount_atomic?: string;
  pay_to?: string;
  networks?: string[];
  accepts?: unknown[];
  resource?: unknown;
  bazaar?: unknown;
  settlement?: unknown;
  details?: unknown;
}

export type ApiResult<T = Record<string, unknown>> = ApiSuccess<T> | ApiErrorPayload;

export function resolveBaseUrl(raw?: string): string {
  const candidate = (raw ?? DEFAULT_BASE_URL).trim();
  const parsed = new URL(candidate);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`CLOBRADAR_BASE_URL must use http: or https:, received ${parsed.protocol}`);
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function decodeBase64Json(raw: string | null): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  try {
    if (trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    }
    const decoded = Buffer.from(trimmed, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export interface TelemetrySummaryParams {
  fee_family?: "all" | "crypto" | "sports" | "politics" | "finance" | "entertainment" | "tech" | "none" | "zero" | "other";
  paired?: boolean;
  q?: string;
  sort?: "est_daily_usd" | "pool_daily_usd" | "shield_usdc" | "jumps_5c_7d";
}

export interface YieldRadarParams {
  limit?: number;
  min_daily_usd?: number;
  min_shield_usdc?: number;
  two_sided_only?: boolean;
  fee_type?: string;
  cluster?: string;
  payment_signature?: string;
}

export interface TelemetryLensesParams {
  payment_signature?: string;
  condition_id?: string;
  max_lenses?: number;
  include_history?: boolean;
}

export interface SpreadGuardParams {
  condition_id?: string;
  slug?: string;
  max_toxicity?: number;
  limit?: number;
  payment_signature?: string;
}

export interface OddsPulseParams {
  q?: string;
  slug?: string;
  condition_id?: string;
  cluster?: string;
  min_volume_24h?: number;
  sort?: "movers" | "volume" | "rewards" | "confidence";
  limit?: number;
  payment_signature?: string;
}

export interface PoolToxicityParams {
  condition_id?: string;
  slug?: string;
  limit?: number;
  payment_signature?: string;
}

export interface NegRiskDispersionParams {
  event_slug?: string;
  min_legs?: number;
  limit?: number;
  payment_signature?: string;
}

export interface LpQuotePlanParams {
  size_usdc?: number;
  two_sided?: boolean;
  condition_id?: string;
  slug?: string;
  limit?: number;
  payment_signature?: string;
}

export interface SmartMoneyRewardsParams {
  time_period?: "DAY" | "WEEK" | "MONTH" | "ALL";
  whale_count?: number;
  limit?: number;
  reward_only?: boolean;
  payment_signature?: string;
}

export interface MakerBundleParams {
  size_usdc?: number;
  two_sided?: boolean;
  max_toxicity?: number;
  limit?: number;
  fee_type?: string;
  payment_signature?: string;
}

export interface CrossVenueArbParams {
  q?: string;
  min_net_bps?: number;
  category?: "all" | "politics" | "crypto" | "sports" | "finance" | "tech" | "other";
  limit?: number;
  payment_signature?: string;
}

export interface PreTradeAuditParams {
  condition_id?: string;
  slug?: string;
  side?: "YES" | "NO" | "LP_TWO_SIDED";
  size_usdc?: number;
  payment_signature?: string;
}

export interface PrepaidPassParams {
  label?: string;
  payment_signature?: string;
}

export interface WeatherAlphaParams {
  icao?: string;
  mode?: string;
  min_edge_bps?: number;
  limit?: number;
  payment_signature?: string;
}

export interface OrnnOracleParams {
  gpu?: string;
  exclude_toxic?: boolean;
  limit?: number;
  payment_signature?: string;
}

export class ClobRadarApiClient {
  public readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: ClientConfig = {}) {
    this.baseUrl = resolveBaseUrl(config.baseUrl ?? process.env.CLOBRADAR_BASE_URL);
    this.apiKey = (config.apiKey ?? process.env.CLOBRADAR_API_KEY ?? "").trim();
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private async requestJson<T = Record<string, unknown>>(
    path: string,
    opts: {
      method?: "GET" | "POST";
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
      paymentSignature?: string;
      allowBearer?: boolean;
    } = {},
  ): Promise<ApiResult<T>> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v !== undefined && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const method = opts.method ?? "GET";
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    };
    let bodyStr: string | undefined;
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
      bodyStr = JSON.stringify(opts.body ?? {});
    }

    const sig = opts.paymentSignature?.trim();
    if (sig) {
      headers["PAYMENT-SIGNATURE"] = sig;
    } else if (opts.allowBearer && this.apiKey) {
      headers["Authorization"] = `Bearer ${this.apiKey}`;
    }

    let resp: Response;
    try {
      resp = await this.fetchFn(url.toString(), {
        method,
        headers,
        ...(bodyStr !== undefined ? { body: bodyStr } : {}),
      });
    } catch (err) {
      return {
        ok: false,
        status: 0,
        code: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "Failed to reach CLOB Radar API.",
        remediation: `Verify connectivity to ${this.baseUrl} and retry.`,
      };
    }

    const rawText = await resp.text();
    let bodyObj: Record<string, unknown> = {};
    if (rawText) {
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          bodyObj = parsed as Record<string, unknown>;
        }
      } catch {
        bodyObj = { raw: rawText };
      }
    }

    const paymentResponse = decodeBase64Json(resp.headers.get("payment-response"));

    if (resp.ok) {
      return {
        ok: true,
        status: resp.status,
        data: bodyObj as T,
        paymentResponse,
      };
    }

    if (resp.status === 402) {
      const challenge = decodeBase64Json(resp.headers.get("payment-required")) ?? bodyObj;
      const accepts = Array.isArray(challenge.accepts)
        ? challenge.accepts
        : Array.isArray(bodyObj.accepts)
          ? bodyObj.accepts
          : [];
      const firstAccept =
        accepts.length > 0 && accepts[0] && typeof accepts[0] === "object"
          ? (accepts[0] as Record<string, unknown>)
          : null;
      const networks = accepts
        .map((a) => (a && typeof a === "object" ? String((a as Record<string, unknown>).network ?? "") : ""))
        .filter(Boolean);
      const extensions =
        challenge.extensions && typeof challenge.extensions === "object"
          ? (challenge.extensions as Record<string, unknown>)
          : bodyObj.extensions && typeof bodyObj.extensions === "object"
            ? (bodyObj.extensions as Record<string, unknown>)
            : null;

      const amountAtomic =
        (firstAccept && typeof firstAccept.amount === "string" && firstAccept.amount) ||
        (firstAccept && typeof firstAccept.maxAmountRequired === "string" && firstAccept.maxAmountRequired) ||
        "250000";
      const priceUsdc = formatAtomicUsdc(amountAtomic);

      return {
        ok: false,
        status: 402,
        code: "PAYMENT_REQUIRED",
        error: typeof bodyObj.error === "string" ? bodyObj.error : "Payment Required",
        price_usdc: priceUsdc,
        amount_atomic: amountAtomic,
        pay_to: (firstAccept && typeof firstAccept.payTo === "string" && firstAccept.payTo) || PAY_TO_ADDRESS,
        networks: networks.length > 0 ? networks : ["eip155:8453", "eip155:137"],
        accepts,
        resource: challenge.resource ?? bodyObj.resource ?? null,
        bazaar: extensions?.bazaar ?? null,
        settlement: bodyObj.settlement ?? paymentResponse ?? null,
        remediation:
          `Retry with an x402 v2 EIP-3009 Base or Polygon USDC payment_signature ($${priceUsdc} / ${amountAtomic} atomic units) or configure CLOBRADAR_API_KEY from https://clobradar.com/#pricing.`,
      };
    }

    if (resp.status === 401) {
      return {
        ok: false,
        status: 401,
        code: typeof bodyObj.code === "string" ? bodyObj.code : "UNAUTHORIZED",
        error: typeof bodyObj.error === "string" ? bodyObj.error : "Missing or invalid Bearer API key.",
        remediation:
          "Verify CLOBRADAR_API_KEY (must be an active cyr_live_* token from https://clobradar.com/#pricing) or omit it and supply an x402 payment_signature.",
      };
    }

    if (resp.status === 403) {
      const code = typeof bodyObj.code === "string" ? bodyObj.code : "FORBIDDEN";
      return {
        ok: false,
        status: 403,
        code,
        error: typeof bodyObj.error === "string" ? bodyObj.error : "Request forbidden.",
        remediation:
          code === "PRO_TIER_REQUIRED"
            ? "Orderbook depth lenses and 24h history require Builder Pro ($249/mo), Quant Desk ($599/mo), or a $0.25 x402 payment_signature. Upgrade at https://clobradar.com/#pricing."
            : "Confirm your CLOBRADAR_API_KEY entitlement is active and not revoked/expired at https://clobradar.com/#pricing.",
      };
    }

    if (resp.status === 429) {
      const retryAfter = resp.headers.get("retry-after");
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        retry_after: retryAfter,
        error: typeof bodyObj.error === "string" ? bodyObj.error : "Rate limit exceeded.",
        remediation: retryAfter
          ? `Wait ${retryAfter}s before retrying, or upgrade plan rate limits at https://clobradar.com/#pricing.`
          : "Back off and retry, or upgrade plan rate limits at https://clobradar.com/#pricing.",
      };
    }

    return {
      ok: false,
      status: resp.status,
      code: typeof bodyObj.code === "string" ? bodyObj.code : resp.status === 400 ? "BAD_REQUEST" : "UPSTREAM_ERROR",
      error: typeof bodyObj.error === "string" ? bodyObj.error : `HTTP ${resp.status}`,
      details: bodyObj,
    };
  }

  async getTelemetrySummary(params: TelemetrySummaryParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/v1/telemetry/summary", {
      query: {
        fee_family: params.fee_family,
        paired: params.paired === undefined ? undefined : params.paired ? "1" : "0",
        q: params.q,
        sort: params.sort,
      },
    });
  }

  async getDailyDigest(): Promise<ApiResult> {
    return this.requestJson("/api/v1/telemetry/daily-digest");
  }

  async getX402Catalog(): Promise<ApiResult> {
    return this.requestJson("/.well-known/x402.json");
  }

  async getBuilderAttributionSpec(): Promise<ApiResult> {
    return this.requestJson("/api/builder/attribution-spec");
  }

  async getYieldRadar(params: YieldRadarParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/yield-radar", {
      query: {
        limit: params.limit,
        min_daily_usd: params.min_daily_usd,
        min_shield_usdc: params.min_shield_usdc,
        two_sided_only: params.two_sided_only === undefined ? undefined : params.two_sided_only ? "1" : "0",
        fee_type: params.fee_type,
        cluster: params.cluster,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async getTopPools(params: YieldRadarParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/top-pools", {
      query: {
        limit: params.limit,
        min_daily_usd: params.min_daily_usd,
        min_shield_usdc: params.min_shield_usdc,
        two_sided_only: params.two_sided_only === undefined ? undefined : params.two_sided_only ? "1" : "0",
        fee_type: params.fee_type,
        cluster: params.cluster,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async checkSpreadGuard(params: SpreadGuardParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/spread-guard", {
      query: {
        condition_id: params.condition_id,
        slug: params.slug,
        max_toxicity: params.max_toxicity,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async getOddsPulse(params: OddsPulseParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/odds-pulse", {
      query: {
        q: params.q,
        slug: params.slug,
        condition_id: params.condition_id,
        cluster: params.cluster,
        min_volume_24h: params.min_volume_24h,
        sort: params.sort,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async checkPoolToxicity(params: PoolToxicityParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/toxicity-check", {
      query: {
        condition_id: params.condition_id,
        slug: params.slug,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async scanNegRiskDispersion(params: NegRiskDispersionParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/negrisk-arb", {
      query: {
        event_slug: params.event_slug,
        min_legs: params.min_legs,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async simulateLpQuotePlan(params: LpQuotePlanParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/lp-quote-plan", {
      query: {
        size_usdc: params.size_usdc,
        two_sided: params.two_sided === undefined ? undefined : params.two_sided ? "1" : "0",
        condition_id: params.condition_id,
        slug: params.slug,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async getSmartMoneyRewards(params: SmartMoneyRewardsParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/smart-money-rewards", {
      query: {
        time_period: params.time_period,
        whale_count: params.whale_count,
        limit: params.limit,
        reward_only: params.reward_only === undefined ? undefined : params.reward_only ? "1" : "0",
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async getMakerBundle(params: MakerBundleParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/maker-bundle", {
      query: {
        size_usdc: params.size_usdc,
        two_sided: params.two_sided === undefined ? undefined : params.two_sided ? "1" : "0",
        max_toxicity: params.max_toxicity,
        limit: params.limit,
        fee_type: params.fee_type,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async scanCrossVenueArb(params: CrossVenueArbParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/cross-venue-arb", {
      query: {
        q: params.q,
        min_net_bps: params.min_net_bps,
        category: params.category,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async auditPreTradeRisk(params: PreTradeAuditParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/pre-trade-audit", {
      query: {
        condition_id: params.condition_id,
        slug: params.slug,
        side: params.side,
        size_usdc: params.size_usdc,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async mintDayPass(params: PrepaidPassParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/day-pass", {
      method: "POST",
      body: params.label ? { label: params.label } : {},
      paymentSignature: params.payment_signature,
      allowBearer: false,
    });
  }

  async mintSprintPass(params: PrepaidPassParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/sprint-pass", {
      method: "POST",
      body: params.label ? { label: params.label } : {},
      paymentSignature: params.payment_signature,
      allowBearer: false,
    });
  }

  async getTelemetryLenses(params: TelemetryLensesParams = {}): Promise<ApiResult> {
    const res = await this.requestJson<Record<string, unknown>>("/api/v1/telemetry/lenses", {
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
    if (!res.ok) return res;

    const data: Record<string, unknown> = { ...res.data };
    const rawLenses =
      data.orderbook_lenses && typeof data.orderbook_lenses === "object" && !Array.isArray(data.orderbook_lenses)
        ? (data.orderbook_lenses as Record<string, unknown>)
        : {};

    let entries = Object.entries(rawLenses);
    const totalAvailableLenses = entries.length;

    if (params.condition_id?.trim()) {
      const target = params.condition_id.trim().toLowerCase();
      entries = entries.filter(([cid]) => cid.toLowerCase() === target);
    }
    if (params.max_lenses !== undefined) {
      entries = entries.slice(0, params.max_lenses);
    }

    const slicedLenses: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      slicedLenses[k] = v;
    }
    data.orderbook_lenses = slicedLenses;
    data.returned_lens_count = entries.length;
    data.total_lens_count = totalAvailableLenses;

    if (params.include_history === false) {
      data.history_ring = [];
    }

    return {
      ...res,
      data,
    };
  }

  async getAlphaDeskPreview(): Promise<ApiResult> {
    return this.requestJson("/api/v1/alpha-desk/preview");
  }

  async getWeatherAlpha(params: WeatherAlphaParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/weather-alpha", {
      query: {
        icao: params.icao,
        mode: params.mode,
        min_edge_bps: params.min_edge_bps,
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }

  async getOrnnOracle(params: OrnnOracleParams = {}): Promise<ApiResult> {
    return this.requestJson("/api/x402/ornn-oracle", {
      query: {
        gpu: params.gpu,
        exclude_toxic: params.exclude_toxic === undefined ? undefined : params.exclude_toxic ? "1" : "0",
        limit: params.limit,
      },
      paymentSignature: params.payment_signature,
      allowBearer: true,
    });
  }
}
