export const RISK_PROFILES = [
  "Conservative",
  "Moderate",
  "Aggressive",
] as const;

export const STRATEGY_PHASES = [
  "Long-Term Compounder",
  "Short-Term Tactical",
  "Options Income",
  "Hedge / Downside Protection",
  "Passive / Boglehead",
] as const;

export type RiskProfile = (typeof RISK_PROFILES)[number];
export type StrategyPhase = (typeof STRATEGY_PHASES)[number];
export type VolumeStatus =
  | "Below average"
  | "Normal"
  | "Above average"
  | "Unknown";
export type TechnicalTrend = "Bullish" | "Neutral" | "Bearish" | "Unknown";
export type VolatilityProfile = "Low" | "Moderate" | "High" | "Unknown";
export type ReportRisk = "Low" | "Medium" | "High";
export type AssetCategory = "stock" | "fund";

export type SourceRecord = {
  label: string;
  status: string;
  url?: string;
  retrievedAt?: string;
};

export type ResearchRequest = {
  ticker: string;
  prompt?: string;
  portfolioSize: number;
  riskProfile: RiskProfile;
  strategyPhase: StrategyPhase;
};

export type QuoteSnapshot = {
  price: number | null;
  changePercent: number | null;
  volume: number | null;
  volumeStatus: VolumeStatus;
  timestamp: string;
  source: string;
};

export type FundamentalsSnapshot = {
  name: string;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  peRatio: number | null;
  pegRatio: number | null;
  priceToSales: number | null;
  profitMargin: number | null;
  operatingMargin: number | null;
  returnOnEquity: number | null;
  revenueTTM: number | null;
  beta: number | null;
  revenueTrend: string;
  marginTrend: string;
  valuationView: string;
  balanceSheetView: string;
  source: string;
  expenseRatio?: number | null;
  evToEbitda?: number | null;
  debtToEquity?: number | null;
  currentRatio?: number | null;
  assetType?: string | null;
  description?: string | null;
};

export type TechnicalSnapshot = {
  trend: TechnicalTrend;
  volatility: VolatilityProfile;
  setupQuality: number;
  movingAverage50: number | null;
  movingAverage200: number | null;
  latestClose: number | null;
  source: string;
};

export type OptionsSnapshot = {
  available: boolean;
  structure: string;
  riskNote: string;
  source: string;
};

export type FilingSnapshot = {
  cik: string | null;
  latest10KUrl: string | null;
  latest10QUrl: string | null;
  source: string;
};

export type DueDiligenceSnapshot = {
  businessQuality: string;
  financialStrength: string;
  valuation: string;
  catalysts: string;
  riskReview: string;
};

export type ReportSnapshot = {
  summary: string;
  thesis: string;
  bullCase: string[];
  bearCase: string[];
  baseCase: string;
  action: string;
  score: number;
  risk: ReportRisk;
};

export type StrategyTicket = {
  ticker: string;
  strategyPhase: string;
  riskProfile: string;
  estimatedCapital: number;
  allocationPercent: number;
  positionSizing: string;
  entryRules: string[];
  exitRules: string[];
  preferredStructure: string;
  riskWarnings: string[];
  sourcesUsed: string[];
};

export type PricePoint = {
  date: string;
  close: number;
  volume: number | null;
};

export type PriceHistory = {
  points: PricePoint[];
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
};

export type SentimentDirection =
  | "Bullish"
  | "Bearish"
  | "Neutral"
  | "Mixed"
  | "Unknown";

export type SentimentConfidence = "High" | "Medium" | "Low";

export type NewsArticle = {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  /** Ticker-specific sentiment score from the provider, roughly -1..1. */
  sentimentScore: number | null;
  sentimentLabel: string | null;
  /** How relevant the article is to the requested ticker, 0..1. */
  relevance: number | null;
};

export type NewsSentimentData = {
  articles: NewsArticle[];
  /** Relevance-weighted average sentiment, -1..1. */
  averageScore: number | null;
  articleCount: number;
};

export type RetailSentimentData = {
  bullishCount: number;
  bearishCount: number;
  /** Messages that carried an explicit bullish/bearish tag. */
  taggedCount: number;
  /** Total messages sampled from the stream. */
  messageCount: number;
  /** Bullish share of tagged messages, 0..100. */
  bullishPercent: number | null;
};

export type RedditPost = {
  title: string;
  url: string;
  upvotes: number;
  subreddit: string;
};

export type RedditSentimentData = {
  postCount: number;
  bullishSignals: number;
  bearishSignals: number;
  /** Naive keyword tone score, -1..1. */
  toneScore: number | null;
  topPosts: RedditPost[];
};

export type SentimentBreakdownEntry = {
  source: string;
  direction: SentimentDirection;
  /** Normalized source score, -100..100. Null when the source had no usable data. */
  score: number | null;
  weight: number;
  detail: string;
};

export type SentimentConsensus = {
  direction: SentimentDirection;
  /** Weighted consensus, -100 (max bearish) .. 100 (max bullish). */
  score: number;
  confidence: SentimentConfidence;
  confidenceNote: string;
  sourcesUsed: number;
  breakdown: SentimentBreakdownEntry[];
  /** Bounded adjustment applied to the 0-100 research score. */
  scoreAdjustment: number;
};

export type SentimentSnapshot = {
  consensus: SentimentConsensus;
  news: NewsSentimentData | null;
  retail: RetailSentimentData | null;
  reddit: RedditSentimentData | null;
  sources: SourceRecord[];
};

export type ResearchResponse = {
  ticker: string;
  companyName: string;
  retrievedAt: string;
  prompt?: string;
  quote: QuoteSnapshot;
  fundamentals: FundamentalsSnapshot;
  technicals: TechnicalSnapshot;
  options: OptionsSnapshot;
  filings: FilingSnapshot;
  dueDiligence: DueDiligenceSnapshot;
  report: ReportSnapshot;
  ticket: StrategyTicket;
  sources: SourceRecord[];
  priceHistory: PriceHistory;
  /** AI-generated analyst narrative. Present only when OPENAI_API_KEY is configured. */
  narrative?: string;
  /** Sentiment consensus from news + retail investor sources. */
  sentiment?: SentimentSnapshot;
};

export type ProviderResult<T> = {
  data: T | null;
  source: SourceRecord;
};

export type AlphaVantageQuoteData = {
  symbol: string;
  price: number | null;
  changePercent: number | null;
  volume: number | null;
  latestTradingDay: string | null;
};

export type AlphaVantageOverviewData = {
  name: string | null;
  assetType: string | null;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  peRatio: number | null;
  pegRatio: number | null;
  priceToSales: number | null;
  profitMargin: number | null;
  operatingMargin: number | null;
  returnOnEquity: number | null;
  revenueTTM: number | null;
  beta: number | null;
  evToEbitda: number | null;
  quarterlyRevenueGrowthYoY: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  expenseRatio: number | null;
  description: string | null;
};

export type AlphaVantageDailyPoint = {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

export type SecFilingsData = {
  cik: string | null;
  latest10KUrl: string | null;
  latest10QUrl: string | null;
};
