export function parseNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    const normalized = value.replace(/,/g, "").replace(/%$/, "").trim();
    if (!normalized) {
      return null;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function average(values: Array<number | null | undefined>): number | null {
  const valid = values.filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value),
  );

  if (!valid.length) {
    return null;
  }

  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

export function formatCurrency(
  value: number | null,
  fallback = "Live data unavailable",
): string {
  if (value === null || !Number.isFinite(value)) {
    return fallback;
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value);
}

export function formatCompactCurrency(
  value: number | null,
  fallback = "Data unavailable",
): string {
  if (value === null || !Number.isFinite(value)) {
    return fallback;
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatPercent(
  value: number | null,
  options?: {
    fallback?: string;
    ratio?: boolean;
    maximumFractionDigits?: number;
  },
): string {
  const fallback = options?.fallback ?? "Data unavailable";
  if (value === null || !Number.isFinite(value)) {
    return fallback;
  }

  const normalized = options?.ratio ? value * 100 : value;
  return `${normalized.toFixed(options?.maximumFractionDigits ?? 2)}%`;
}

export function formatNumber(
  value: number | null,
  fallback = "Data unavailable",
): string {
  if (value === null || !Number.isFinite(value)) {
    return fallback;
  }

  return new Intl.NumberFormat("en-US").format(value);
}

export function isoNow(): string {
  return new Date().toISOString();
}
