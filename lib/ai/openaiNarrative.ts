import type { ResearchResponse } from "@/lib/types";

const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

function fmtPct(value: number | null | undefined): string {
  return value !== null && value !== undefined
    ? `${(value * 100).toFixed(1)}%`
    : "N/A";
}

function fmtBillions(value: number | null | undefined): string {
  return value !== null && value !== undefined
    ? `$${(value / 1e9).toFixed(2)}B`
    : "N/A";
}

function buildPrompt(r: ResearchResponse): string {
  const { ticker, companyName, fundamentals, technicals, report, ticket, quote } = r;

  const lines = [
    `You are a professional equity research analyst. Write a tight 2-paragraph investment narrative for ${companyName} (${ticker}).`,
    "",
    "DATA SNAPSHOT:",
    `  Strategy: ${ticket.strategyPhase} | Risk profile: ${ticket.riskProfile}`,
    `  Score: ${report.score}/100 | Risk label: ${report.risk}`,
    `  Price: ${quote.price ?? "N/A"} | Change: ${fmtPct(quote.changePercent !== null ? quote.changePercent / 100 : null)} | Volume: ${quote.volumeStatus}`,
    `  Trend: ${technicals.trend} | Volatility: ${technicals.volatility} | Setup score: ${technicals.setupQuality}/100`,
    `  MA50: ${technicals.movingAverage50 ?? "N/A"} | MA200: ${technicals.movingAverage200 ?? "N/A"}`,
    `  Sector: ${fundamentals.sector ?? "N/A"} | Industry: ${fundamentals.industry ?? "N/A"}`,
    `  Market cap: ${fmtBillions(fundamentals.marketCap)} | Revenue TTM: ${fmtBillions(fundamentals.revenueTTM)}`,
    `  P/E: ${fundamentals.peRatio ?? "N/A"} | P/S: ${fundamentals.priceToSales ?? "N/A"} | EV/EBITDA: ${fundamentals.evToEbitda ?? "N/A"}`,
    `  Profit margin: ${fmtPct(fundamentals.profitMargin)} | Operating margin: ${fmtPct(fundamentals.operatingMargin)}`,
    `  ROE: ${fmtPct(fundamentals.returnOnEquity)} | Debt/Equity: ${fundamentals.debtToEquity ?? "N/A"} | Current ratio: ${fundamentals.currentRatio ?? "N/A"}`,
    `  Beta: ${fundamentals.beta ?? "N/A"}`,
    r.sentiment && r.sentiment.consensus.sourcesUsed > 0
      ? `  Sentiment consensus: ${r.sentiment.consensus.direction} at ${r.sentiment.consensus.score} on a -100..100 scale (confidence: ${r.sentiment.consensus.confidence}, ${r.sentiment.consensus.sourcesUsed} sources)`
      : "",
    fundamentals.description ? `  Description: ${fundamentals.description.slice(0, 250)}` : "",
    "",
    "INSTRUCTIONS:",
    "Paragraph 1 — investment thesis: synthesize the fundamentals, valuation, and strategy fit into a coherent thesis. Be specific about the numbers.",
    "Paragraph 2 — risks and action: name the top 2 risks given the data, then close with a clear recommended action aligned to the strategy phase.",
    "Tone: professional, direct, no fluff. Do not repeat the raw numbers verbatim — interpret them.",
  ];

  return lines.filter(Boolean).join("\n");
}

type OpenAIResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};

/**
 * Calls OpenAI to generate a 2-paragraph analyst narrative for the given research result.
 * Returns null if the API key is absent or the call fails — callers should treat null
 * as "narrative not available" and fall back to the deterministic report text.
 */
export async function generateNarrative(
  response: ResearchResponse,
): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  try {
    const res = await fetch(OPENAI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: buildPrompt(response) }],
        max_tokens: 450,
        temperature: 0.35,
      }),
    });

    if (!res.ok) return null;

    const data = (await res.json()) as OpenAIResponse;
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}
