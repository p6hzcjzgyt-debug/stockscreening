# StockScreening — Investment Research Terminal

A full-stack equity research app that turns a ticker and a strategy context into a structured research report, a due-diligence workbench, and an exportable strategy ticket — built with Next.js 14, TypeScript, and live market data.

`Research → Due Diligence → Strategy Fit → Manual Ticket`

![StockScreening overview](docs/screenshot-overview.png)

*Screenshots show illustrative sample data.*

## Why I built this

I wanted a repeatable research workflow instead of jumping between Yahoo Finance tabs, SEC filings, and a notes app. StockScreening forces every idea through the same pipeline: pull live data, score it deterministically, work the due-diligence checklist, and only then produce a position-sized ticket with explicit entry/exit rules. It is a decision-support tool — it does not connect to a brokerage, place trades, or give personalized investment advice.

## What it does

- Accepts a ticker, research prompt, portfolio size, risk profile, and strategy phase
- Pulls live quotes, fundamentals, and price history through a resilient provider chain: Financial Modeling Prep → Yahoo Finance → Alpha Vantage
- Pulls the latest 10-K/10-Q filing links from SEC EDGAR
- Builds a **sentiment consensus** from three independent crowds — pre-scored news articles (Alpha Vantage), StockTwits retail bullish/bearish tags, and Reddit keyword tone — weighted, confidence-rated, and normalized to a single −100..+100 gauge
- Scores each candidate 0–100 with a deterministic scoring engine *before* any narrative is written; the sentiment consensus can shift that score by at most ±8 points, scaled down further when confidence is low
- Optionally layers an AI analyst narrative on top (OpenAI, two paragraphs, generated strictly from the scored data snapshot)
- Renders a research report, bull/bear cases, a due-diligence workbench (separate checklists for stocks vs. funds), and interactive price/volume charts
- Produces a manual strategy ticket — position sizing, entry rules, exit rules, risk warnings — exportable as `.txt`

![Research report with AI narrative](docs/screenshot-report.png)

![Sentiment consensus tab](docs/screenshot-sentiment.png)

## Architecture

```
app/page.tsx                  React client (tabs, charts, forms)
        │  POST /api/research
        ▼
app/api/research/route.ts     Validates request, fans out in parallel:
        ├── lib/data/provider.ts      FMP → Yahoo → Alpha Vantage fallback chain
        ├── lib/data/secEdgar.ts      Ticker → CIK → latest filings
        ├── lib/data/newsSentiment.ts  Pre-scored news articles (Alpha Vantage)
        ├── lib/data/stocktwits.ts     Retail bullish/bearish tags
        ├── lib/data/redditSentiment.ts  Keyword tone across investing subs
        ▼
lib/scoring/scoreStock.ts     Deterministic 0–100 scoring
lib/scoring/scoreSentiment.ts Weighted sentiment consensus (−100..+100)
lib/report/buildResearchReport.ts   One normalized response contract
lib/ai/openaiNarrative.ts     Optional AI narrative (non-fatal if absent)
```

Design decisions I'd defend in an interview:

- **Nulls over fabrication.** If a provider field is missing, the UI shows "Data unavailable" instead of a made-up number. Sources and their statuses are listed on every report.
- **Deterministic before generative.** The score comes from explicit rules on real data. The AI narrative is an optional layer that interprets the snapshot — it never produces the numbers.
- **Provider fallback chain.** Free-tier market data APIs throttle and gap constantly, so every data call tries three providers in order before giving up.
- **Keys stay server-side.** All API keys live in `.env.local` and are only read in route handlers — nothing is exposed to the client.
- **Sentiment is bounded, not believed.** Crowd sentiment is a noisy, often contrarian signal, so the consensus can move the research score by at most ±8 points — scaled down when sources disagree or samples are thin. Sources below minimum sample sizes are excluded entirely rather than guessed at, and the UI says so.

## Tech stack

Next.js 14 (App Router) · TypeScript · React 18 · Recharts · Vitest · Alpha Vantage / FMP / Yahoo Finance / SEC EDGAR APIs · OpenAI (optional)

## Getting started

```bash
git clone https://github.com/<your-username>/stockscreening.git
cd stockscreening
npm install
cp .env.local.example .env.local   # add your API keys
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

Free API keys: [Financial Modeling Prep](https://site.financialmodelingprep.com/developer/docs) · [Alpha Vantage](https://www.alphavantage.co/support/#api-key). `OPENAI_API_KEY` is optional — without it the app runs the full deterministic flow and simply skips the narrative panel. Reddit sentiment is also optional: create a free [script app](https://www.reddit.com/prefs/apps) and set `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET`; StockTwits and news sentiment work without it.

## Quality checks

```bash
npm run typecheck   # strict TypeScript, no emit
npm run test        # Vitest — report builder, API route, formatting utils
npm run build       # production build
```

## Known limitations

- Free-tier providers rate-limit; price history can be delayed or gapped
- Options chain provider is not connected yet (structure suggestions are heuristic)
- Reddit tone scoring is keyword matching, not language understanding — it is deliberately weighted lowest and labeled as naive in the code
- No persistence layer — every run is a fresh request

## Disclaimer

StockScreening is a personal research and educational project. It is not a brokerage, does not execute trades, and its output is not investment advice.
