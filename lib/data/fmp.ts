import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  ProviderResult,
  SourceRecord,
} from "@/lib/types";
import { isoNow, parseNullableNumber } from "@/lib/utils/number";

/**
 * Financial Modeling Prep (FMP) — *stable* API.
 *
 * FMP deprecated the old /api/v3/* endpoints on 2025-08-31. New free-tier
 * keys can only hit /stable/*, which uses a different URL shape:
 *   old: /api/v3/quote/AMD?apikey=...
 *   new: /stable/quote?symbol=AMD&apikey=...
 *
 * Free tier (250 calls/day) reliably covers: quote, profile,
 * historical-price-eod, ratios-ttm, key-metrics-ttm. Some advanced
 * endpoints require paid plans — if they 403/402 we gracefully return null
 * for those fields and the UI shows "—".
 */

const FMP_STABLE_BASE = "https://financialmodelingprep.com/stable";
const FMP_DOCS_URL = "https://site.financialmodelingprep.com/developer/docs";

type FmpPayload = unknown;

async function fetchFmp(
  endpoint: string,
  query: Record<string, string>,
  label: string,
): Promise<{ payload: FmpPayload | null; source: SourceRecord }> {
  const retrievedAt = isoNow();
  const apiKey = process.env.FMP_API_KEY;

  if (!apiKey) {
    console.log(`[FMP] ${label}: FMP_API_KEY is NOT set in process.env`);
    return {
      payload: null,
      source: {
        label: `FMP ${label}`,
        status: "missing_api_key",
        url: FMP_DOCS_URL,
        retrievedAt,
      },
    };
  }

  const url = new URL(`${FMP_STABLE_BASE}${endpoint}`);
  Object.entries(query).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set("apikey", apiKey);

  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    console.log(`[FMP] ${label}: HTTP ${response.status}`);

    if (response.status === 401 || response.status === 403) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: "invalid_api_key_or_paid_only",
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    if (response.status === 402) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: "paid_endpoint",
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    if (response.status === 429) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: "rate_limited",
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    if (!response.ok) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: `http_${response.status}`,
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    const payload = (await response.json()) as FmpPayload;

    // FMP stable still returns { "Error Message": "..." } on bad tickers or
    // legacy endpoint hits.
    if (
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      typeof (payload as Record<string, unknown>)["Error Message"] === "string"
    ) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: "invalid_symbol",
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    if (Array.isArray(payload) && payload.length === 0) {
      return {
        payload: null,
        source: {
          label: `FMP ${label}`,
          status: "invalid_symbol",
          url: FMP_DOCS_URL,
          retrievedAt,
        },
      };
    }

    return {
      payload,
      source: {
        label: `FMP ${label}`,
        status: "ok",
        url: FMP_DOCS_URL,
        retrievedAt,
      },
    };
  } catch (err) {
    console.log(`[FMP] ${label}: fetch threw`, err);
    return {
      payload: null,
      source: {
        label: `FMP ${label}`,
        status: "unavailable",
        url: FMP_DOCS_URL,
        retrievedAt,
      },
    };
  }
}

function firstRecord(payload: FmpPayload): Record<string, unknown> | null {
  if (Array.isArray(payload) && payload.length > 0) {
    const first = payload[0];
    return first && typeof first === "object"
      ? (first as Record<string, unknown>)
      : null;
  }
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return payload as Record<string, unknown>;
  }
  return null;
}

// ---------- Quote ----------

export async function getGlobalQuote(
  ticker: string,
): Promise<ProviderResult<AlphaVantageQuoteData>> {
  const result = await fetchFmp("/quote", { symbol: ticker }, "quote");
  const record = firstRecord(result.payload);

  if (!record) {
    return { data: null, source: result.source };
  }

  const timestamp = parseNullableNumber(record.timestamp);
  const latestTradingDay =
    timestamp !== null
      ? new Date(timestamp * 1000).toISOString().slice(0, 10)
      : null;

  return {
    data: {
      symbol: String(record.symbol ?? ticker),
      price: parseNullableNumber(record.price),
      changePercent: parseNullableNumber(
        record.changesPercentage ?? record.changePercentage,
      ),
      volume: parseNullableNumber(record.volume),
      latestTradingDay,
    },
    source: result.source,
  };
}

// ---------- Overview (profile + ratios-ttm + key-metrics-ttm) ----------

export async function getOverview(
  ticker: string,
): Promise<ProviderResult<AlphaVantageOverviewData>> {
  const [profileResult, ratiosResult, metricsResult] = await Promise.all([
    fetchFmp("/profile", { symbol: ticker }, "profile"),
    fetchFmp("/ratios-ttm", { symbol: ticker }, "ratios-ttm"),
    fetchFmp("/key-metrics-ttm", { symbol: ticker }, "key-metrics-ttm"),
  ]);

  const profile = firstRecord(profileResult.payload);
  const ratios = firstRecord(ratiosResult.payload);
  const metrics = firstRecord(metricsResult.payload);

  if (!profile && !ratios && !metrics) {
    return { data: null, source: profileResult.source };
  }

  const isEtf = profile?.isEtf === true;
  const isFund = profile?.isFund === true;
  const assetType = isEtf ? "ETF" : isFund ? "Mutual Fund" : "Common Stock";

  // Revenue TTM approximation: revenuePerShareTTM × sharesOutstanding (if both available).
  const revenuePerShareTTM = parseNullableNumber(metrics?.revenuePerShareTTM);
  const sharesOutstanding = parseNullableNumber(
    metrics?.sharesOutstandingTTM ??
      profile?.sharesOutstanding ??
      profile?.shareOutstanding,
  );
  const revenueTTM =
    revenuePerShareTTM !== null && sharesOutstanding !== null
      ? revenuePerShareTTM * sharesOutstanding
      : null;

  return {
    data: {
      name: typeof profile?.companyName === "string" ? profile.companyName : null,
      assetType,
      sector: typeof profile?.sector === "string" ? profile.sector : null,
      industry: typeof profile?.industry === "string" ? profile.industry : null,
      marketCap: parseNullableNumber(profile?.mktCap ?? profile?.marketCap),
      peRatio: parseNullableNumber(ratios?.peRatioTTM ?? ratios?.priceEarningsRatioTTM),
      pegRatio: parseNullableNumber(
        ratios?.pegRatioTTM ?? ratios?.priceEarningsToGrowthRatioTTM,
      ),
      priceToSales: parseNullableNumber(
        ratios?.priceToSalesRatioTTM ?? ratios?.priceSalesRatioTTM,
      ),
      profitMargin: parseNullableNumber(ratios?.netProfitMarginTTM),
      operatingMargin: parseNullableNumber(ratios?.operatingProfitMarginTTM),
      returnOnEquity: parseNullableNumber(ratios?.returnOnEquityTTM),
      revenueTTM,
      beta: parseNullableNumber(profile?.beta),
      evToEbitda: parseNullableNumber(
        metrics?.enterpriseValueOverEBITDATTM ??
          metrics?.enterpriseValueMultipleTTM,
      ),
      quarterlyRevenueGrowthYoY: null,
      debtToEquity: parseNullableNumber(
        ratios?.debtEquityRatioTTM ?? ratios?.debtToEquityRatioTTM,
      ),
      currentRatio: parseNullableNumber(ratios?.currentRatioTTM),
      expenseRatio: null,
      description:
        typeof profile?.description === "string" ? profile.description : null,
    },
    source: {
      label: "FMP overview",
      status: profileResult.source.status,
      url: FMP_DOCS_URL,
      retrievedAt: profileResult.source.retrievedAt,
    },
  };
}

// ---------- Daily series ----------

export async function getDailySeries(
  ticker: string,
): Promise<ProviderResult<AlphaVantageDailyPoint[]>> {
  const result = await fetchFmp(
    "/historical-price-eod/full",
    { symbol: ticker },
    "historical-eod",
  );

  if (!result.payload) {
    return { data: null, source: result.source };
  }

  // The stable endpoint returns either an array of rows directly OR
  // { symbol, historical: [...] }. Handle both shapes.
  let rows: unknown[] = [];
  if (Array.isArray(result.payload)) {
    rows = result.payload;
  } else if (typeof result.payload === "object" && result.payload !== null) {
    const payloadRecord = result.payload as Record<string, unknown>;
    if (Array.isArray(payloadRecord.historical)) {
      rows = payloadRecord.historical;
    }
  }

  if (rows.length === 0) {
    return { data: null, source: result.source };
  }

  const points: AlphaVantageDailyPoint[] = rows
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      return {
        date: typeof row.date === "string" ? row.date.slice(0, 10) : "",
        open: parseNullableNumber(row.open),
        high: parseNullableNumber(row.high),
        low: parseNullableNumber(row.low),
        close: parseNullableNumber(row.close ?? row.adjClose),
        volume: parseNullableNumber(row.volume),
      };
    })
    .filter(
      (point): point is AlphaVantageDailyPoint =>
        point !== null && point.date !== "",
    );

  // Newest first invariant.
  points.sort((a, b) => b.date.localeCompare(a.date));

  return { data: points, source: result.source };
}
