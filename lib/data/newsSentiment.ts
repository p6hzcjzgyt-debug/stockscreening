import { fetchAlphaVantage, type AlphaPayload } from "@/lib/data/alphaVantage";
import type {
  NewsArticle,
  NewsSentimentData,
  ProviderResult,
} from "@/lib/types";
import { parseNullableNumber, round } from "@/lib/utils/number";

/**
 * Alpha Vantage NEWS_SENTIMENT — pre-scored news articles per ticker.
 * Each article carries an overall sentiment score plus a ticker-specific
 * score and relevance weight. We prefer the ticker-specific score and
 * weight the average by relevance so a passing mention counts less than
 * a dedicated article.
 */

function formatPublishedAt(raw: unknown): string | null {
  // Alpha Vantage format: "20260610T134500"
  if (typeof raw !== "string" || raw.length < 8) return null;
  const year = raw.slice(0, 4);
  const month = raw.slice(4, 6);
  const day = raw.slice(6, 8);
  const time =
    raw.length >= 13 ? `T${raw.slice(9, 11)}:${raw.slice(11, 13)}:00Z` : "T00:00:00Z";
  const iso = `${year}-${month}-${day}${time}`;
  return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

function parseArticle(raw: AlphaPayload, ticker: string): NewsArticle | null {
  const title = typeof raw.title === "string" ? raw.title : null;
  const url = typeof raw.url === "string" ? raw.url : null;
  if (!title || !url) return null;

  // Prefer the ticker-specific sentiment when present.
  let sentimentScore = parseNullableNumber(raw.overall_sentiment_score);
  let sentimentLabel =
    typeof raw.overall_sentiment_label === "string"
      ? raw.overall_sentiment_label
      : null;
  let relevance: number | null = null;

  if (Array.isArray(raw.ticker_sentiment)) {
    const match = (raw.ticker_sentiment as AlphaPayload[]).find(
      (entry) =>
        typeof entry.ticker === "string" &&
        entry.ticker.toUpperCase() === ticker.toUpperCase(),
    );
    if (match) {
      sentimentScore = parseNullableNumber(match.ticker_sentiment_score) ?? sentimentScore;
      sentimentLabel =
        typeof match.ticker_sentiment_label === "string"
          ? match.ticker_sentiment_label
          : sentimentLabel;
      relevance = parseNullableNumber(match.relevance_score);
    }
  }

  return {
    title,
    url,
    source: typeof raw.source === "string" ? raw.source : "Unknown",
    publishedAt: formatPublishedAt(raw.time_published),
    sentimentScore,
    sentimentLabel,
    relevance,
  };
}

export async function getNewsSentiment(
  ticker: string,
): Promise<ProviderResult<NewsSentimentData>> {
  const result = await fetchAlphaVantage("NEWS_SENTIMENT", {
    tickers: ticker,
    sort: "LATEST",
    limit: "50",
  });

  const feed = result.payload?.feed;
  if (!Array.isArray(feed)) {
    return { data: null, source: result.source };
  }

  const articles = (feed as AlphaPayload[])
    .map((raw) => parseArticle(raw, ticker))
    .filter((article): article is NewsArticle => article !== null);

  if (!articles.length) {
    return {
      data: null,
      source: { ...result.source, status: "no_articles" },
    };
  }

  // Relevance-weighted average. Articles without a relevance score get 0.5.
  let weightedSum = 0;
  let weightTotal = 0;
  for (const article of articles) {
    if (article.sentimentScore === null) continue;
    const weight = article.relevance ?? 0.5;
    weightedSum += article.sentimentScore * weight;
    weightTotal += weight;
  }

  return {
    data: {
      articles: articles.slice(0, 15),
      averageScore: weightTotal > 0 ? round(weightedSum / weightTotal, 4) : null,
      articleCount: articles.length,
    },
    source: result.source,
  };
}
