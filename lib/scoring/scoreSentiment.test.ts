import { describe, expect, it } from "vitest";
import {
  buildSentimentSnapshot,
  normalizeNewsScore,
  normalizeRedditScore,
  normalizeRetailScore,
} from "@/lib/scoring/scoreSentiment";
import type {
  NewsSentimentData,
  ProviderResult,
  RedditSentimentData,
  RetailSentimentData,
} from "@/lib/types";

function okResult<T>(data: T, label: string): ProviderResult<T> {
  return { data, source: { label, status: "ok", retrievedAt: "2026-06-10T00:00:00Z" } };
}

function failedResult<T>(label: string, status = "unavailable"): ProviderResult<T> {
  return { data: null, source: { label, status, retrievedAt: "2026-06-10T00:00:00Z" } };
}

const bullishNews: NewsSentimentData = {
  articles: [],
  averageScore: 0.28,
  articleCount: 20,
};

const bullishRetail: RetailSentimentData = {
  bullishCount: 18,
  bearishCount: 6,
  taggedCount: 24,
  messageCount: 30,
  bullishPercent: 75,
};

const bullishReddit: RedditSentimentData = {
  postCount: 40,
  bullishSignals: 30,
  bearishSignals: 10,
  toneScore: 0.5,
  topPosts: [],
};

describe("source normalization", () => {
  it("scales news scores against the provider's bullish threshold", () => {
    expect(normalizeNewsScore(bullishNews)).toBe(80); // 0.28 / 0.35
    expect(normalizeNewsScore({ ...bullishNews, averageScore: 0.7 })).toBe(100); // clamped
    expect(normalizeNewsScore({ ...bullishNews, averageScore: null })).toBeNull();
    expect(normalizeNewsScore(null)).toBeNull();
  });

  it("centers retail bullish percent on 50", () => {
    expect(normalizeRetailScore(bullishRetail)).toBe(50); // (75-50)*2
    expect(
      normalizeRetailScore({ ...bullishRetail, bullishPercent: 50 }),
    ).toBe(0);
  });

  it("rejects retail samples below the minimum tagged count", () => {
    expect(
      normalizeRetailScore({
        ...bullishRetail,
        taggedCount: 3,
        bullishCount: 3,
        bearishCount: 0,
        bullishPercent: 100,
      }),
    ).toBeNull();
  });

  it("rejects reddit data with too few keyword signals", () => {
    expect(
      normalizeRedditScore({
        ...bullishReddit,
        bullishSignals: 1,
        bearishSignals: 1,
        toneScore: 0,
      }),
    ).toBeNull();
    expect(normalizeRedditScore(bullishReddit)).toBe(50);
  });
});

describe("buildSentimentSnapshot", () => {
  it("forms a high-confidence bullish consensus when all three sources agree", () => {
    const snapshot = buildSentimentSnapshot({
      newsResult: okResult(bullishNews, "News"),
      retailResult: okResult(bullishRetail, "StockTwits"),
      redditResult: okResult(bullishReddit, "Reddit"),
    });

    expect(snapshot.consensus.direction).toBe("Bullish");
    expect(snapshot.consensus.confidence).toBe("High");
    expect(snapshot.consensus.sourcesUsed).toBe(3);
    // Weighted: 80*0.4 + 50*0.35 + 50*0.25 = 62
    expect(snapshot.consensus.score).toBe(62);
    // (62/100)*8*1.0 ≈ 5
    expect(snapshot.consensus.scoreAdjustment).toBe(5);
  });

  it("returns Unknown with zero adjustment when no source has data", () => {
    const snapshot = buildSentimentSnapshot({
      newsResult: failedResult("News", "missing_api_key"),
      retailResult: failedResult("StockTwits"),
      redditResult: failedResult("Reddit", "missing_api_key"),
    });

    expect(snapshot.consensus.direction).toBe("Unknown");
    expect(snapshot.consensus.score).toBe(0);
    expect(snapshot.consensus.scoreAdjustment).toBe(0);
    expect(snapshot.consensus.sourcesUsed).toBe(0);
    expect(snapshot.consensus.confidence).toBe("Low");
  });

  it("labels hard disagreement as Mixed and dampens the adjustment", () => {
    const bearishRetail: RetailSentimentData = {
      bullishCount: 3,
      bearishCount: 17,
      taggedCount: 20,
      messageCount: 30,
      bullishPercent: 15,
    };

    const snapshot = buildSentimentSnapshot({
      newsResult: okResult(bullishNews, "News"), // +80
      retailResult: okResult(bearishRetail, "StockTwits"), // -70
      redditResult: failedResult("Reddit", "missing_api_key"),
    });

    expect(snapshot.consensus.direction).toBe("Mixed");
    expect(snapshot.consensus.confidence).toBe("Low");
    // Low confidence multiplier (0.25) keeps the adjustment tiny.
    expect(Math.abs(snapshot.consensus.scoreAdjustment)).toBeLessThanOrEqual(1);
  });

  it("keeps the score adjustment within ±8 even at maximum readings", () => {
    const maxNews: NewsSentimentData = { articles: [], averageScore: 1, articleCount: 50 };
    const maxRetail: RetailSentimentData = {
      bullishCount: 30,
      bearishCount: 0,
      taggedCount: 30,
      messageCount: 30,
      bullishPercent: 100,
    };
    const maxReddit: RedditSentimentData = {
      postCount: 50,
      bullishSignals: 40,
      bearishSignals: 0,
      toneScore: 1,
      topPosts: [],
    };

    const snapshot = buildSentimentSnapshot({
      newsResult: okResult(maxNews, "News"),
      retailResult: okResult(maxRetail, "StockTwits"),
      redditResult: okResult(maxReddit, "Reddit"),
    });

    expect(snapshot.consensus.score).toBe(100);
    expect(snapshot.consensus.scoreAdjustment).toBe(8);
  });

  it("always reports all three sources in the breakdown, including failures", () => {
    const snapshot = buildSentimentSnapshot({
      newsResult: okResult(bullishNews, "News"),
      retailResult: failedResult("StockTwits", "rate_limited"),
      redditResult: failedResult("Reddit", "missing_api_key"),
    });

    expect(snapshot.consensus.breakdown).toHaveLength(3);
    expect(snapshot.consensus.breakdown[1].detail).toContain("rate_limited");
    expect(snapshot.consensus.breakdown[2].detail).toContain("missing_api_key");
  });
});
