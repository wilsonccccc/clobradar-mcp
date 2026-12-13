export declare const DEFAULT_BASE_URL = "https://api.clobradar.com";
export declare const PAY_TO_ADDRESS = "0xfA1C050f407c5f0da7242086CeCE8c3045fC1306";
export declare const USER_AGENT = "clobradar-mcp/2.0.0";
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
export declare function resolveBaseUrl(raw?: string): string;
export declare function decodeBase64Json(raw: string | null): Record<string, unknown> | null;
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
export declare class ClobRadarApiClient {
    readonly baseUrl: string;
    private readonly apiKey;
    private readonly fetchFn;
    constructor(config?: ClientConfig);
    private requestJson;
    getTelemetrySummary(params?: TelemetrySummaryParams): Promise<ApiResult>;
    getDailyDigest(): Promise<ApiResult>;
    getX402Catalog(): Promise<ApiResult>;
    getBuilderAttributionSpec(): Promise<ApiResult>;
    getYieldRadar(params?: YieldRadarParams): Promise<ApiResult>;
    getTopPools(params?: YieldRadarParams): Promise<ApiResult>;
    checkSpreadGuard(params?: SpreadGuardParams): Promise<ApiResult>;
    getOddsPulse(params?: OddsPulseParams): Promise<ApiResult>;
    checkPoolToxicity(params?: PoolToxicityParams): Promise<ApiResult>;
    scanNegRiskDispersion(params?: NegRiskDispersionParams): Promise<ApiResult>;
    simulateLpQuotePlan(params?: LpQuotePlanParams): Promise<ApiResult>;
    getSmartMoneyRewards(params?: SmartMoneyRewardsParams): Promise<ApiResult>;
    getMakerBundle(params?: MakerBundleParams): Promise<ApiResult>;
    scanCrossVenueArb(params?: CrossVenueArbParams): Promise<ApiResult>;
    auditPreTradeRisk(params?: PreTradeAuditParams): Promise<ApiResult>;
    mintDayPass(params?: PrepaidPassParams): Promise<ApiResult>;
    mintSprintPass(params?: PrepaidPassParams): Promise<ApiResult>;
    getTelemetryLenses(params?: TelemetryLensesParams): Promise<ApiResult>;
    getAlphaDeskPreview(): Promise<ApiResult>;
    getWeatherAlpha(params?: WeatherAlphaParams): Promise<ApiResult>;
    getOrnnOracle(params?: OrnnOracleParams): Promise<ApiResult>;
}
