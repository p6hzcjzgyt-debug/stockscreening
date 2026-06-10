import { buildOptionsPlaceholder, OPTIONS_CHAIN_WARNING } from "@/lib/options/optionsPlaceholder";
import { scoreResearchCandidate } from "@/lib/scoring/scoreStock";
import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  AssetCategory,
  DueDiligenceSnapshot,
  FilingSnapshot,
  FundamentalsSnapshot,
  PriceHistory,
  ProviderResult,
  QuoteSnapshot,
  ResearchRequest,
  ResearchResponse,
  SecFilingsData,
  SentimentSnapshot,
  SourceRecord,
  StrategyTicket,
  TechnicalSnapshot,
} from "@/lib/types";
import { average, isoNow, round } from "@/lib/utils/number";

type BuildResearchResponseInput = {
  request: ResearchRequest;
  quoteResult: ProviderResult<AlphaVantageQuoteData>;
  overviewResult: ProviderResult<AlphaVantageOverviewData>;
  dailySeriesResult: ProviderResult<AlphaVantageDailyPoint[]>;
  secResult: ProviderResult<SecFilingsData> & { sources?: SourceRecord[] };
  /** Optional sentiment snapshot — when present, the consensus applies a bounded adjustment to the score. */
  sentiment?: SentimentSnapshot;
};

function inferAssetCategory(overview: AlphaVantageOverviewData | null): AssetCategory {
  const assetType = overview?.assetType?.toLowerCase() ?? "";
  if (
    assetType.includes("etf") ||
    assetType.includes("fund") ||
    assetType.includes("mutual")
  ) {
    return "fund";
  }

  return "stock";
}

function describeRevenueTrend(overview: AlphaVantageOverviewData | null): string {
  const growth = overview?.quarterlyRevenueGrowthYoY;
  if (growth === null || growth === undefined) {
    return "Revenue trend data unavailable from current provider.";
  }
  if (growth >= 0.15) {
    return "Revenue growth appears to be accelerating on a year-over-year basis.";
  }
  if (growth >= 0.03) {
    return "Revenue growth appears stable but not especially fast.";
  }
  if (growth > 0) {
    return "Revenue growth is positive but slowing.";
  }
  return "Revenue trend appears pressured or negative.";
}

function describeMarginTrend(overview: AlphaVantageOverviewData | null): string {
  const operatingMargin = overview?.operatingMargin;
  const profitMargin = overview?.profitMargin;

  if (operatingMargin == null && profitMargin == null) {
    return "Margin trend data unavailable from current provider.";
  }

  if ((operatingMargin ?? -1) >= 0.2 && (profitMargin ?? -1) >= 0.15) {
    return "Margins screen as healthy relative to a typical mature large-cap profile.";
  }
  if ((operatingMargin ?? -1) >= 0.1 || (profitMargin ?? -1) >= 0.08) {
    return "Margins are positive but still worth comparing against peers.";
  }
  return "Margin profile looks compressed and needs caution.";
}

function describeValuationView(overview: AlphaVantageOverviewData | null): string {
  if (!overview) {
    return "Valuation data unavailable from current provider.";
  }

  const peRatio = overview.peRatio;
  const priceToSales = overview.priceToSales;

  if (peRatio === null && priceToSales === null) {
    return "Valuation data unavailable from current provider.";
  }

  if ((peRatio !== null && peRatio > 0 && peRatio <= 20) || (priceToSales !== null && priceToSales <= 4)) {
    return "Valuation looks relatively reasonable on the limited live snapshot.";
  }
  if ((peRatio !== null && peRatio <= 35) || (priceToSales !== null && priceToSales <= 8)) {
    return "Valuation looks fair-to-full and should be checked against peers.";
  }
  return "Valuation screens rich and needs a stronger catalyst or quality case.";
}

function describeBalanceSheetView(overview: AlphaVantageOverviewData | null): string {
  if (!overview) {
    return "Balance-sheet data unavailable from current provider.";
  }

  const debtToEquity = overview.debtToEquity;
  const currentRatio = overview.currentRatio;

  if (debtToEquity === null && currentRatio === null) {
    return "Balance-sheet data unavailable from current provider.";
  }

  if ((debtToEquity !== null && debtToEquity <= 0.75) || (currentRatio !== null && currentRatio >= 1.5)) {
    return "Leverage and liquidity appear manageable on the current snapshot.";
  }
  if ((debtToEquity !== null && debtToEquity <= 1.5) || (currentRatio !== null && currentRatio >= 1)) {
    return "Balance-sheet profile looks workable but not especially strong.";
  }
  return "Balance-sheet profile needs caution around leverage or liquidity.";
}

function computeMovingAverage(points: AlphaVantageDailyPoint[], windowSize: number): number | null {
  const closes = points
    .slice(0, windowSize)
    .map((point) => point.close)
    .filter((value): value is number => value !== null);

  if (closes.length < windowSize) {
    return null;
  }

  return round(closes.reduce((sum, close) => sum + close, 0) / windowSize, 2);
}

function computeVolumeStatus(
  quote: AlphaVantageQuoteData | null,
  dailySeries: AlphaVantageDailyPoint[] | null,
): QuoteSnapshot["volumeStatus"] {
  const quoteVolume = quote?.volume ?? null;
  if (quoteVolume === null || !dailySeries?.length) {
    return "Unknown";
  }

  const averageVolume = average(
    dailySeries
      .slice(0, 20)
      .map((point) => point.volume)
      .filter((value): value is number => value !== null),
  );

  if (averageVolume === null) {
    return "Unknown";
  }

  if (quoteVolume >= averageVolume * 1.25) {
    return "Above average";
  }
  if (quoteVolume <= averageVolume * 0.75) {
    return "Below average";
  }
  return "Normal";
}

function computeVolatility(dailySeries: AlphaVantageDailyPoint[] | null): TechnicalSnapshot["volatility"] {
  if (!dailySeries || dailySeries.length < 21) {
    return "Unknown";
  }

  const closes = dailySeries
    .slice(0, 21)
    .map((point) => point.close)
    .filter((value): value is number => value !== null);

  if (closes.length < 21) {
    return "Unknown";
  }

  const returns = closes.slice(0, -1).map((close, index) => Math.abs((close - closes[index + 1]) / closes[index + 1]));
  const averageMove = average(returns);

  if (averageMove === null) {
    return "Unknown";
  }
  if (averageMove >= 0.035) {
    return "High";
  }
  if (averageMove >= 0.02) {
    return "Moderate";
  }
  return "Low";
}

function buildQuoteSnapshot(
  quoteResult: ProviderResult<AlphaVantageQuoteData>,
  dailySeries: AlphaVantageDailyPoint[] | null,
  retrievedAt: string,
): QuoteSnapshot {
  const quote = quoteResult.data;
  return {
    price: quote?.price ?? null,
    changePercent: quote?.changePercent ?? null,
    volume: quote?.volume ?? null,
    volumeStatus: computeVolumeStatus(quote, dailySeries),
    timestamp: quote?.latestTradingDay ?? retrievedAt,
    source: quoteResult.source.label,
  };
}

function buildFundamentalsSnapshot(
  overviewResult: ProviderResult<AlphaVantageOverviewData>,
): FundamentalsSnapshot {
  const overview = overviewResult.data;

  return {
    name: overview?.name ?? "Unknown",
    sector: overview?.sector ?? null,
    industry: overview?.industry ?? null,
    marketCap: overview?.marketCap ?? null,
    peRatio: overview?.peRatio ?? null,
    pegRatio: overview?.pegRatio ?? null,
    priceToSales: overview?.priceToSales ?? null,
    profitMargin: overview?.profitMargin ?? null,
    operatingMargin: overview?.operatingMargin ?? null,
    returnOnEquity: overview?.returnOnEquity ?? null,
    revenueTTM: overview?.revenueTTM ?? null,
    beta: overview?.beta ?? null,
    revenueTrend: describeRevenueTrend(overview),
    marginTrend: describeMarginTrend(overview),
    valuationView: describeValuationView(overview),
    balanceSheetView: describeBalanceSheetView(overview),
    source: overviewResult.source.label,
    expenseRatio: overview?.expenseRatio ?? null,
    evToEbitda: overview?.evToEbitda ?? null,
    debtToEquity: overview?.debtToEquity ?? null,
    currentRatio: overview?.currentRatio ?? null,
    assetType: overview?.assetType ?? null,
    description: overview?.description ?? null,
  };
}

function buildTechnicalSnapshot(
  dailySeriesResult: ProviderResult<AlphaVantageDailyPoint[]>,
): TechnicalSnapshot {
  const dailySeries = dailySeriesResult.data;
  const movingAverage50 = dailySeries ? computeMovingAverage(dailySeries, 50) : null;
  const movingAverage200 = dailySeries ? computeMovingAverage(dailySeries, 200) : null;
  const latestClose = dailySeries?.[0]?.close ?? null;

  let trend: TechnicalSnapshot["trend"] = "Unknown";
  if (latestClose !== null && movingAverage50 !== null && movingAverage200 !== null) {
    if (latestClose > movingAverage50 && movingAverage50 > movingAverage200) {
      trend = "Bullish";
    } else if (latestClose < movingAverage50 && movingAverage50 < movingAverage200) {
      trend = "Bearish";
    } else {
      trend = "Neutral";
    }
  }

  const volatility = computeVolatility(dailySeries);
  let setupQuality = 45;

  if (trend === "Bullish") {
    setupQuality += 22;
  } else if (trend === "Neutral") {
    setupQuality += 8;
  } else if (trend === "Bearish") {
    setupQuality -= 12;
  }

  if (volatility === "Low") {
    setupQuality += 8;
  } else if (volatility === "Moderate") {
    setupQuality += 2;
  } else if (volatility === "High") {
    setupQuality -= 12;
  } else {
    setupQuality -= 4;
  }

  return {
    trend,
    volatility,
    setupQuality: Math.max(0, Math.min(100, Math.round(setupQuality))),
    movingAverage50,
    movingAverage200,
    latestClose,
    source: dailySeriesResult.source.label,
  };
}

function buildDueDiligence(input: {
  assetCategory: AssetCategory;
  ticker: string;
  fundamentals: FundamentalsSnapshot;
  technicals: TechnicalSnapshot;
  filings: FilingSnapshot;
  quote: QuoteSnapshot;
}): DueDiligenceSnapshot {
  if (input.assetCategory === "fund") {
    return {
      businessQuality:
        `Process: ${input.fundamentals.assetType ?? "Fund strategy"} screens as the current vehicle type. ` +
        `Objective, portfolio construction, turnover, and style consistency need sponsor fact-sheet review because the live provider does not expose full methodology fields.`,
      financialStrength:
        "People / Sponsor: manager tenure, team depth, governance, and capacity discipline are not available from Alpha Vantage. Review the issuer fact sheet and annual report before treating this as a core allocation.",
      valuation:
        `Performance and price: expense ratio is ${input.fundamentals.expenseRatio ?? "unavailable"}, ` +
        "while benchmark-relative returns, downside capture, and tracking error are not available from the current provider.",
      catalysts:
        `Portfolio fit: volume status is ${input.quote.volumeStatus.toLowerCase()}; ` +
        `sector overlap, asset-class role, and tax efficiency need manual review against your existing holdings. Ticker under review: ${input.ticker}.`,
      riskReview:
        `Risk review: technical trend is ${input.technicals.trend.toLowerCase()} with ${input.technicals.volatility.toLowerCase()} volatility. ` +
        "Do not treat a single-stock ETF or niche thematic fund as a passive core holding without checking concentration and liquidity.",
    };
  }

  return {
    businessQuality:
      `${input.fundamentals.revenueTrend} Competitive advantage, market share durability, customer concentration, and management credibility need manual validation from filings and recent calls. ` +
      `Latest filings: ${input.filings.latest10KUrl ? "10-K available" : "10-K unavailable"}, ${input.filings.latest10QUrl ? "10-Q available" : "10-Q unavailable"}.`,
    financialStrength:
      `${input.fundamentals.marginTrend} ` +
      `${input.fundamentals.balanceSheetView} Gross margin, free cash flow, liquidity runway, and return on invested capital are not fully covered by the current live provider and should be checked manually.`,
    valuation:
      `${input.fundamentals.valuationView} Forward P/E, peer multiples, and free cash flow yield are not sourced in this MVP and remain manual diligence items.`,
    catalysts:
      `Catalysts and timing are not auto-sourced from news feeds in this MVP. ` +
      `Use the live quote change of ${input.quote.changePercent ?? "unavailable"} and volume status of ${input.quote.volumeStatus.toLowerCase()} as a market context check, then confirm earnings, product, analyst, or regulatory catalysts manually.`,
    riskReview:
      `Downside scenario work is required. Current technical read is ${input.technicals.trend.toLowerCase()} with ${input.technicals.volatility.toLowerCase()} volatility. ` +
      "Define position size, max loss, liquidity tolerance, and bear-case triggers before acting.",
  };
}

function buildPriceHistory(
  dailySeries: AlphaVantageDailyPoint[] | null,
): PriceHistory {
  if (!dailySeries?.length) {
    return { points: [], fiftyTwoWeekHigh: null, fiftyTwoWeekLow: null };
  }

  // Series is newest-first. Cap to ~5 years (1300 trading days) to keep payload sane,
  // then reverse to chronological for charting.
  const capped = dailySeries.slice(0, 1300);
  const points = capped
    .map((point) => ({
      date: point.date,
      close: point.close,
      volume: point.volume,
    }))
    .filter((point): point is { date: string; close: number; volume: number | null } =>
      point.close !== null,
    )
    .reverse();

  // 52-week high/low — last ~252 trading days from the newest end.
  const lastYear = capped.slice(0, 252);
  const highs = lastYear
    .map((point) => point.high ?? point.close)
    .filter((value): value is number => value !== null);
  const lows = lastYear
    .map((point) => point.low ?? point.close)
    .filter((value): value is number => value !== null);

  return {
    points,
    fiftyTwoWeekHigh: highs.length ? round(Math.max(...highs), 2) : null,
    fiftyTwoWeekLow: lows.length ? round(Math.min(...lows), 2) : null,
  };
}

function buildFilingSnapshot(secResult: ProviderResult<SecFilingsData>): FilingSnapshot {
  return {
    cik: secResult.data?.cik ?? null,
    latest10KUrl: secResult.data?.latest10KUrl ?? null,
    latest10QUrl: secResult.data?.latest10QUrl ?? null,
    source: secResult.source.label,
  };
}

function getAllocationPercent(input: {
  strategyPhase: ResearchRequest["strategyPhase"];
  riskProfile: ResearchRequest["riskProfile"];
  assetCategory: AssetCategory;
}): number {
  const matrix = {
    Conservative: {
      "Long-Term Compounder": 6,
      "Short-Term Tactical": 3,
      "Options Income": 2,
      "Hedge / Downside Protection": 2,
      "Passive / Boglehead": 20,
    },
    Moderate: {
      "Long-Term Compounder": 10,
      "Short-Term Tactical": 6,
      "Options Income": 4,
      "Hedge / Downside Protection": 3,
      "Passive / Boglehead": 28,
    },
    Aggressive: {
      "Long-Term Compounder": 14,
      "Short-Term Tactical": 10,
      "Options Income": 6,
      "Hedge / Downside Protection": 4,
      "Passive / Boglehead": 35,
    },
  } as const;

  const allocation = matrix[input.riskProfile][input.strategyPhase];
  if (input.strategyPhase === "Passive / Boglehead" && input.assetCategory !== "fund") {
    return 5;
  }

  return allocation;
}

function buildStrategyTicket(input: {
  request: ResearchRequest;
  assetCategory: AssetCategory;
  sources: SourceRecord[];
}): StrategyTicket {
  const allocationPercent = getAllocationPercent({
    strategyPhase: input.request.strategyPhase,
    riskProfile: input.request.riskProfile,
    assetCategory: input.assetCategory,
  });
  const estimatedCapital = round((input.request.portfolioSize * allocationPercent) / 100, 2);

  const commonWarnings = [
    "Review before placing any trade.",
    "Confirm live price, spread, liquidity, and news.",
    "Do not enter before a major binary event unless that is intentional.",
    "Define max loss before entry.",
  ];

  const strategySpecificWarnings =
    input.request.strategyPhase === "Options Income" ||
    input.request.strategyPhase === "Hedge / Downside Protection"
      ? [OPTIONS_CHAIN_WARNING]
      : [];

  const sourcesUsed = input.sources
    .filter((source) => source.status === "ok")
    .map((source) => source.label);

  const commonEntryRules = [
    "Confirm the live quote still matches the research snapshot.",
    "Stage entries instead of using a single all-in fill.",
    "Skip the setup if liquidity is thin or the thesis changed.",
  ];

  const strategyEntryRules: Record<ResearchRequest["strategyPhase"], string[]> = {
    "Long-Term Compounder": [
      "Prefer scaling in across multiple sessions rather than chasing a spike.",
      "Re-check the latest filing set before adding a full-size position.",
    ],
    "Short-Term Tactical": [
      "Wait for price and volume confirmation before entering a full-size tactical trade.",
      "Avoid opening the position if the setup is already extended from the 50-day trend line.",
    ],
    "Options Income": [
      "Do not size an options income structure until a live chain provider is connected and manually reviewed.",
      "Use only defined-risk or covered structures after checking bid/ask spread and open interest.",
    ],
    "Hedge / Downside Protection": [
      "Size hedge cost as insurance, not a conviction trade.",
      "Confirm hedge tenor, max loss, and event timing before entry.",
    ],
    "Passive / Boglehead": [
      "Prefer broad, low-cost diversified funds over concentrated single-stock exposure.",
      "Use a simple staged contribution plan instead of timing every short-term move.",
    ],
  };

  const strategyExitRules: Record<ResearchRequest["strategyPhase"], string[]> = {
    "Long-Term Compounder": [
      "Reduce only if the fundamental thesis breaks or position size grows beyond plan.",
      "Review after major earnings or filing changes rather than reacting to every daily move.",
    ],
    "Short-Term Tactical": [
      "Cut risk quickly if price action breaks the setup or invalidates the catalyst window.",
      "Take partial profits into strength rather than assuming the entire move will persist.",
    ],
    "Options Income": [
      "Exit if spread liquidity deteriorates or assignment risk changes the original plan.",
      "Close early if max-risk assumptions or implied volatility change materially.",
    ],
    "Hedge / Downside Protection": [
      "Remove or resize the hedge once the specific downside event has passed.",
      "Do not let hedge cost drift beyond the intended insurance budget.",
    ],
    "Passive / Boglehead": [
      "Rebalance on a simple schedule or material drift threshold, not short-term noise.",
      "Avoid converting a passive sleeve into a tactical trade because of headlines.",
    ],
  };

  const preferredStructureMap: Record<ResearchRequest["strategyPhase"], string> = {
    "Long-Term Compounder": "Manual cash equity position built in tranches after due diligence review.",
    "Short-Term Tactical": "Manual starter position with pre-defined risk and catalyst window.",
    "Options Income": "No live options structure generated. Manual defined-risk review required.",
    "Hedge / Downside Protection": "Manual hedge review only. Protective puts or collars require live chain checks.",
    "Passive / Boglehead":
      input.assetCategory === "fund"
        ? "Broad diversified ETF sleeve with simple rebalancing."
        : "Single-stock exposure is not ideal for a passive/Boglehead sleeve; prefer a diversified ETF instead.",
  };

  return {
    ticker: input.request.ticker.toUpperCase(),
    strategyPhase: input.request.strategyPhase,
    riskProfile: input.request.riskProfile,
    estimatedCapital,
    allocationPercent,
    positionSizing:
      input.request.strategyPhase === "Passive / Boglehead" && input.assetCategory !== "fund"
        ? "This is capped as a small placeholder because concentrated single-stock exposure does not fit a passive/Boglehead sleeve."
        : `Use approximately ${allocationPercent}% of portfolio capital only after manual review, and consider splitting the entry into at least two tranches.`,
    entryRules: [...commonEntryRules, ...strategyEntryRules[input.request.strategyPhase]],
    exitRules: strategyExitRules[input.request.strategyPhase],
    preferredStructure: preferredStructureMap[input.request.strategyPhase],
    riskWarnings: [...commonWarnings, ...strategySpecificWarnings],
    sourcesUsed,
  };
}

function buildReportText(input: {
  request: ResearchRequest;
  companyName: string;
  assetCategory: AssetCategory;
  quote: QuoteSnapshot;
  fundamentals: FundamentalsSnapshot;
  technicals: TechnicalSnapshot;
  dueDiligence: DueDiligenceSnapshot;
  ticket: StrategyTicket;
  score: ReturnType<typeof scoreResearchCandidate>;
}): ResearchResponse["report"] {
  const candidateType =
    input.request.strategyPhase === "Passive / Boglehead"
      ? "portfolio-fit candidate"
      : "research candidate";

  const thesis =
    input.request.strategyPhase === "Passive / Boglehead"
      ? `${input.companyName} is being reviewed for a passive allocation. Diversification, fees, liquidity, and fit with the overall portfolio matter more than short-term momentum.`
      : `${input.companyName} screens as a ${candidateType} because the live quote, core fundamentals, and technical snapshot produce a deterministic score of ${input.score.total}/100.`;

  const summary =
    `This screens as a ${candidateType} for ${input.request.strategyPhase}, not a trade instruction. ` +
    `Current risk label is ${input.score.riskLabel}. Manual review is still required before any action.`;

  const bullCase = [
    `Technical trend is ${input.technicals.trend.toLowerCase()} with a setup score of ${input.technicals.setupQuality}/100.`,
    input.fundamentals.revenueTrend,
    input.fundamentals.valuationView,
  ];

  const bearCase = [
    input.dueDiligence.riskReview,
    input.quote.price === null
      ? "Live quote data is unavailable, which lowers confidence and requires a manual price check."
      : "Any new headline, earnings surprise, or liquidity change can invalidate the snapshot quickly.",
    input.request.strategyPhase === "Passive / Boglehead" && input.assetCategory !== "fund"
      ? "This is not a natural passive/Boglehead fit because it is concentrated single-stock exposure."
      : "Some diligence items remain manual because the MVP does not yet include news, peer comps, or an options chain provider.",
  ];

  const baseCase =
    `Base case: treat ${input.request.ticker.toUpperCase()} as a manual-review setup with approximately ${input.ticket.allocationPercent}% sizing, ` +
    "then re-check live data, filings, and catalysts before entering anything.";

  const action =
    "Consider reviewing this setup manually. Confirm live price, spread, liquidity, news flow, and the latest filings before placing any trade.";

  return {
    summary,
    thesis,
    bullCase,
    bearCase,
    baseCase,
    action,
    score: input.score.total,
    risk: input.score.riskLabel,
  };
}

function dedupeSources(sources: SourceRecord[]): SourceRecord[] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = `${source.label}|${source.status}|${source.url ?? ""}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function buildResearchResponse(
  input: BuildResearchResponseInput,
): ResearchResponse {
  const retrievedAt = isoNow();
  const assetCategory = inferAssetCategory(input.overviewResult.data);
  const quote = buildQuoteSnapshot(
    input.quoteResult,
    input.dailySeriesResult.data,
    retrievedAt,
  );
  const fundamentals = buildFundamentalsSnapshot(input.overviewResult);
  const technicals = buildTechnicalSnapshot(input.dailySeriesResult);
  const options = buildOptionsPlaceholder(input.request.strategyPhase);
  const filings = buildFilingSnapshot(input.secResult);
  const companyName = fundamentals.name !== "Unknown" ? fundamentals.name : input.request.ticker.toUpperCase();
  const dueDiligence = buildDueDiligence({
    assetCategory,
    ticker: input.request.ticker,
    fundamentals,
    technicals,
    filings,
    quote,
  });
  const sources = dedupeSources([
    input.quoteResult.source,
    input.overviewResult.source,
    input.dailySeriesResult.source,
    input.secResult.source,
    ...(input.secResult.sources ?? []),
    ...(input.sentiment?.sources ?? []),
    {
      label: "StockScreening deterministic scoring engine",
      status: "ok",
      retrievedAt,
    },
  ]);
  const ticket = buildStrategyTicket({
    request: input.request,
    assetCategory,
    sources,
  });
  const score = scoreResearchCandidate({
    ticker: input.request.ticker,
    strategyPhase: input.request.strategyPhase,
    assetCategory,
    quote,
    fundamentals,
    technicals,
  });

  // Sentiment consensus applies a bounded adjustment (±8 max, confidence-scaled)
  // on top of the deterministic fundamental/technical score — never instead of it.
  const sentimentAdjustment = input.sentiment?.consensus.scoreAdjustment ?? 0;
  if (sentimentAdjustment !== 0) {
    score.total = Math.max(0, Math.min(100, score.total + sentimentAdjustment));
  }

  const report = buildReportText({
    request: input.request,
    companyName,
    assetCategory,
    quote,
    fundamentals,
    technicals,
    dueDiligence,
    ticket,
    score,
  });

  const priceHistory = buildPriceHistory(input.dailySeriesResult.data);

  return {
    ticker: input.request.ticker.toUpperCase(),
    companyName,
    retrievedAt,
    prompt: input.request.prompt,
    quote,
    fundamentals,
    technicals,
    options,
    filings,
    dueDiligence,
    report,
    ticket,
    sources,
    priceHistory,
    sentiment: input.sentiment,
  };
}
