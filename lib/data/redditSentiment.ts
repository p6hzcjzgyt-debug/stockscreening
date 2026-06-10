import type { ProviderResult, RedditPost, RedditSentimentData } from "@/lib/types";
import { isoNow, round } from "@/lib/utils/number";

/**
 * Reddit retail sentiment — searches investing subreddits for recent posts
 * mentioning the ticker, then applies a naive keyword tone score.
 *
 * Honest limitation: this is keyword matching, not language understanding.
 * "Puts are printing" and "I sold my puts" read the same to it. It is kept
 * deterministic on purpose and weighted lowest in the consensus.
 *
 * Requires a free Reddit script app: https://www.reddit.com/prefs/apps
 *   REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USER_AGENT in .env.local
 */

const SUBREDDITS = "stocks+wallstreetbets+investing+StockMarket+options";
const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const SEARCH_URL = `https://oauth.reddit.com/r/${SUBREDDITS}/search`;

const BULLISH_WORDS = [
  "calls", "moon", "buy", "buying", "long", "bullish", "undervalued",
  "breakout", "beat", "rally", "upside", "accumulate", "dip buy", "printing",
];
const BEARISH_WORDS = [
  "puts", "short", "sell", "selling", "bearish", "overvalued", "crash",
  "dump", "miss", "drill", "downside", "bagholder", "rug", "bubble",
];

let cachedToken: { token: string; expiresAt: number } | null = null;

const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map<
  string,
  { data: RedditSentimentData; retrievedAt: string; expiresAt: number }
>();

async function getAccessToken(): Promise<string | null> {
  const clientId = process.env.REDDIT_CLIENT_ID;
  const clientSecret = process.env.REDDIT_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token;
  }

  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      cache: "no-store",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": process.env.REDDIT_USER_AGENT ?? "StockScreening/1.0",
      },
      body: "grant_type=client_credentials",
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!payload.access_token) return null;

    cachedToken = {
      token: payload.access_token,
      // Refresh one minute before actual expiry.
      expiresAt: Date.now() + ((payload.expires_in ?? 3600) - 60) * 1000,
    };
    return cachedToken.token;
  } catch {
    return null;
  }
}

function scoreTone(text: string): { bullish: number; bearish: number } {
  const normalized = ` ${text.toLowerCase()} `;
  let bullish = 0;
  let bearish = 0;
  for (const word of BULLISH_WORDS) {
    if (normalized.includes(` ${word}`)) bullish += 1;
  }
  for (const word of BEARISH_WORDS) {
    if (normalized.includes(` ${word}`)) bearish += 1;
  }
  return { bullish, bearish };
}

type RedditChild = {
  data?: {
    title?: string;
    selftext?: string;
    permalink?: string;
    ups?: number;
    subreddit?: string;
  };
};

export async function getRedditSentiment(
  ticker: string,
): Promise<ProviderResult<RedditSentimentData>> {
  const retrievedAt = isoNow();
  const label = "Reddit retail sentiment";
  const docsUrl = "https://www.reddit.com/prefs/apps";

  const cached = cache.get(ticker.toUpperCase());
  if (cached && Date.now() < cached.expiresAt) {
    return {
      data: cached.data,
      source: { label, status: "ok", retrievedAt: cached.retrievedAt },
    };
  }

  const token = await getAccessToken();
  if (!token) {
    return {
      data: null,
      source: { label, status: "missing_api_key", url: docsUrl, retrievedAt },
    };
  }

  try {
    const url = new URL(SEARCH_URL);
    url.searchParams.set("q", `"${ticker.toUpperCase()}"`);
    url.searchParams.set("restrict_sr", "1");
    url.searchParams.set("sort", "new");
    url.searchParams.set("t", "week");
    url.searchParams.set("limit", "100");

    const response = await fetch(url, {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": process.env.REDDIT_USER_AGENT ?? "StockScreening/1.0",
      },
    });

    if (response.status === 429) {
      return { data: null, source: { label, status: "rate_limited", retrievedAt } };
    }
    if (!response.ok) {
      return {
        data: null,
        source: { label, status: `http_${response.status}`, retrievedAt },
      };
    }

    const payload = (await response.json()) as {
      data?: { children?: RedditChild[] };
    };
    const children = payload.data?.children ?? [];

    let bullishSignals = 0;
    let bearishSignals = 0;
    const topPosts: RedditPost[] = [];

    for (const child of children) {
      const post = child.data;
      if (!post?.title) continue;
      const tone = scoreTone(`${post.title} ${post.selftext ?? ""}`);
      bullishSignals += tone.bullish;
      bearishSignals += tone.bearish;
      topPosts.push({
        title: post.title,
        url: post.permalink ? `https://www.reddit.com${post.permalink}` : "",
        upvotes: post.ups ?? 0,
        subreddit: post.subreddit ?? "unknown",
      });
    }

    if (!children.length) {
      return { data: null, source: { label, status: "no_mentions", retrievedAt } };
    }

    const totalSignals = bullishSignals + bearishSignals;
    const data: RedditSentimentData = {
      postCount: children.length,
      bullishSignals,
      bearishSignals,
      toneScore:
        totalSignals > 0
          ? round((bullishSignals - bearishSignals) / totalSignals, 4)
          : null,
      topPosts: topPosts.sort((a, b) => b.upvotes - a.upvotes).slice(0, 5),
    };

    cache.set(ticker.toUpperCase(), {
      data,
      retrievedAt,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return { data, source: { label, status: "ok", retrievedAt } };
  } catch {
    return { data: null, source: { label, status: "unavailable", retrievedAt } };
  }
}
