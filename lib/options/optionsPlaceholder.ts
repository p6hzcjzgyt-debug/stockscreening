import type { OptionsSnapshot, StrategyPhase } from "@/lib/types";

export const OPTIONS_CHAIN_WARNING =
  "Options-chain provider not connected yet. Do not size options positions without live chain data, bid/ask spread, implied volatility, open interest, expiration, and max loss.";

export function buildOptionsPlaceholder(strategyPhase: StrategyPhase): OptionsSnapshot {
  if (strategyPhase === "Options Income") {
    return {
      available: false,
      structure:
        "Placeholder only: review covered calls or cash-secured puts manually after confirming live chain liquidity and defined risk.",
      riskNote: OPTIONS_CHAIN_WARNING,
      source: "Options placeholder",
    };
  }

  if (strategyPhase === "Hedge / Downside Protection") {
    return {
      available: false,
      structure:
        "Placeholder only: evaluate protective puts or collars manually once live chain data is connected.",
      riskNote: OPTIONS_CHAIN_WARNING,
      source: "Options placeholder",
    };
  }

  return {
    available: false,
    structure:
      "No live options structure is generated in this MVP. Manual review is required before considering any derivatives overlay.",
    riskNote: OPTIONS_CHAIN_WARNING,
    source: "Options placeholder",
  };
}
