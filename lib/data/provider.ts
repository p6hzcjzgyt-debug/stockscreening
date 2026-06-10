import * as fmp from "@/lib/data/fmp";
import * as yahoo from "@/lib/data/yahooFinance";
import * as av from "@/lib/data/alphaVantage";
import type {
  AlphaVantageDailyPoint,
  AlphaVantageOverviewData,
  AlphaVantageQuoteData,
  ProviderResult,
} from "@/lib/types";

/**
 * Provider chain — explicit user choice on 2026-05-12: FMP primary.
 * Yahoo Finance and Alpha Vantage stay as silent fallbacks in case FMP's
 * stable API throttles or an endpoint requires a paid plan.
 */

export async function getGlobalQuote(
  ticker: string,
): Promise<ProviderResult<AlphaVantageQuoteData>> {
  const primary = await fmp.getGlobalQuote(ticker);
  if (primary.data !== null) return primary;
  const secondary = await yahoo.getGlobalQuote(ticker);
  if (secondary.data !== null) return secondary;
  return av.getGlobalQuote(ticker);
}

export async function getOverview(
  ticker: string,
): Promise<ProviderResult<AlphaVantageOverviewData>> {
  const primary = await fmp.getOverview(ticker);
  if (primary.data !== null) return primary;
  const secondary = await yahoo.getOverview(ticker);
  if (secondary.data !== null) return secondary;
  return av.getOverview(ticker);
}

export async function getDailySeries(
  ticker: string,
): Promise<ProviderResult<AlphaVantageDailyPoint[]>> {
  const primary = await fmp.getDailySeries(ticker);
  if (primary.data !== null) return primary;
  const secondary = await yahoo.getDailySeries(ticker);
  if (secondary.data !== null) return secondary;
  return av.getDailySeries(ticker);
}
