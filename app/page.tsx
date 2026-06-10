"use client";

import {
  startTransition,
  useDeferredValue,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  PricePoint,
  ResearchRequest,
  ResearchResponse,
  RiskProfile,
  SentimentDirection,
  SourceRecord,
  StrategyPhase,
} from "@/lib/types";
import { RISK_PROFILES, STRATEGY_PHASES } from "@/lib/types";
import {
  formatCompactCurrency,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "@/lib/utils/number";

const USE_MOCK_BACKEND = false;

const sampleIdeas = [
  "Review AMD for a 3-month tactical options setup.",
  "Check VTI as a passive core holding for a moderate-risk portfolio.",
  "Review JPM as a long-term compounder with valuation discipline.",
  "Assess SPY as a hedge-aware tactical swing candidate.",
];

const dataSources = [
  {
    label: "Alpha Vantage",
    detail: "Global quote, overview fundamentals, and daily price history.",
  },
  {
    label: "SEC EDGAR",
    detail: "Ticker-to-CIK lookup plus latest 10-K and 10-Q links.",
  },
  {
    label: "StockScreening scoring engine",
    detail: "Deterministic scoring before any report language is generated.",
  },
];

const stockDueDiligence = [
  "Business Quality",
  "Financial Strength",
  "Valuation",
  "Catalysts",
  "Risk Review",
];

const fundDueDiligence = [
  "Process",
  "People / Sponsor",
  "Performance",
  "Price",
  "Portfolio Fit",
];

const views = [
  "Overview",
  "Research Report",
  "Sentiment",
  "Due Diligence",
  "Strategy Ticket",
  "Sources",
] as const;

type ViewName = (typeof views)[number];

const TIME_RANGES = ["1M", "3M", "6M", "YTD", "1Y", "5Y"] as const;
type TimeRange = (typeof TIME_RANGES)[number];

const RANGE_DAYS: Record<TimeRange, number | "ytd" | "all"> = {
  "1M": 22,
  "3M": 66,
  "6M": 132,
  YTD: "ytd",
  "1Y": 252,
  "5Y": "all",
};

function buildMockBackendReport(payload: ResearchRequest): ResearchResponse {
  const retrievedAt = new Date().toISOString();
  return {
    ticker: payload.ticker.toUpperCase(),
    companyName: `${payload.ticker.toUpperCase()} Mock Placeholder`,
    retrievedAt,
    prompt: payload.prompt,
    quote: {
      price: null,
      changePercent: null,
      volume: null,
      volumeStatus: "Unknown",
      timestamp: retrievedAt,
      source: "Mock backend placeholder",
    },
    fundamentals: {
      name: `${payload.ticker.toUpperCase()} Mock Placeholder`,
      sector: null,
      industry: null,
      marketCap: null,
      peRatio: null,
      pegRatio: null,
      priceToSales: null,
      profitMargin: null,
      operatingMargin: null,
      returnOnEquity: null,
      revenueTTM: null,
      beta: null,
      revenueTrend: "Mock mode enabled. No live data retrieved.",
      marginTrend: "Mock mode enabled. No live data retrieved.",
      valuationView: "Mock mode enabled. No live valuation data retrieved.",
      balanceSheetView: "Mock mode enabled. No live balance-sheet data retrieved.",
      source: "Mock backend placeholder",
    },
    technicals: {
      trend: "Unknown",
      volatility: "Unknown",
      setupQuality: 0,
      movingAverage50: null,
      movingAverage200: null,
      latestClose: null,
      source: "Mock backend placeholder",
    },
    options: {
      available: false,
      structure: "Mock mode enabled. No live options data retrieved.",
      riskNote: "Mock mode enabled. No live options data retrieved.",
      source: "Mock backend placeholder",
    },
    filings: {
      cik: null,
      latest10KUrl: null,
      latest10QUrl: null,
      source: "Mock backend placeholder",
    },
    dueDiligence: {
      businessQuality: "Mock mode enabled. No live due diligence output retrieved.",
      financialStrength: "Mock mode enabled. No live due diligence output retrieved.",
      valuation: "Mock mode enabled. No live due diligence output retrieved.",
      catalysts: "Mock mode enabled. No live due diligence output retrieved.",
      riskReview: "Mock mode enabled. No live due diligence output retrieved.",
    },
    report: {
      summary: "Mock mode enabled. No live report was generated.",
      thesis: "Mock mode enabled. No live report was generated.",
      bullCase: ["Mock mode enabled."],
      bearCase: ["Mock mode enabled."],
      baseCase: "Mock mode enabled.",
      action: "Mock mode enabled.",
      score: 0,
      risk: "High",
    },
    ticket: {
      ticker: payload.ticker.toUpperCase(),
      strategyPhase: payload.strategyPhase,
      riskProfile: payload.riskProfile,
      estimatedCapital: 0,
      allocationPercent: 0,
      positionSizing: "Mock mode enabled. No live strategy ticket was generated.",
      entryRules: ["Mock mode enabled."],
      exitRules: ["Mock mode enabled."],
      preferredStructure: "Mock mode enabled.",
      riskWarnings: ["Mock mode enabled."],
      sourcesUsed: [],
    },
    sources: [
      {
        label: "Mock backend placeholder",
        status: "ok",
        retrievedAt,
      },
    ],
    priceHistory: { points: [], fiftyTwoWeekHigh: null, fiftyTwoWeekLow: null },
  };
}

async function requestResearchReport(
  payload: ResearchRequest,
): Promise<ResearchResponse> {
  if (USE_MOCK_BACKEND) {
    return buildMockBackendReport(payload);
  }

  const response = await fetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorPayload = (await response.json().catch(() => null)) as
      | { error?: string }
      | null;
    throw new Error(
      errorPayload?.error ?? "Research request failed. Please try again.",
    );
  }

  return (await response.json()) as ResearchResponse;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Data unavailable";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatChartDate(value: string, range: TimeRange): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (range === "1M" || range === "3M") {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(date);
  }
  if (range === "5Y") {
    return new Intl.DateTimeFormat("en-US", { year: "numeric" }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "2-digit",
  }).format(date);
}

function displayPercent(value: number | null, ratio = false, fallback = "—"): string {
  return formatPercent(value, {
    ratio,
    fallback,
    maximumFractionDigits: 2,
  });
}

function displayText(
  value: string | null | undefined,
  fallback = "Data unavailable",
): string {
  return value && value.trim() ? value : fallback;
}

function filterPriceHistory(
  points: PricePoint[],
  range: TimeRange,
): PricePoint[] {
  if (!points.length) return [];
  const setting = RANGE_DAYS[range];
  if (setting === "all") return points;
  if (setting === "ytd") {
    const year = new Date().getFullYear();
    return points.filter((point) => point.date.startsWith(String(year)));
  }
  return points.slice(-setting);
}

function buildTicketText(report: ResearchResponse): string {
  const lines = [
    `StockScreening Manual Strategy Ticket`,
    `Ticker: ${report.ticket.ticker}`,
    `Company: ${report.companyName}`,
    `Retrieved At: ${report.retrievedAt}`,
    `Strategy Phase: ${report.ticket.strategyPhase}`,
    `Risk Profile: ${report.ticket.riskProfile}`,
    `Estimated Capital: ${report.ticket.estimatedCapital}`,
    `Allocation Percent: ${report.ticket.allocationPercent}%`,
    "",
    `Summary: ${report.report.summary}`,
    `Thesis: ${report.report.thesis}`,
    "",
    `Position Sizing: ${report.ticket.positionSizing}`,
    `Preferred Structure: ${report.ticket.preferredStructure}`,
    "",
    `Entry Rules:`,
    ...report.ticket.entryRules.map((rule) => `- ${rule}`),
    "",
    `Exit Rules:`,
    ...report.ticket.exitRules.map((rule) => `- ${rule}`),
    "",
    `Risk Warnings:`,
    ...report.ticket.riskWarnings.map((warning) => `- ${warning}`),
    "",
    `Sources Used:`,
    ...report.sources.map(
      (source) =>
        `- ${source.label} | status=${source.status}${source.url ? ` | ${source.url}` : ""}`,
    ),
  ];

  return lines.join("\n");
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "live" | "warn" | "up" | "down";
}) {
  return <span className={`statusBadge ${tone}`}>{label}</span>;
}

function Panel({
  title,
  eyebrow,
  children,
  flush,
}: {
  title?: string;
  eyebrow?: string;
  children: ReactNode;
  flush?: boolean;
}) {
  return (
    <section className={`panelCard ${flush ? "flush" : ""}`}>
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      {title ? <h3>{title}</h3> : null}
      <div className="panelBody">{children}</div>
    </section>
  );
}

function StatTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "up" | "down" | "neutral";
}) {
  return (
    <div className={`statTile ${tone ?? "neutral"}`}>
      <span className="statLabel">{label}</span>
      <strong className="statValue">{value}</strong>
      {hint ? <small className="statHint">{hint}</small> : null}
    </div>
  );
}

function SourceList({ sources }: { sources: SourceRecord[] }) {
  return (
    <div className="sourceList">
      {sources.map((source) => (
        <div
          className="sourceRow"
          key={`${source.label}-${source.url ?? source.status}`}
        >
          <div>
            <strong>{source.label}</strong>
            <p>
              {source.url ? (
                <a href={source.url}>{source.url}</a>
              ) : (
                "No source URL provided"
              )}
            </p>
          </div>
          <div className="sourceMeta">
            <StatusBadge
              label={source.status}
              tone={
                source.status === "ok"
                  ? "live"
                  : source.status.includes("missing")
                    ? "warn"
                    : "neutral"
              }
            />
            <small>
              {source.retrievedAt
                ? formatDateTime(source.retrievedAt)
                : "Data unavailable"}
            </small>
          </div>
        </div>
      ))}
    </div>
  );
}

function sentimentTone(
  direction: SentimentDirection,
): "up" | "down" | "warn" | "neutral" {
  if (direction === "Bullish") return "up";
  if (direction === "Bearish") return "down";
  if (direction === "Mixed") return "warn";
  return "neutral";
}

function SentimentGauge({ score }: { score: number }) {
  // Map -100..100 to 0..100% position.
  const position = (score + 100) / 2;
  return (
    <div className="sentimentGauge">
      <div className="gaugeTrack">
        <div className="gaugeMarker" style={{ left: `${position}%` }} />
      </div>
      <div className="gaugeLabels">
        <span>Bearish −100</span>
        <span>0</span>
        <span>+100 Bullish</span>
      </div>
    </div>
  );
}

function SentimentMiniBar({ score }: { score: number | null }) {
  if (score === null) {
    return <span className="miniBarEmpty">no data</span>;
  }
  const width = Math.abs(score) / 2; // max 50% of track
  return (
    <div className="miniBar">
      <div
        className={`miniBarFill ${score >= 0 ? "up" : "down"}`}
        style={{
          width: `${width}%`,
          [score >= 0 ? "left" : "right"]: "50%",
        }}
      />
      <div className="miniBarCenter" />
    </div>
  );
}

function EmptyWorkspace({ title, body }: { title: string; body: string }) {
  return (
    <div className="emptyWorkspace">
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

function PriceChart({
  points,
  range,
  isUp,
}: {
  points: PricePoint[];
  range: TimeRange;
  isUp: boolean;
}) {
  const stroke = isUp ? "var(--up)" : "var(--down)";
  const fill = isUp ? "var(--up-soft)" : "var(--down-soft)";

  if (!points.length) {
    return (
      <div className="chartEmpty">
        <strong>Price history unavailable.</strong>
        <br />
        Alpha Vantage&apos;s free tier limits the daily time-series call.
        If you&apos;ve already run a few tickers today, you&apos;re likely
        rate-limited — wait 24h or upgrade your key.
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={320}>
      <AreaChart
        data={points}
        margin={{ top: 10, right: 12, bottom: 0, left: 0 }}
      >
        <defs>
          <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity={0.25} />
            <stop offset="100%" stopColor={stroke} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 11, fill: "var(--ink-muted)" }}
          tickFormatter={(value: string) => formatChartDate(value, range)}
          minTickGap={32}
          axisLine={{ stroke: "var(--line)" }}
          tickLine={false}
        />
        <YAxis
          domain={["auto", "auto"]}
          tick={{ fontSize: 11, fill: "var(--ink-muted)" }}
          tickFormatter={(value: number) => `$${value.toFixed(0)}`}
          width={56}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          contentStyle={{
            background: "var(--panel)",
            border: "1px solid var(--line-strong)",
            borderRadius: 10,
            fontSize: 12,
            boxShadow: "var(--shadow)",
          }}
          formatter={(value: number) => [
            `$${value.toFixed(2)}`,
            "Close",
          ]}
          labelFormatter={(label: string) => formatDateTime(label).split(",")[0]}
        />
        <Area
          type="monotone"
          dataKey="close"
          stroke={stroke}
          strokeWidth={2}
          fill="url(#priceFill)"
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function VolumeChart({
  points,
  range,
}: {
  points: PricePoint[];
  range: TimeRange;
}) {
  if (!points.length) {
    return null;
  }
  return (
    <ResponsiveContainer width="100%" height={120}>
      <BarChart
        data={points}
        margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: "var(--ink-muted)" }}
          tickFormatter={(value: string) => formatChartDate(value, range)}
          minTickGap={32}
          axisLine={{ stroke: "var(--line)" }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 10, fill: "var(--ink-muted)" }}
          tickFormatter={(value: number) =>
            value >= 1_000_000
              ? `${(value / 1_000_000).toFixed(0)}M`
              : `${(value / 1_000).toFixed(0)}K`
          }
          width={56}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          contentStyle={{
            background: "var(--panel)",
            border: "1px solid var(--line-strong)",
            borderRadius: 10,
            fontSize: 12,
            boxShadow: "var(--shadow)",
          }}
          formatter={(value: number) => [
            new Intl.NumberFormat("en-US").format(value),
            "Volume",
          ]}
          labelFormatter={(label: string) => formatDateTime(label).split(",")[0]}
        />
        <Bar
          dataKey="volume"
          fill="var(--ink-muted)"
          isAnimationActive={false}
          opacity={0.7}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function InvestmentResearchTerminal() {
  const [ticker, setTicker] = useState("AMD");
  const [prompt, setPrompt] = useState(
    "Review AMD for a 3-month tactical options setup",
  );
  const [portfolioSize, setPortfolioSize] = useState(25000);
  const [riskProfile, setRiskProfile] = useState<RiskProfile>("Aggressive");
  const [strategyPhase, setStrategyPhase] =
    useState<StrategyPhase>("Short-Term Tactical");
  const [activeView, setActiveView] = useState<ViewName>("Overview");
  const [timeRange, setTimeRange] = useState<TimeRange>("6M");
  const [report, setReport] = useState<ResearchResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const deferredReport = useDeferredValue(report);

  const missingSources = useMemo(
    () =>
      deferredReport?.sources.filter((source) => source.status !== "ok") ?? [],
    [deferredReport],
  );

  const filteredPrice = useMemo(
    () =>
      filterPriceHistory(
        deferredReport?.priceHistory?.points ?? [],
        timeRange,
      ),
    [deferredReport, timeRange],
  );

  const periodChange = useMemo(() => {
    if (filteredPrice.length < 2) return null;
    const first = filteredPrice[0].close;
    const last = filteredPrice[filteredPrice.length - 1].close;
    if (!first) return null;
    return {
      abs: last - first,
      pct: ((last - first) / first) * 100,
    };
  }, [filteredPrice]);

  const isQuoteUp = (deferredReport?.quote.changePercent ?? 0) >= 0;
  const isPeriodUp = (periodChange?.pct ?? 0) >= 0;

  const diligenceChecklist =
    deferredReport?.fundamentals.assetType?.toLowerCase().includes("etf") ||
    deferredReport?.fundamentals.assetType?.toLowerCase().includes("fund")
      ? fundDueDiligence
      : stockDueDiligence;

  async function handleRunResearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    const payload: ResearchRequest = {
      ticker: ticker.trim().toUpperCase(),
      prompt: prompt.trim(),
      portfolioSize,
      riskProfile,
      strategyPhase,
    };

    try {
      const response = await requestResearchReport(payload);
      startTransition(() => {
        setReport(response);
        setActiveView("Overview");
      });
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Research request failed. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleExportTicket() {
    if (!deferredReport) {
      return;
    }

    downloadTextFile(
      `${deferredReport.ticker.toLowerCase()}-strategy-ticket.txt`,
      buildTicketText(deferredReport),
    );
  }

  function renderOverview() {
    if (!deferredReport) {
      return (
        <EmptyWorkspace
          title="Run a ticker to load the overview"
          body="Enter a ticker on the left and press Run Research. You'll get a Yahoo Finance-style snapshot with charts, key stats, and the research thesis."
        />
      );
    }

    const r = deferredReport;
    const fiftyTwoHigh = r.priceHistory.fiftyTwoWeekHigh;
    const fiftyTwoLow = r.priceHistory.fiftyTwoWeekLow;

    return (
      <div className="stack">
        {/* Price header */}
        <Panel flush>
          <div className="priceHeader">
            <div className="priceHeaderLeft">
              <div className="tickerLine">
                <span className="tickerSymbol">{r.ticker}</span>
                {r.companyName && r.companyName !== r.ticker ? (
                  <span className="tickerName">{r.companyName}</span>
                ) : null}
                {r.fundamentals.sector ? (
                  <span className="tickerChip">{r.fundamentals.sector}</span>
                ) : null}
                {r.fundamentals.industry ? (
                  <span className="tickerChip muted">
                    {r.fundamentals.industry}
                  </span>
                ) : null}
              </div>
              <div className="priceLine">
                <span className="bigPrice">
                  {formatCurrency(r.quote.price, "—")}
                </span>
                <span
                  className={`changePill ${isQuoteUp ? "up" : "down"}`}
                >
                  {r.quote.changePercent !== null ? (
                    <>
                      {isQuoteUp ? "▲" : "▼"}{" "}
                      {Math.abs(r.quote.changePercent).toFixed(2)}%
                    </>
                  ) : (
                    "Change unavailable"
                  )}
                </span>
              </div>
              <p className="priceSubLine">
                As of {formatDateTime(r.retrievedAt)} • {r.quote.source}
              </p>
            </div>
            <div className="priceHeaderRight">
              <StatusBadge
                label={`Score ${r.report.score}/100`}
                tone="live"
              />
              <StatusBadge
                label={`Risk ${r.report.risk}`}
                tone={r.report.risk === "High" ? "warn" : "neutral"}
              />
              <StatusBadge
                label={r.technicals.trend}
                tone={
                  r.technicals.trend === "Bullish"
                    ? "up"
                    : r.technicals.trend === "Bearish"
                      ? "down"
                      : "neutral"
                }
              />
              {r.sentiment && r.sentiment.consensus.direction !== "Unknown" ? (
                <StatusBadge
                  label={`Sentiment ${r.sentiment.consensus.direction}`}
                  tone={sentimentTone(r.sentiment.consensus.direction)}
                />
              ) : null}
            </div>
          </div>
        </Panel>

        {/* Chart */}
        <Panel flush>
          <div className="chartHeader">
            <div>
              <span className="eyebrow">Price History</span>
              {periodChange ? (
                <p className="periodChange">
                  {timeRange} change:{" "}
                  <strong className={isPeriodUp ? "upText" : "downText"}>
                    {isPeriodUp ? "+" : ""}
                    {periodChange.abs.toFixed(2)} (
                    {periodChange.pct.toFixed(2)}%)
                  </strong>
                </p>
              ) : null}
            </div>
            <div className="rangePicker">
              {TIME_RANGES.map((range) => (
                <button
                  key={range}
                  type="button"
                  className={`rangeButton ${range === timeRange ? "active" : ""}`}
                  onClick={() => setTimeRange(range)}
                >
                  {range}
                </button>
              ))}
            </div>
          </div>
          <PriceChart
            points={filteredPrice}
            range={timeRange}
            isUp={isPeriodUp}
          />
          <div className="volumeWrap">
            <span className="volumeLabel">Volume</span>
            <VolumeChart points={filteredPrice} range={timeRange} />
          </div>
        </Panel>

        {/* Key stats grid */}
        <Panel title="Key Statistics" eyebrow="FUNDAMENTALS">
          <div className="statGrid">
            <StatTile
              label="Market Cap"
              value={formatCompactCurrency(r.fundamentals.marketCap, "—")}
            />
            <StatTile
              label="P/E (TTM)"
              value={r.fundamentals.peRatio !== null ? r.fundamentals.peRatio.toFixed(2) : "—"}
            />
            <StatTile
              label="PEG"
              value={r.fundamentals.pegRatio !== null ? r.fundamentals.pegRatio.toFixed(2) : "—"}
            />
            <StatTile
              label="Price/Sales"
              value={r.fundamentals.priceToSales !== null ? r.fundamentals.priceToSales.toFixed(2) : "—"}
            />
            <StatTile
              label="EV/EBITDA"
              value={
                r.fundamentals.evToEbitda !== null && r.fundamentals.evToEbitda !== undefined
                  ? r.fundamentals.evToEbitda.toFixed(2)
                  : "—"
              }
            />
            <StatTile
              label="Beta"
              value={r.fundamentals.beta !== null ? r.fundamentals.beta.toFixed(2) : "—"}
            />
            <StatTile
              label="Profit Margin"
              value={displayPercent(r.fundamentals.profitMargin, true, "—")}
            />
            <StatTile
              label="Operating Margin"
              value={displayPercent(r.fundamentals.operatingMargin, true, "—")}
            />
            <StatTile
              label="ROE"
              value={displayPercent(r.fundamentals.returnOnEquity, true, "—")}
            />
            <StatTile
              label="Revenue (TTM)"
              value={formatCompactCurrency(r.fundamentals.revenueTTM, "—")}
            />
            <StatTile
              label="52-Week High"
              value={formatCurrency(fiftyTwoHigh, "—")}
            />
            <StatTile
              label="52-Week Low"
              value={formatCurrency(fiftyTwoLow, "—")}
            />
            <StatTile
              label="50-Day MA"
              value={formatCurrency(r.technicals.movingAverage50, "—")}
            />
            <StatTile
              label="200-Day MA"
              value={formatCurrency(r.technicals.movingAverage200, "—")}
            />
            <StatTile
              label="Volume"
              value={formatNumber(r.quote.volume, "—")}
              hint={r.quote.volumeStatus !== "Unknown" ? r.quote.volumeStatus : undefined}
            />
            <StatTile
              label="Volatility"
              value={r.technicals.volatility !== "Unknown" ? r.technicals.volatility : "—"}
              hint={r.technicals.setupQuality > 0 ? `Setup ${r.technicals.setupQuality}/100` : undefined}
            />
          </div>
        </Panel>

        {/* Thesis preview */}
        <Panel title="Research Thesis" eyebrow="SUMMARY">
          <p className="bodyText">{r.report.summary}</p>
          <p className="bodyText muted">{r.report.thesis}</p>
          {r.fundamentals.description ? (
            <details className="aboutBlock">
              <summary>About {r.companyName}</summary>
              <p className="bodyText">{r.fundamentals.description}</p>
            </details>
          ) : null}
        </Panel>
      </div>
    );
  }

  function renderResearchReport() {
    if (!deferredReport) {
      return (
        <EmptyWorkspace
          title="Research report pending"
          body="Run a live ticker request to populate the report."
        />
      );
    }

    return (
      <div className="stack">
        <Panel title="Executive Summary" eyebrow="RESEARCH REPORT">
          <p className="bodyText">{deferredReport.report.summary}</p>
          <p className="bodyText muted">{deferredReport.report.thesis}</p>
        </Panel>
        {deferredReport.narrative ? (
          <Panel title="Analyst Narrative" eyebrow="AI-ASSISTED">
            {deferredReport.narrative
              .split(/\n{2,}/)
              .map((paragraph) => paragraph.trim())
              .filter(Boolean)
              .map((paragraph) => (
                <p className="bodyText" key={paragraph.slice(0, 48)}>
                  {paragraph}
                </p>
              ))}
            <p className="bodyText muted">
              Generated from the deterministic data snapshot above. Always
              verify against the underlying sources.
            </p>
          </Panel>
        ) : null}
        <div className="dualGrid">
          <Panel title="Bull Case" eyebrow="UPSIDE">
            <ul className="flatList">
              {deferredReport.report.bullCase.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Panel>
          <Panel title="Bear Case" eyebrow="DOWNSIDE">
            <ul className="flatList">
              {deferredReport.report.bearCase.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </Panel>
        </div>
        <Panel title="Base Case and Action" eyebrow="VERDICT">
          <p className="bodyText">{deferredReport.report.baseCase}</p>
          <p className="bodyText muted">{deferredReport.report.action}</p>
        </Panel>
      </div>
    );
  }

  function renderSentiment() {
    if (!deferredReport?.sentiment) {
      return (
        <EmptyWorkspace
          title="Sentiment consensus pending"
          body="Run a ticker to pull news sentiment, StockTwits retail tags, and Reddit tone, then see the weighted consensus."
        />
      );
    }

    const s = deferredReport.sentiment;
    const c = s.consensus;

    return (
      <div className="stack">
        <Panel title="Sentiment Consensus" eyebrow="CROWD + NEWS">
          <div className="consensusHeader">
            <div className="consensusHeadline">
              <StatusBadge label={c.direction} tone={sentimentTone(c.direction)} />
              <StatusBadge
                label={`Confidence ${c.confidence}`}
                tone={c.confidence === "High" ? "live" : c.confidence === "Low" ? "warn" : "neutral"}
              />
              {c.scoreAdjustment !== 0 ? (
                <StatusBadge
                  label={`Score impact ${c.scoreAdjustment > 0 ? "+" : ""}${c.scoreAdjustment} pts`}
                  tone="neutral"
                />
              ) : null}
            </div>
            <SentimentGauge score={c.score} />
            <p className="bodyText muted">{c.confidenceNote}</p>
          </div>
          <div className="breakdownList">
            {c.breakdown.map((entry) => (
              <div className="breakdownRow" key={entry.source}>
                <div className="breakdownLabel">
                  <strong>{entry.source}</strong>
                  <small>weight {Math.round(entry.weight * 100)}%</small>
                </div>
                <SentimentMiniBar score={entry.score} />
                <div className="breakdownMeta">
                  <StatusBadge
                    label={entry.score !== null ? `${entry.score > 0 ? "+" : ""}${entry.score}` : "—"}
                    tone={sentimentTone(entry.direction)}
                  />
                </div>
                <p className="breakdownDetail">{entry.detail}</p>
              </div>
            ))}
          </div>
          <p className="bodyText muted">
            Note: extreme retail bullishness is historically a contrarian
            signal as often as a confirming one. This consensus describes the
            crowd — it does not predict the price.
          </p>
        </Panel>

        {s.news?.articles.length ? (
          <Panel title="News Flow" eyebrow={`${s.news.articleCount} SCORED ARTICLES`}>
            <div className="newsList">
              {s.news.articles.map((article) => (
                <div className="newsRow" key={article.url}>
                  <div className="newsBody">
                    <a href={article.url} target="_blank" rel="noreferrer">
                      {article.title}
                    </a>
                    <small>
                      {article.source}
                      {article.publishedAt
                        ? ` • ${formatDateTime(article.publishedAt).split(",")[0]}`
                        : ""}
                    </small>
                  </div>
                  {article.sentimentLabel ? (
                    <StatusBadge
                      label={article.sentimentLabel.replace("_", " ")}
                      tone={
                        article.sentimentLabel.toLowerCase().includes("bullish")
                          ? "up"
                          : article.sentimentLabel.toLowerCase().includes("bearish")
                            ? "down"
                            : "neutral"
                      }
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </Panel>
        ) : null}

        <div className="dualGrid">
          <Panel title="StockTwits Retail" eyebrow="TAGGED MESSAGES">
            {s.retail ? (
              <>
                <div className="retailSplit">
                  <div
                    className="retailBull"
                    style={{ width: `${s.retail.bullishPercent ?? 50}%` }}
                  />
                </div>
                <p className="bodyText">
                  <strong className="upText">{s.retail.bullishCount} bullish</strong>
                  {" vs "}
                  <strong className="downText">{s.retail.bearishCount} bearish</strong>
                  {` tags across ${s.retail.messageCount} recent messages.`}
                </p>
              </>
            ) : (
              <p className="bodyText muted">
                StockTwits data unavailable for this run.
              </p>
            )}
          </Panel>
          <Panel title="Reddit Tone" eyebrow="KEYWORD SIGNALS">
            {s.reddit ? (
              <>
                <p className="bodyText">
                  {`${s.reddit.bullishSignals} bullish vs ${s.reddit.bearishSignals} bearish keyword signals across ${s.reddit.postCount} posts this week.`}
                </p>
                {s.reddit.topPosts.length ? (
                  <div className="redditList">
                    {s.reddit.topPosts.map((post) => (
                      <a
                        className="redditPost"
                        href={post.url}
                        key={post.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span>{post.title}</span>
                        <small>
                          r/{post.subreddit} • {formatNumber(post.upvotes, "0")} upvotes
                        </small>
                      </a>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="bodyText muted">
                Reddit not configured or no mentions this week. Add
                REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET to .env.local to
                enable it.
              </p>
            )}
          </Panel>
        </div>
      </div>
    );
  }

  function renderDueDiligence() {
    if (!deferredReport) {
      return (
        <EmptyWorkspace
          title="Due diligence workbench"
          body="Fills in once a research response comes back from the backend."
        />
      );
    }

    return (
      <div className="stack">
        <Panel title="Due Diligence Checklist" eyebrow="WORKBENCH">
          <div className="chipWrap">
            {diligenceChecklist.map((item) => (
              <span className="terminalChip" key={item}>
                {item}
              </span>
            ))}
          </div>
        </Panel>
        <div className="dualGrid">
          <Panel title="Business Quality / Process">
            <p className="bodyText">
              {deferredReport.dueDiligence.businessQuality}
            </p>
          </Panel>
          <Panel title="Financial Strength / People">
            <p className="bodyText">
              {deferredReport.dueDiligence.financialStrength}
            </p>
          </Panel>
          <Panel title="Valuation / Performance">
            <p className="bodyText">{deferredReport.dueDiligence.valuation}</p>
          </Panel>
          <Panel title="Catalysts / Portfolio Fit">
            <p className="bodyText">{deferredReport.dueDiligence.catalysts}</p>
          </Panel>
        </div>
        <Panel title="Risk Review" eyebrow="DOWNSIDE">
          <p className="bodyText">{deferredReport.dueDiligence.riskReview}</p>
          <div className="filingsStrip">
            <div>
              <span>10-K</span>
              <strong>
                {deferredReport.filings.latest10KUrl ? (
                  <a href={deferredReport.filings.latest10KUrl}>Open filing</a>
                ) : (
                  "—"
                )}
              </strong>
            </div>
            <div>
              <span>10-Q</span>
              <strong>
                {deferredReport.filings.latest10QUrl ? (
                  <a href={deferredReport.filings.latest10QUrl}>Open filing</a>
                ) : (
                  "—"
                )}
              </strong>
            </div>
            <div>
              <span>CIK</span>
              <strong>{displayText(deferredReport.filings.cik, "—")}</strong>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  function renderStrategyTicket() {
    if (!deferredReport) {
      return (
        <EmptyWorkspace
          title="Strategy ticket pending"
          body="Once research completes, this becomes a manual execution ticket."
        />
      );
    }

    return (
      <div className="stack">
        <Panel title="Manual Strategy Ticket" eyebrow="TICKET">
          <div className="ticketTopline">
            <div>
              <span>Ticker</span>
              <strong>{deferredReport.ticket.ticker}</strong>
            </div>
            <div>
              <span>Capital</span>
              <strong>
                {formatCurrency(deferredReport.ticket.estimatedCapital, "—")}
              </strong>
            </div>
            <div>
              <span>Allocation</span>
              <strong>{deferredReport.ticket.allocationPercent}%</strong>
            </div>
            <div>
              <span>Structure</span>
              <strong>{deferredReport.ticket.preferredStructure}</strong>
            </div>
          </div>
          <p className="bodyText">{deferredReport.ticket.positionSizing}</p>
          <button
            className="exportButton"
            onClick={handleExportTicket}
            type="button"
          >
            Export Ticket as .txt
          </button>
        </Panel>
        <div className="dualGrid">
          <Panel title="Entry Rules">
            <ul className="flatList">
              {deferredReport.ticket.entryRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </Panel>
          <Panel title="Exit Rules">
            <ul className="flatList">
              {deferredReport.ticket.exitRules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </Panel>
        </div>
        <Panel title="Risk Warnings" eyebrow="CHECK">
          <ul className="flatList">
            {deferredReport.ticket.riskWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Panel>
      </div>
    );
  }

  function renderSources() {
    if (!deferredReport) {
      return (
        <EmptyWorkspace
          title="No sources yet"
          body="Source status appears here after the research call."
        />
      );
    }

    return (
      <div className="stack">
        <Panel title="Live Data Pipeline" eyebrow="BACKEND">
          <div className="sourceDetails">
            {dataSources.map((entry) => (
              <div key={entry.label}>
                <strong>{entry.label}</strong>
                <p>{entry.detail}</p>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Source Status" eyebrow="LIVE CHECK">
          <SourceList sources={deferredReport.sources} />
        </Panel>
      </div>
    );
  }

  function renderActiveView() {
    switch (activeView) {
      case "Overview":
        return renderOverview();
      case "Research Report":
        return renderResearchReport();
      case "Sentiment":
        return renderSentiment();
      case "Due Diligence":
        return renderDueDiligence();
      case "Strategy Ticket":
        return renderStrategyTicket();
      case "Sources":
        return renderSources();
      default:
        return null;
    }
  }

  return (
    <main className="terminalShell">
      <header className="topBar">
        <div className="brand">
          <span className="brandMark">SS</span>
          <div>
            <p className="brandName">StockScreening</p>
            <p className="brandSub">Research → Due Diligence → Ticket</p>
          </div>
        </div>
        <div className="topBarMeta">
          <StatusBadge
            label={USE_MOCK_BACKEND ? "Mock Backend" : "Live Data"}
            tone={USE_MOCK_BACKEND ? "warn" : "live"}
          />
          <StatusBadge label="Manual Review" tone="neutral" />
        </div>
      </header>

      <div className="appGrid">
        <aside className="controlRail">
          <Panel title="Run Research" eyebrow="INPUT">
            <form className="requestForm" onSubmit={handleRunResearch}>
              <label>
                <span>Ticker</span>
                <input
                  value={ticker}
                  onChange={(event) =>
                    setTicker(event.target.value.toUpperCase())
                  }
                  placeholder="AMD"
                />
              </label>
              <label>
                <span>Research prompt</span>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder="Review AMD for a 3-month tactical options setup"
                />
              </label>
              <label>
                <span>Portfolio size</span>
                <input
                  type="number"
                  min={1000}
                  step={500}
                  value={portfolioSize}
                  onChange={(event) =>
                    setPortfolioSize(Number(event.target.value) || 0)
                  }
                />
              </label>
              <label>
                <span>Risk profile</span>
                <select
                  value={riskProfile}
                  onChange={(event) =>
                    setRiskProfile(event.target.value as RiskProfile)
                  }
                >
                  {RISK_PROFILES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Strategy phase</span>
                <select
                  value={strategyPhase}
                  onChange={(event) =>
                    setStrategyPhase(event.target.value as StrategyPhase)
                  }
                >
                  {STRATEGY_PHASES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <button className="runButton" disabled={loading} type="submit">
                {loading ? "Running…" : "Run Research"}
              </button>
            </form>
          </Panel>

          {errorMessage ? (
            <div className="messageBanner danger">{errorMessage}</div>
          ) : null}

          {missingSources.length ? (
            <div className="messageBanner warn">
              Some live provider fields were unavailable. Nulls were kept in
              place rather than fabricating data.
            </div>
          ) : null}

          <Panel title="Sample Ideas" eyebrow="PROMPTS">
            <div className="sampleList">
              {sampleIdeas.map((idea) => (
                <button
                  className="sampleButton"
                  key={idea}
                  onClick={() => setPrompt(idea)}
                  type="button"
                >
                  {idea}
                </button>
              ))}
            </div>
          </Panel>
        </aside>

        <section className="workspace">
          <nav className="viewTabs" aria-label="Research views">
            {views.map((view) => (
              <button
                className={view === activeView ? "tab activeTab" : "tab"}
                key={view}
                onClick={() => startTransition(() => setActiveView(view))}
                type="button"
              >
                {view}
              </button>
            ))}
          </nav>

          {renderActiveView()}
        </section>
      </div>

      <footer className="appFooter">
        <p>
          StockScreening is a personal research and educational tool. It does
          not connect to a brokerage, place trades, or provide personalized
          investment advice. Data via Alpha Vantage, Yahoo Finance, and SEC
          EDGAR — verify before acting.
        </p>
      </footer>
    </main>
  );
}
