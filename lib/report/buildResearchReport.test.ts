import { buildResearchResponse } from "@/lib/report/buildResearchReport";
import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  ProviderResult,
  ResearchRequest,
  SecFilingsData,
  SourceRecord,
} from "@/lib/types";

function source(label: string, status = "ok"): SourceRecord {
  return {
    label,
    status,
    retrievedAt: "2026-05-10T12:00:00.000Z",
  };
}

function quoteResult(
  overrides?: Partial<AlphaVantageQuoteData> | null,
): ProviderResult<AlphaVantageQuoteData> {
  return {
    data:
      overrides === null
        ? null
        : {
            symbol: "AMD",
            price: 165.12,
            changePercent: 2.4,
            volume: 68000000,
            latestTradingDay: "2026-05-10",
            ...overrides,
          },
    source: source("Alpha Vantage GLOBAL_QUOTE"),
  };
}

function overviewResult(
  overrides?: Partial<AlphaVantageOverviewData> | null,
): ProviderResult<AlphaVantageOverviewData> {
  return {
    data:
      overrides === null
        ? null
        : {
            name: "Advanced Micro Devices, Inc.",
            assetType: "Common Stock",
            sector: "Technology",
            industry: "Semiconductors",
            marketCap: 265000000000,
            peRatio: 35,
            pegRatio: 1.9,
            priceToSales: 9.2,
            profitMargin: 0.1,
            operatingMargin: 0.18,
            returnOnEquity: 0.16,
            revenueTTM: 22500000000,
            beta: 1.7,
            evToEbitda: 24,
            quarterlyRevenueGrowthYoY: 0.12,
            debtToEquity: 0.1,
            currentRatio: 2.1,
            expenseRatio: null,
            description: "Semiconductor company",
            ...overrides,
          },
    source: source("Alpha Vantage OVERVIEW"),
  };
}

function dailySeriesResult(
  overrides?: AlphaVantageDailyPoint[] | null,
): ProviderResult<AlphaVantageDailyPoint[]> {
  const defaultSeries = Array.from({ length: 220 }, (_, index) => {
    const close = 150 + (220 - index) * 0.2;
    return {
      date: `2026-05-${String((index % 28) + 1).padStart(2, "0")}`,
      open: close - 1,
      high: close + 2,
      low: close - 2,
      close,
      volume: 55000000 + index * 1000,
    };
  });

  return {
    data: overrides === undefined ? defaultSeries : overrides,
    source: source("Alpha Vantage TIME_SERIES_DAILY"),
  };
}

function secResult(
  overrides?: Partial<SecFilingsData>,
): ProviderResult<SecFilingsData> & { sources: SourceRecord[] } {
  return {
    data: {
      cik: "0000002488",
      latest10KUrl: "https://www.sec.gov/Archives/example-10k.htm",
      latest10QUrl: "https://www.sec.gov/Archives/example-10q.htm",
      ...overrides,
    },
    source: source("SEC EDGAR filings"),
    sources: [source("SEC EDGAR ticker lookup"), source("Latest 10-K"), source("Latest 10-Q")],
  };
}

function request(
  overrides?: Partial<ResearchRequest>,
): ResearchRequest {
  return {
    ticker: "AMD",
    prompt: "Review AMD for a tactical setup",
    portfolioSize: 25000,
    riskProfile: "Aggressive",
    strategyPhase: "Short-Term Tactical",
    ...overrides,
  };
}

describe("buildResearchResponse", () => {
  it("returns the expected shape", () => {
    const result = buildResearchResponse({
      request: request(),
      quoteResult: quoteResult(),
      overviewResult: overviewResult(),
      dailySeriesResult: dailySeriesResult(),
      secResult: secResult(),
    });

    expect(result).toMatchObject({
      ticker: "AMD",
      companyName: "Advanced Micro Devices, Inc.",
      quote: expect.any(Object),
      fundamentals: expect.any(Object),
      technicals: expect.any(Object),
      options: expect.any(Object),
      filings: expect.any(Object),
      dueDiligence: expect.any(Object),
      report: expect.any(Object),
      ticket: expect.any(Object),
      sources: expect.any(Array),
    });
  });

  it("sizes an aggressive tactical trade as a smaller sleeve", () => {
    const result = buildResearchResponse({
      request: request(),
      quoteResult: quoteResult(),
      overviewResult: overviewResult(),
      dailySeriesResult: dailySeriesResult(),
      secResult: secResult(),
    });

    expect(result.ticket.allocationPercent).toBe(10);
    expect(result.ticket.estimatedCapital).toBe(2500);
  });

  it("sizes a passive boglehead ETF allocation larger than a tactical trade", () => {
    const result = buildResearchResponse({
      request: request({
        ticker: "VTI",
        strategyPhase: "Passive / Boglehead",
        riskProfile: "Moderate",
      }),
      quoteResult: quoteResult({
        symbol: "VTI",
        price: 286.5,
      }),
      overviewResult: overviewResult({
        name: "Vanguard Total Stock Market ETF",
        assetType: "ETF",
        expenseRatio: 0.03,
      }),
      dailySeriesResult: dailySeriesResult(),
      secResult: secResult({ cik: null, latest10KUrl: null, latest10QUrl: null }),
    });

    expect(result.ticket.allocationPercent).toBe(28);
    expect(result.ticket.preferredStructure).toContain("Broad diversified ETF sleeve");
  });

  it("does not crash when quote data is missing", () => {
    const result = buildResearchResponse({
      request: request(),
      quoteResult: quoteResult(null),
      overviewResult: overviewResult(),
      dailySeriesResult: dailySeriesResult(),
      secResult: secResult(),
    });

    expect(result.quote.price).toBeNull();
    expect(result.report.score).toBeGreaterThanOrEqual(0);
  });

  it("does not crash when fundamentals are missing", () => {
    const result = buildResearchResponse({
      request: request(),
      quoteResult: quoteResult(),
      overviewResult: overviewResult(null),
      dailySeriesResult: dailySeriesResult(),
      secResult: secResult(),
    });

    expect(result.fundamentals.peRatio).toBeNull();
    expect(result.report.score).toBeGreaterThanOrEqual(0);
  });
});
