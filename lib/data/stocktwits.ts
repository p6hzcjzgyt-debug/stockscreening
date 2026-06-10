import type { ProviderResult, RetailSentimentData } from "@/lib/types";
import { isoNow, round } from "@/lib/utils/number";

/**
 * StockTwits symbol stream — retail investors tag posts Bullish or Bearish.
 * Public endpoint, no API key. We sample the most recent ~30 messages and
 * count explicit sentiment tags; untagged messages are excluded from the
 * bullish percentage rather than guessed at.
 */

const STOCKTWITS_URL = "https://api.stocktwits.com/api/2/streams/symbol";

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<
  string,
  { data: RetailSentimentData; retrievedAt: string; expiresAt: number }
>();

type StocktwitsMessage = {
  entities?: { sentiment?: { basic?: string } | null };
};

export async function getRetailSentiment(
  ticker: string,
): Promise<ProviderResult<RetailSentimentData>> {
  const retrievedAt = isoNow();
  const label = "StockTwits retail sentiment";
  const symbolUrl = `https://stocktwits.com/symbol/${ticker.toUpperCase()}`;

  const cached = cache.get(ticker.toUpperCase());
  if (cached && Date.now() < cached.expiresAt) {
    return {
      data: cached.data,
      source: { label, status: "ok", url: symbolUrl, retrievedAt: cached.retrievedAt },
    };
  }

  try {
    const response = await fetch(
      `${STOCKTWITS_URL}/${encodeURIComponent(ticker.toUpperCase())}.json`,
      { cache: "no-store", headers: { Accept: "application/json" } },
    );

    if (response.status === 404) {
      return {
        data: null,
        source: { label, status: "unknown_symbol", url: symbolUrl, retrievedAt },
      };
    }
    if (response.status === 429) {
      return {
        data: null,
        source: { label, status: "rate_limited", url: symbolUrl, retrievedAt },
      };
    }
    if (!response.ok) {
      return {
        data: null,
        source: { label, status: `http_${response.status}`, url: symbolUrl, retrievedAt },
      };
    }

    const payload = (await response.json()) as { messages?: StocktwitsMessage[] };
    const messages = Array.isArray(payload.messages) ? payload.messages : [];

    let bullishCount = 0;
    let bearishCount = 0;
    for (const message of messages) {
      const tag = message.entities?.sentiment?.basic;
      if (tag === "Bullish") bullishCount += 1;
      if (tag === "Bearish") bearishCount += 1;
    }

    const taggedCount = bullishCount + bearishCount;
    const data: RetailSentimentData = {
      bullishCount,
      bearishCount,
      taggedCount,
      messageCount: messages.length,
      bullishPercent:
        taggedCount > 0 ? round((bullishCount / taggedCount) * 100, 1) : null,
    };

    cache.set(ticker.toUpperCase(), {
      data,
      retrievedAt,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return { data, source: { label, status: "ok", url: symbolUrl, retrievedAt } };
  } catch {
    return {
      data: null,
      source: { label, status: "unavailable", url: symbolUrl, retrievedAt },
    };
  }
}
