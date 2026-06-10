import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  ProviderResult,
  SourceRecord,
} from "@/lib/types";
import { isoNow, parseNullableNumber } from "@/lib/utils/number";

const ALPHA_VANTAGE_URL = "https://www.alphavantage.co/query";
const ALPHA_VANTAGE_DOCS_URL = "https://www.alphavantage.co/documentation/";

export type AlphaPayload = Record<string, unknown>;

// In-memory response cache — survives across requests within the same server process.
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const responseCache = new Map<
  string,
  { payload: AlphaPayload; retrievedAt: string; expiresAt: number }
>();

// Retry delays (ms) before each subsequent attempt after a rate-limit or network error.
const RETRY_DELAYS_MS = [1000, 2000];

export async function fetchAlphaVantage(
  functionName: string,
  params: Record<string, string>,
): Promise<{ payload: AlphaPayload | null; source: SourceRecord }> {
  const retrievedAt = isoNow();
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY;

  if (!apiKey) {
    return {
      payload: null,
      source: {
        label: `Alpha Vantage ${functionName}`,
        status: "missing_api_key",
        url: ALPHA_VANTAGE_DOCS_URL,
        retrievedAt,
      },
    };
  }

  const cacheKey = `av:${functionName}:${new URLSearchParams(params).toString()}`;
  const cached = responseCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      payload: cached.payload,
      source: {
        label: `Alpha Vantage ${functionName}`,
        status: "ok",
        url: ALPHA_VANTAGE_DOCS_URL,
        retrievedAt: cached.retrievedAt,
      },
    };
  }

  const url = new URL(ALPHA_VANTAGE_URL);
  url.searchParams.set("function", functionName);
  url.searchParams.set("apikey", apiKey);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  // Track the most recent failure reason so we can return it after all retries.
  let lastSource: SourceRecord = {
    label: `Alpha Vantage ${functionName}`,
    status: "unavailable",
    url: ALPHA_VANTAGE_DOCS_URL,
    retrievedAt,
  };

  // Up to 3 total attempts: attempt 0 (immediate), 1 (after 1 s), 2 (after 2 s).
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      await new Promise<void>((resolve) =>
        setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]),
      );
    }

    try {
      const response = await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        return {
          payload: null,
          source: { ...lastSource, status: `http_${response.status}` },
        };
      }

      const payload = (await response.json()) as AlphaPayload;

      // Alpha Vantage embeds rate-limit signals in the JSON body.
      if (typeof payload.Note === "string") {
        lastSource = { ...lastSource, status: "rate_limited" };
        continue;
      }

      if (typeof payload["Error Message"] === "string") {
        return { payload: null, source: { ...lastSource, status: "invalid_symbol" } };
      }

      if (typeof payload.Information === "string") {
        return { payload: null, source: { ...lastSource, status: "unavailable" } };
      }

      responseCache.set(cacheKey, {
        payload,
        retrievedAt,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

      return { payload, source: { ...lastSource, status: "ok" } };
    } catch {
      lastSource = { ...lastSource, status: "unavailable" };
    }
  }

  return { payload: null, source: lastSource };
}

export async function getGlobalQuote(
  ticker: string,
): Promise<ProviderResult<AlphaVantageQuoteData>> {
  const result = await fetchAlphaVantage("GLOBAL_QUOTE", { symbol: ticker });
  const quote = result.payload?.["Global Quote"];

  if (!quote || typeof quote !== "object") {
    return { data: null, source: result.source };
  }

  const normalizedQuote = quote as Record<string, unknown>;
  return {
    data: {
      symbol: String(normalizedQuote["01. symbol"] ?? ticker),
      price: parseNullableNumber(normalizedQuote["05. price"]),
      changePercent: parseNullableNumber(normalizedQuote["10. change percent"]),
      volume: parseNullableNumber(normalizedQuote["06. volume"]),
      latestTradingDay:
        typeof normalizedQuote["07. latest trading day"] === "string"
          ? normalizedQuote["07. latest trading day"]
          : null,
    },
    source: result.source,
  };
}

export async function getOverview(
  ticker: string,
): Promise<ProviderResult<AlphaVantageOverviewData>> {
  const result = await fetchAlphaVantage("OVERVIEW", { symbol: ticker });
  const payload = result.payload;

  if (!payload || !Object.keys(payload).length) {
    return { data: null, source: result.source };
  }

  return {
    data: {
      name: typeof payload.Name === "string" ? payload.Name : null,
      assetType: typeof payload.AssetType === "string" ? payload.AssetType : null,
      sector: typeof payload.Sector === "string" ? payload.Sector : null,
      industry: typeof payload.Industry === "string" ? payload.Industry : null,
      marketCap: parseNullableNumber(payload.MarketCapitalization),
      peRatio: parseNullableNumber(payload.PERatio),
      pegRatio: parseNullableNumber(payload.PEGRatio),
      priceToSales: parseNullableNumber(payload.PriceToSalesRatioTTM),
      profitMargin: parseNullableNumber(payload.ProfitMargin),
      operatingMargin: parseNullableNumber(payload.OperatingMarginTTM),
      returnOnEquity: parseNullableNumber(payload.ReturnOnEquityTTM),
      revenueTTM: parseNullableNumber(payload.RevenueTTM),
      beta: parseNullableNumber(payload.Beta),
      evToEbitda: parseNullableNumber(payload.EVToEBITDA),
      quarterlyRevenueGrowthYoY: parseNullableNumber(
        payload.QuarterlyRevenueGrowthYOY,
      ),
      debtToEquity: parseNullableNumber(payload.DebtToEquity),
      currentRatio: parseNullableNumber(payload.CurrentRatio),
      expenseRatio: parseNullableNumber(payload.ExpenseRatio),
      description: typeof payload.Description === "string" ? payload.Description : null,
    },
    source: result.source,
  };
}

export async function getDailySeries(
  ticker: string,
): Promise<ProviderResult<AlphaVantageDailyPoint[]>> {
  const result = await fetchAlphaVantage("TIME_SERIES_DAILY", {
    symbol: ticker,
    outputsize: "full",
  });

  const series = result.payload?.["Time Series (Daily)"];
  if (!series || typeof series !== "object") {
    return { data: null, source: result.source };
  }

  const normalizedSeries = Object.entries(series as Record<string, AlphaPayload>)
    .map(([date, value]) => ({
      date,
      open: parseNullableNumber(value["1. open"]),
      high: parseNullableNumber(value["2. high"]),
      low: parseNullableNumber(value["3. low"]),
      close: parseNullableNumber(value["4. close"]),
      volume: parseNullableNumber(value["5. volume"]),
    }))
    .sort((left, right) => right.date.localeCompare(left.date));

  return {
    data: normalizedSeries,
    source: result.source,
  };
}
