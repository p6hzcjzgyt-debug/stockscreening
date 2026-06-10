import type {
  NewsSentimentData,
  ProviderResult,
  RedditSentimentData,
  RetailSentimentData,
  SentimentBreakdownEntry,
  SentimentConfidence,
  SentimentConsensus,
  SentimentDirection,
  SentimentSnapshot,
  SourceRecord,
} from "@/lib/types";

/**
 * Deterministic sentiment consensus.
 *
 * Each source is normalized to -100 (max bearish) .. +100 (max bullish),
 * then combined with fixed weights. News is weighted highest because the
 * scores come from a curated provider; Reddit lowest because its tone
 * scoring is naive keyword matching.
 *
 * Sources with too little data are excluded rather than guessed at, and
 * the weights are re-normalized over whatever remains. No data, no signal.
 */

const WEIGHTS = {
  news: 0.4,
  retail: 0.35,
  reddit: 0.25,
} as const;

// Minimum sample sizes before a source counts toward consensus.
const MIN_TAGGED_MESSAGES = 5;
const MIN_REDDIT_SIGNALS = 3;

// Alpha Vantage labels anything >= 0.35 as Bullish, so we treat 0.35 as full scale.
const NEWS_FULL_SCALE = 0.35;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function directionFromScore(score: number | null): SentimentDirection {
  if (score === null) return "Unknown";
  if (score >= 20) return "Bullish";
  if (score <= -20) return "Bearish";
  return "Neutral";
}

export function normalizeNewsScore(news: NewsSentimentData | null): number | null {
  if (!news || news.averageScore === null || news.articleCount === 0) return null;
  return Math.round(clamp(news.averageScore / NEWS_FULL_SCALE, -1, 1) * 100);
}

export function normalizeRetailScore(
  retail: RetailSentimentData | null,
): number | null {
  if (!retail || retail.bullishPercent === null) return null;
  if (retail.taggedCount < MIN_TAGGED_MESSAGES) return null;
  // 50% bullish = 0; 100% bullish = +100; 0% bullish = -100.
  return Math.round((retail.bullishPercent - 50) * 2);
}

export function normalizeRedditScore(
  reddit: RedditSentimentData | null,
): number | null {
  if (!reddit || reddit.toneScore === null) return null;
  if (reddit.bullishSignals + reddit.bearishSignals < MIN_REDDIT_SIGNALS) return null;
  return Math.round(clamp(reddit.toneScore, -1, 1) * 100);
}

function deriveConfidence(
  scores: number[],
): { confidence: SentimentConfidence; note: string } {
  if (scores.length === 0) {
    return {
      confidence: "Low",
      note: "No sentiment source returned enough data to form a consensus.",
    };
  }
  if (scores.length === 1) {
    return {
      confidence: "Low",
      note: "Only one sentiment source had usable data — treat as anecdote, not consensus.",
    };
  }

  const spread = Math.max(...scores) - Math.min(...scores);
  if (spread <= 50) {
    return scores.length === 3
      ? {
          confidence: "High",
          note: "All three sources agree on direction within a tight band.",
        }
      : {
          confidence: "Medium",
          note: "Two sources agree, but the third was unavailable or too thin.",
        };
  }
  if (spread <= 100) {
    return {
      confidence: "Medium",
      note: "Sources lean the same way but with meaningful disagreement on intensity.",
    };
  }
  return {
    confidence: "Low",
    note: "Sources actively disagree — crowd and news are telling different stories.",
  };
}

export function buildSentimentSnapshot(input: {
  newsResult: ProviderResult<NewsSentimentData>;
  retailResult: ProviderResult<RetailSentimentData>;
  redditResult: ProviderResult<RedditSentimentData>;
}): SentimentSnapshot {
  const news = input.newsResult.data;
  const retail = input.retailResult.data;
  const reddit = input.redditResult.data;

  const newsScore = normalizeNewsScore(news);
  const retailScore = normalizeRetailScore(retail);
  const redditScore = normalizeRedditScore(reddit);

  const breakdown: SentimentBreakdownEntry[] = [
    {
      source: "News sentiment",
      direction: directionFromScore(newsScore),
      score: newsScore,
      weight: WEIGHTS.news,
      detail: news
        ? `${news.articleCount} scored articles, relevance-weighted.`
        : `Unavailable (${input.newsResult.source.status}).`,
    },
    {
      source: "StockTwits retail",
      direction: directionFromScore(retailScore),
      score: retailScore,
      weight: WEIGHTS.retail,
      detail: retail
        ? retailScore !== null
          ? `${retail.bullishPercent}% bullish of ${retail.taggedCount} tagged messages.`
          : `Only ${retail.taggedCount} tagged messages — below the ${MIN_TAGGED_MESSAGES}-message minimum.`
        : `Unavailable (${input.retailResult.source.status}).`,
    },
    {
      source: "Reddit tone",
      direction: directionFromScore(redditScore),
      score: redditScore,
      weight: WEIGHTS.reddit,
      detail: reddit
        ? redditScore !== null
          ? `${reddit.bullishSignals} bullish vs ${reddit.bearishSignals} bearish keyword signals across ${reddit.postCount} posts.`
          : `Too few keyword signals across ${reddit.postCount} posts to score.`
        : `Unavailable (${input.redditResult.source.status}).`,
    },
  ];

  const usable = breakdown.filter(
    (entry): entry is SentimentBreakdownEntry & { score: number } =>
      entry.score !== null,
  );

  let consensusScore = 0;
  if (usable.length > 0) {
    const weightTotal = usable.reduce((sum, entry) => sum + entry.weight, 0);
    consensusScore = Math.round(
      usable.reduce((sum, entry) => sum + entry.score * entry.weight, 0) /
        weightTotal,
    );
  }

  const scores = usable.map((entry) => entry.score);
  const { confidence, note } = deriveConfidence(scores);

  // Direction: "Mixed" when usable sources point in opposite directions hard.
  let direction: SentimentDirection;
  if (usable.length === 0) {
    direction = "Unknown";
  } else if (
    scores.length >= 2 &&
    Math.max(...scores) >= 25 &&
    Math.min(...scores) <= -25
  ) {
    direction = "Mixed";
  } else {
    direction = directionFromScore(consensusScore);
  }

  // Bounded influence on the 0-100 research score: full consensus moves it
  // by at most ±8 points, scaled down when confidence is weak.
  const confidenceMultiplier =
    confidence === "High" ? 1 : confidence === "Medium" ? 0.6 : 0.25;
  const scoreAdjustment =
    usable.length === 0
      ? 0
      : Math.round((consensusScore / 100) * 8 * confidenceMultiplier);

  const consensus: SentimentConsensus = {
    direction,
    score: usable.length ? consensusScore : 0,
    confidence,
    confidenceNote: note,
    sourcesUsed: usable.length,
    breakdown,
    scoreAdjustment,
  };

  const sources: SourceRecord[] = [
    input.newsResult.source,
    input.retailResult.source,
    input.redditResult.source,
  ];

  return { consensus, news, retail, reddit, sources };
}
