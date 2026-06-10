import yahooFinance from "yahoo-finance2";
import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  ProviderResult,
  SourceRecord,
} from "@/lib/types";
import { isoNow } from "@/lib/utils/number";

/**
 * Yahoo Finance provider (via the maintained `yahoo-finance2` npm package).
 *
 * No API key, no rate limit. Unofficial — yahoo-finance2 wraps Yahoo's
 * internal endpoints, so it's possible for a Yahoo-side change to break a
 * release; in practice the package is well-maintained and resilient.
 *
 * Mirrors the signature contracts in `lib/data/alphaVantage.ts` and
 * `lib/data/fmp.ts` so the provider abstraction can drop this in.
 */

const YF_URL = "https://finance.yahoo.com";

// Silence the package's "this method is deprecated" notices in dev console.
yahooFinance.suppressNotices(["yahooSurvey"]);

function okSource(label: string): SourceRecord {
  return { label, status: "ok", url: YF_URL, retrievedAt: isoNow() };
}

function failSource(label: string, status = "unavailable"): SourceRecord {
  return { label, status, url: YF_URL, retrievedAt: isoNow() };
}

function dateToIsoDay(value: Date | undefined | null): string | null {
  if (!value) return null;
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return value.toISOString().slice(0, 10);
}

// ---------- Quote ----------

export async function getGlobalQuote(
  ticker: string,
): Promise<ProviderResult<AlphaVantageQuoteData>> {
  try {
    const q = await yahooFinance.quote(ticker);
    if (!q || typeof q !== "object") {
      return { data: null, source: failSource("Yahoo Finance quote", "invalid_symbol") };
    }

    return {
      data: {
        symbol: (q.symbol as string) ?? ticker,
        price: (q.regularMarketPrice as number) ?? null,
        // Yahoo returns absolute percent (e.g. 1.42), matches our existing contract
        changePercent: (q.regularMarketChangePercent as number) ?? null,
        volume: (q.regularMarketVolume as number) ?? null,
        latestTradingDay: dateToIsoDay(q.regularMarketTime as Date | undefined),
      },
      source: okSource("Yahoo Finance quote"),
    };
  } catch {
    return { data: null, source: failSource("Yahoo Finance quote") };
  }
}

// ---------- Overview (quoteSummary with multiple modules) ----------

type YFOverviewModules = {
  price?: Record<string, unknown>;
  summaryDetail?: Record<string, unknown>;
  defaultKeyStatistics?: Record<string, unknown>;
  financialData?: Record<string, unknown>;
  assetProfile?: Record<string, unknown>;
  summaryProfile?: Record<string, unknown>;
};

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // Yahoo sometimes wraps numbers as { raw, fmt } objects
  if (typeof value === "object" && value !== null && "raw" in value) {
    const raw = (value as { raw: unknown }).raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export async function getOverview(
  ticker: string,
): Promise<ProviderResult<AlphaVantageOverviewData>> {
  try {
    const summary = (await yahooFinance.quoteSummary(ticker, {
      modules: [
        "price",
        "summaryDetail",
        "defaultKeyStatistics",
        "financialData",
        "assetProfile",
        "summaryProfile",
      ],
    })) as YFOverviewModules;

    if (!summary) {
      return { data: null, source: failSource("Yahoo Finance overview", "invalid_symbol") };
    }

    const price = summary.price ?? {};
    const detail = summary.summaryDetail ?? {};
    const keyStats = summary.defaultKeyStatistics ?? {};
    const financial = summary.financialData ?? {};
    const assetProfile = summary.assetProfile ?? summary.summaryProfile ?? {};

    const quoteType = strOrNull(price.quoteType) ?? "EQUITY";
    const assetType =
      quoteType.toUpperCase() === "ETF"
        ? "ETF"
        : quoteType.toUpperCase() === "MUTUALFUND"
          ? "Mutual Fund"
          : "Common Stock";

    return {
      data: {
        name: strOrNull(price.longName) ?? strOrNull(price.shortName),
        assetType,
        sector: strOrNull(assetProfile.sector),
        industry: strOrNull(assetProfile.industry),
        marketCap: numOrNull(price.marketCap) ?? numOrNull(detail.marketCap),
        peRatio: numOrNull(detail.trailingPE) ?? numOrNull(keyStats.trailingPE),
        pegRatio: numOrNull(keyStats.pegRatio),
        priceToSales:
          numOrNull(detail.priceToSalesTrailing12Months) ??
          numOrNull(keyStats.priceToSalesTrailing12Months),
        profitMargin: numOrNull(financial.profitMargins) ?? numOrNull(keyStats.profitMargins),
        operatingMargin: numOrNull(financial.operatingMargins),
        returnOnEquity: numOrNull(financial.returnOnEquity),
        revenueTTM: numOrNull(financial.totalRevenue),
        beta: numOrNull(detail.beta) ?? numOrNull(keyStats.beta),
        evToEbitda: numOrNull(keyStats.enterpriseToEbitda),
        quarterlyRevenueGrowthYoY: numOrNull(financial.revenueGrowth),
        debtToEquity: numOrNull(financial.debtToEquity),
        currentRatio: numOrNull(financial.currentRatio),
        // Yahoo doesn't expose a clean expense ratio for ETFs through these modules.
        expenseRatio: null,
        description:
          strOrNull(assetProfile.longBusinessSummary) ??
          strOrNull(assetProfile.description),
      },
      source: okSource("Yahoo Finance overview"),
    };
  } catch {
    return { data: null, source: failSource("Yahoo Finance overview") };
  }
}

// ---------- Daily series (5y of OHLCV) ----------

export async function getDailySeries(
  ticker: string,
): Promise<ProviderResult<AlphaVantageDailyPoint[]>> {
  try {
    const period2 = new Date();
    const period1 = new Date();
    period1.setFullYear(period1.getFullYear() - 5);

    const result = (await yahooFinance.chart(ticker, {
      period1,
      period2,
      interval: "1d",
    })) as { quotes?: Array<Record<string, unknown>> };

    const quotes = Array.isArray(result?.quotes) ? result.quotes : [];
    if (quotes.length === 0) {
      return { data: null, source: failSource("Yahoo Finance historical", "no_data") };
    }

    const points: AlphaVantageDailyPoint[] = quotes
      .map((row) => {
        const dateValue = row.date;
        const isoDate =
          dateValue instanceof Date
            ? dateValue.toISOString().slice(0, 10)
            : typeof dateValue === "string"
              ? dateValue.slice(0, 10)
              : "";
        return {
          date: isoDate,
          open: numOrNull(row.open),
          high: numOrNull(row.high),
          low: numOrNull(row.low),
          close: numOrNull(row.close),
          volume: numOrNull(row.volume),
        };
      })
      .filter((p) => p.date !== "");

    // buildResearchReport expects newest at index 0.
    points.sort((a, b) => b.date.localeCompare(a.date));

    return { data: points, source: okSource("Yahoo Finance historical") };
  } catch {
    return { data: null, source: failSource("Yahoo Finance historical") };
  }
}
