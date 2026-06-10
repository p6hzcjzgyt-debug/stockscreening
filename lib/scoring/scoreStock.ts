import type {
  AssetCategory,
  FundamentalsSnapshot,
  QuoteSnapshot,
  ReportRisk,
  StrategyPhase,
  TechnicalSnapshot,
} from "@/lib/types";

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function averageScore(values: Array<number | null>): number {
  const valid = values.filter((value): value is number => value !== null);
  if (!valid.length) {
    return 40;
  }

  return clampScore(valid.reduce((sum, value) => sum + value, 0) / valid.length);
}

function bandScore(
  value: number | null,
  bands: Array<{ test: (candidate: number) => boolean; score: number }>,
  fallback = 45,
): number {
  if (value === null) {
    return fallback;
  }

  const matched = bands.find((band) => band.test(value));
  return matched ? matched.score : fallback;
}

function revenueTrendScore(revenueTrend: string): number {
  const normalized = revenueTrend.toLowerCase();
  if (normalized.includes("accelerating")) {
    return 78;
  }
  if (normalized.includes("stable")) {
    return 65;
  }
  if (normalized.includes("slowing")) {
    return 45;
  }
  return 40;
}

function scoreValuation(fundamentals: FundamentalsSnapshot): number {
  return averageScore([
    bandScore(fundamentals.peRatio, [
      { test: (value) => value > 0 && value <= 20, score: 82 },
      { test: (value) => value <= 30, score: 70 },
      { test: (value) => value <= 45, score: 55 },
      { test: () => true, score: 38 },
    ]),
    bandScore(fundamentals.priceToSales, [
      { test: (value) => value <= 4, score: 80 },
      { test: (value) => value <= 8, score: 66 },
      { test: (value) => value <= 15, score: 48 },
      { test: () => true, score: 35 },
    ]),
    bandScore(fundamentals.pegRatio, [
      { test: (value) => value > 0 && value <= 1.5, score: 78 },
      { test: (value) => value <= 2.5, score: 64 },
      { test: () => true, score: 42 },
    ]),
    bandScore(fundamentals.evToEbitda ?? null, [
      { test: (value) => value > 0 && value <= 12, score: 76 },
      { test: (value) => value <= 18, score: 62 },
      { test: () => true, score: 44 },
    ]),
  ]);
}

function scoreBusinessQuality(fundamentals: FundamentalsSnapshot): number {
  return averageScore([
    bandScore(fundamentals.profitMargin, [
      { test: (value) => value >= 0.2, score: 82 },
      { test: (value) => value >= 0.1, score: 72 },
      { test: (value) => value > 0, score: 58 },
      { test: () => true, score: 35 },
    ]),
    bandScore(fundamentals.operatingMargin, [
      { test: (value) => value >= 0.2, score: 80 },
      { test: (value) => value >= 0.1, score: 70 },
      { test: (value) => value > 0, score: 55 },
      { test: () => true, score: 32 },
    ]),
    bandScore(fundamentals.returnOnEquity, [
      { test: (value) => value >= 0.2, score: 82 },
      { test: (value) => value >= 0.12, score: 72 },
      { test: (value) => value > 0, score: 58 },
      { test: () => true, score: 34 },
    ]),
    revenueTrendScore(fundamentals.revenueTrend),
  ]);
}

function scoreTechnicalSetup(technicals: TechnicalSnapshot): number {
  const trendScore =
    technicals.trend === "Bullish"
      ? 78
      : technicals.trend === "Neutral"
        ? 58
        : technicals.trend === "Bearish"
          ? 35
          : 42;

  const volatilityModifier =
    technicals.volatility === "Low"
      ? 8
      : technicals.volatility === "Moderate"
        ? 2
        : technicals.volatility === "High"
          ? -10
          : -4;

  return clampScore((trendScore * 0.55) + (technicals.setupQuality * 0.45) + volatilityModifier);
}

function scoreRisk(
  fundamentals: FundamentalsSnapshot,
  technicals: TechnicalSnapshot,
): number {
  return averageScore([
    bandScore(fundamentals.beta, [
      { test: (value) => value <= 1, score: 82 },
      { test: (value) => value <= 1.3, score: 68 },
      { test: (value) => value <= 1.8, score: 54 },
      { test: () => true, score: 35 },
    ]),
    technicals.volatility === "Low"
      ? 80
      : technicals.volatility === "Moderate"
        ? 64
        : technicals.volatility === "High"
          ? 38
          : 45,
    bandScore(fundamentals.currentRatio ?? null, [
      { test: (value) => value >= 1.5, score: 78 },
      { test: (value) => value >= 1, score: 64 },
      { test: () => true, score: 40 },
    ]),
    bandScore(fundamentals.debtToEquity ?? null, [
      { test: (value) => value >= 0 && value <= 0.5, score: 80 },
      { test: (value) => value <= 1.25, score: 64 },
      { test: () => true, score: 42 },
    ]),
  ]);
}

function scoreCatalyst(quote: QuoteSnapshot, technicals: TechnicalSnapshot): number {
  const volumeScore =
    quote.volumeStatus === "Above average"
      ? 78
      : quote.volumeStatus === "Normal"
        ? 64
        : quote.volumeStatus === "Below average"
          ? 44
          : 50;

  const moveScore =
    quote.changePercent === null
      ? 48
      : Math.abs(quote.changePercent) >= 3
        ? 72
        : Math.abs(quote.changePercent) >= 1
          ? 62
          : 52;

  const trendModifier =
    technicals.trend === "Bullish" || technicals.trend === "Bearish" ? 6 : 0;

  return clampScore((volumeScore * 0.55) + (moveScore * 0.45) + trendModifier);
}

function scoreDiversification(
  assetCategory: AssetCategory,
  ticker: string,
  strategyPhase: StrategyPhase,
): number {
  const normalizedTicker = ticker.toUpperCase();
  const broadMarketFunds = new Set(["SPY", "VOO", "VTI", "IVV", "VT", "ITOT", "BND", "AGG"]);

  if (strategyPhase !== "Passive / Boglehead") {
    return assetCategory === "fund" ? 68 : 34;
  }

  if (assetCategory !== "fund") {
    return 18;
  }

  return broadMarketFunds.has(normalizedTicker) ? 88 : 72;
}

function scoreFees(fundamentals: FundamentalsSnapshot, assetCategory: AssetCategory): number {
  if (assetCategory !== "fund") {
    return 36;
  }

  return bandScore(fundamentals.expenseRatio ?? null, [
    { test: (value) => value <= 0.1, score: 88 },
    { test: (value) => value <= 0.25, score: 76 },
    { test: (value) => value <= 0.6, score: 58 },
    { test: () => true, score: 38 },
  ]);
}

function scoreLiquidity(quote: QuoteSnapshot): number {
  if (quote.volumeStatus === "Above average") {
    return 82;
  }
  if (quote.volumeStatus === "Normal") {
    return 72;
  }
  if (quote.volumeStatus === "Below average") {
    return 48;
  }
  return 52;
}

function deriveRiskLabel(riskScore: number): ReportRisk {
  if (riskScore >= 72) {
    return "Low";
  }
  if (riskScore >= 55) {
    return "Medium";
  }
  return "High";
}

export type ScoreBreakdown = {
  valuation: number;
  businessQuality: number;
  technicalSetup: number;
  risk: number;
  catalyst: number;
  diversification: number;
  fees: number;
  liquidity: number;
  total: number;
  riskLabel: ReportRisk;
};

export function scoreResearchCandidate(input: {
  ticker: string;
  strategyPhase: StrategyPhase;
  assetCategory: AssetCategory;
  quote: QuoteSnapshot;
  fundamentals: FundamentalsSnapshot;
  technicals: TechnicalSnapshot;
}): ScoreBreakdown {
  const valuation = scoreValuation(input.fundamentals);
  const businessQuality = scoreBusinessQuality(input.fundamentals);
  const technicalSetup = scoreTechnicalSetup(input.technicals);
  const risk = scoreRisk(input.fundamentals, input.technicals);
  const catalyst = scoreCatalyst(input.quote, input.technicals);
  const diversification = scoreDiversification(
    input.assetCategory,
    input.ticker,
    input.strategyPhase,
  );
  const fees = scoreFees(input.fundamentals, input.assetCategory);
  const liquidity = scoreLiquidity(input.quote);

  const totals: Record<StrategyPhase, number> = {
    "Long-Term Compounder":
      (businessQuality * 0.35) +
      (valuation * 0.25) +
      (risk * 0.2) +
      (technicalSetup * 0.1) +
      (catalyst * 0.1),
    "Short-Term Tactical":
      (technicalSetup * 0.35) +
      (risk * 0.25) +
      (catalyst * 0.2) +
      (valuation * 0.1) +
      (businessQuality * 0.1),
    "Options Income":
      (risk * 0.3) +
      (technicalSetup * 0.2) +
      (catalyst * 0.2) +
      (valuation * 0.15) +
      (businessQuality * 0.15),
    "Hedge / Downside Protection":
      (risk * 0.4) +
      (technicalSetup * 0.25) +
      (catalyst * 0.15) +
      (valuation * 0.1) +
      (businessQuality * 0.1),
    "Passive / Boglehead":
      (diversification * 0.35) +
      (fees * 0.2) +
      (risk * 0.2) +
      (liquidity * 0.15) +
      (valuation * 0.1),
  };

  const total = clampScore(totals[input.strategyPhase]);
  return {
    valuation,
    businessQuality,
    technicalSetup,
    risk,
    catalyst,
    diversification,
    fees,
    liquidity,
    total,
    riskLabel: deriveRiskLabel(risk),
  };
}
