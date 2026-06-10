import { NextResponse } from "next/server";
import { getDailySeries, getGlobalQuote, getOverview } from "@/lib/data/provider";
import { getSecFilings } from "@/lib/data/secEdgar";
import { getNewsSentiment } from "@/lib/data/newsSentiment";
import { getRetailSentiment } from "@/lib/data/stocktwits";
import { getRedditSentiment } from "@/lib/data/redditSentiment";
import { generateNarrative } from "@/lib/ai/openaiNarrative";
import { buildResearchResponse } from "@/lib/report/buildResearchReport";
import { buildSentimentSnapshot } from "@/lib/scoring/scoreSentiment";
import {
  RISK_PROFILES,
  STRATEGY_PHASES,
  type ResearchRequest,
  type RiskProfile,
  type StrategyPhase,
} from "@/lib/types";

export const dynamic = "force-dynamic";

function isRiskProfile(value: unknown): value is RiskProfile {
  return typeof value === "string" && RISK_PROFILES.includes(value as RiskProfile);
}

function isStrategyPhase(value: unknown): value is StrategyPhase {
  return (
    typeof value === "string" &&
    STRATEGY_PHASES.includes(value as StrategyPhase)
  );
}

function parseResearchRequest(body: unknown): ResearchRequest | string {
  if (!body || typeof body !== "object") {
    return "Request body must be a JSON object.";
  }

  const candidate = body as Record<string, unknown>;
  const ticker = typeof candidate.ticker === "string" ? candidate.ticker.trim().toUpperCase() : "";
  const prompt = typeof candidate.prompt === "string" ? candidate.prompt.trim() : undefined;
  const portfolioSize =
    typeof candidate.portfolioSize === "number"
      ? candidate.portfolioSize
      : Number(candidate.portfolioSize);

  if (!ticker || !/^[A-Z][A-Z0-9.-]{0,9}$/.test(ticker)) {
    return "Ticker must be 1-10 characters and contain only letters, numbers, dots, or hyphens.";
  }

  if (!Number.isFinite(portfolioSize) || portfolioSize <= 0) {
    return "Portfolio size must be a positive number.";
  }

  if (!isRiskProfile(candidate.riskProfile)) {
    return `Risk profile must be one of: ${RISK_PROFILES.join(", ")}.`;
  }

  if (!isStrategyPhase(candidate.strategyPhase)) {
    return `Strategy phase must be one of: ${STRATEGY_PHASES.join(", ")}.`;
  }

  return {
    ticker,
    prompt,
    portfolioSize,
    riskProfile: candidate.riskProfile,
    strategyPhase: candidate.strategyPhase,
  };
}

export async function POST(request: Request) {
  let parsedBody: unknown;

  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const normalizedRequest = parseResearchRequest(parsedBody);
  if (typeof normalizedRequest === "string") {
    return NextResponse.json(
      { error: normalizedRequest },
      { status: 400 },
    );
  }

  try {
    const [
      quoteResult,
      overviewResult,
      dailySeriesResult,
      secResult,
      newsResult,
      retailResult,
      redditResult,
    ] = await Promise.all([
      getGlobalQuote(normalizedRequest.ticker),
      getOverview(normalizedRequest.ticker),
      getDailySeries(normalizedRequest.ticker),
      getSecFilings(normalizedRequest.ticker),
      getNewsSentiment(normalizedRequest.ticker),
      getRetailSentiment(normalizedRequest.ticker),
      getRedditSentiment(normalizedRequest.ticker),
    ]);

    const sentiment = buildSentimentSnapshot({
      newsResult,
      retailResult,
      redditResult,
    });

    const researchResponse = buildResearchResponse({
      request: normalizedRequest,
      quoteResult,
      overviewResult,
      dailySeriesResult,
      secResult,
      sentiment,
    });

    // Augment with an AI narrative when OpenAI is configured. Failure is non-fatal.
    const narrative = await generateNarrative(researchResponse);
    if (narrative) {
      researchResponse.narrative = narrative;
    }

    return NextResponse.json(researchResponse);
  } catch {
    return NextResponse.json(
      {
        error:
          "Unable to build the research response right now. Please try again in a moment.",
      },
      { status: 500 },
    );
  }
}
