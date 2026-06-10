import type { ProviderResult, SecFilingsData, SourceRecord } from "@/lib/types";
import { isoNow } from "@/lib/utils/number";

const SEC_TICKER_URL = "https://www.sec.gov/files/company_tickers.json";
const SEC_ARCHIVES_PREFIX = "https://www.sec.gov/Archives/edgar/data";

type TickerLookupEntry = {
  cik_str: number;
  ticker: string;
  title: string;
};

type RecentFilings = {
  form?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
};

type SubmissionsPayload = {
  filings?: {
    recent?: RecentFilings;
  };
};

let tickerLookupPromise: Promise<Map<string, TickerLookupEntry> | null> | null = null;

function getSecHeaders() {
  const userAgent = process.env.SEC_USER_AGENT;
  if (!userAgent) {
    return null;
  }

  return {
    "User-Agent": userAgent,
    Accept: "application/json",
  };
}

async function loadTickerLookup(): Promise<{
  map: Map<string, TickerLookupEntry> | null;
  source: SourceRecord;
}> {
  const retrievedAt = isoNow();
  const headers = getSecHeaders();

  if (!headers) {
    return {
      map: null,
      source: {
        label: "SEC EDGAR ticker lookup",
        status: "missing_user_agent",
        url: SEC_TICKER_URL,
        retrievedAt,
      },
    };
  }

  if (!tickerLookupPromise) {
    tickerLookupPromise = fetch(SEC_TICKER_URL, {
      cache: "no-store",
      headers,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`SEC ticker lookup failed with ${response.status}`);
        }

        const payload = (await response.json()) as Record<string, TickerLookupEntry>;
        const lookup = new Map<string, TickerLookupEntry>();

        Object.values(payload).forEach((entry) => {
          lookup.set(entry.ticker.toUpperCase(), entry);
        });

        return lookup;
      })
      .catch(() => null);
  }

  const map = await tickerLookupPromise;
  return {
    map,
    source: {
      label: "SEC EDGAR ticker lookup",
      status: map ? "ok" : "unavailable",
      url: SEC_TICKER_URL,
      retrievedAt,
    },
  };
}

function buildFilingUrl(cik: string, accessionNumber: string, document: string): string {
  return `${SEC_ARCHIVES_PREFIX}/${Number(cik)}/${accessionNumber.replaceAll("-", "")}/${document}`;
}

function findLatestFiling(payload: SubmissionsPayload, formType: "10-K" | "10-Q", cik: string) {
  const recent = payload.filings?.recent;
  if (!recent?.form || !recent.accessionNumber || !recent.primaryDocument) {
    return null;
  }

  const index = recent.form.findIndex((form) => form === formType);
  if (index === -1) {
    return null;
  }

  const accessionNumber = recent.accessionNumber[index];
  const primaryDocument = recent.primaryDocument[index];

  if (!accessionNumber || !primaryDocument) {
    return null;
  }

  return buildFilingUrl(cik, accessionNumber, primaryDocument);
}

export async function getSecFilings(
  ticker: string,
): Promise<ProviderResult<SecFilingsData> & { sources: SourceRecord[] }> {
  const lookup = await loadTickerLookup();
  const entry = lookup.map?.get(ticker.toUpperCase());
  const retrievedAt = isoNow();

  if (!entry) {
    const status = lookup.map ? "not_found" : lookup.source.status;
    return {
      data: {
        cik: null,
        latest10KUrl: null,
        latest10QUrl: null,
      },
      source: {
        label: "SEC EDGAR filings",
        status,
        url: lookup.source.url,
        retrievedAt,
      },
      sources: [lookup.source],
    };
  }

  const paddedCik = String(entry.cik_str).padStart(10, "0");
  const submissionsUrl = `https://data.sec.gov/submissions/CIK${paddedCik}.json`;
  const headers = getSecHeaders();

  if (!headers) {
    return {
      data: {
        cik: paddedCik,
        latest10KUrl: null,
        latest10QUrl: null,
      },
      source: {
        label: "SEC EDGAR filings",
        status: "missing_user_agent",
        url: submissionsUrl,
        retrievedAt,
      },
      sources: [lookup.source],
    };
  }

  try {
    const response = await fetch(submissionsUrl, {
      cache: "no-store",
      headers,
    });

    if (!response.ok) {
      return {
        data: {
          cik: paddedCik,
          latest10KUrl: null,
          latest10QUrl: null,
        },
        source: {
          label: "SEC EDGAR filings",
          status: `http_${response.status}`,
          url: submissionsUrl,
          retrievedAt,
        },
        sources: [lookup.source],
      };
    }

    const payload = (await response.json()) as SubmissionsPayload;
    const latest10KUrl = findLatestFiling(payload, "10-K", paddedCik);
    const latest10QUrl = findLatestFiling(payload, "10-Q", paddedCik);

    return {
      data: {
        cik: paddedCik,
        latest10KUrl,
        latest10QUrl,
      },
      source: {
        label: "SEC EDGAR filings",
        status: "ok",
        url: submissionsUrl,
        retrievedAt,
      },
      sources: [
        lookup.source,
        {
          label: "SEC EDGAR filings",
          status: "ok",
          url: submissionsUrl,
          retrievedAt,
        },
        ...(latest10KUrl
          ? [
              {
                label: "Latest 10-K",
                status: "ok",
                url: latest10KUrl,
                retrievedAt,
              },
            ]
          : []),
        ...(latest10QUrl
          ? [
              {
                label: "Latest 10-Q",
                status: "ok",
                url: latest10QUrl,
                retrievedAt,
              },
            ]
          : []),
      ],
    };
  } catch {
    return {
      data: {
        cik: paddedCik,
        latest10KUrl: null,
        latest10QUrl: null,
      },
      source: {
        label: "SEC EDGAR filings",
        status: "unavailable",
        url: submissionsUrl,
        retrievedAt,
      },
      sources: [lookup.source],
    };
  }
}
