# Maitri Tech: AI reconciliation demo

A working demo of the product described in the Maitri Tech brief: an AI reconciliation layer for Indian businesses on Tally,
starting with multi-outlet restaurants. It matches the company's **Tally books** against **vendor statements**, **Swiggy and Zomato payout
reports**, **bank statements** and **GST data (GSTR-2B)**, finds every mismatch, and tells the founder what to do.

It is a **demo-grade build (about 60-65 on a 0-100 scale where 100 is production)**: every feature in the brief works on real files, but there is no
login, no database and no Tally integration beyond file upload. See [What is not production-grade](#what-is-not-production-grade).

> **All data is synthetic.** GSTINs are fake (checksum-valid only). Swiggy and Zomato column layouts are **simulated** because the official formats are not
> public. Tax rates (TDS 194O, TCS) are configurable because public guidance conflicts.

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

Open the app and click **Load sample data**. It uploads 15 bundled files (two restaurants, Swiggy + Zomato, 8 vendors, one month) through the *same*
upload pipeline a user would use, then reconciles them. You should see **25 exceptions** and a **cash-at-risk of about ₹1.07 L**.

Optional AI extraction: copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`. Vendor PDFs and photos are then read by Claude
(`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`); without a key the app uses local parsing and labels the mode honestly in the UI.

## What the demo covers

| Brief requirement | Where |
| --- | --- |
| FR-1..5 upload Tally, vendor statements (PDF/Excel/photo), Swiggy/Zomato, bank, GST | `/upload`, `POST /api/ingest` |
| FR-6 reject bad files with clear messages, keep upload history | `/upload` history, `/activity`; try the files in `public/samples/invalid/` |
| FR-7 AI extraction of statements | `lib/extraction/*`, mode banner on `/extraction/[id]` |
| FR-8 one common settlement format for Swiggy and Zomato | `SettlementRecord` in `lib/domain/types.ts`, `lib/parsers/aggregators.ts` |
| FR-9 analysts correct extracted rows | `/extraction/[id]` editable grid; fixing the photo row removes exception X1 |
| FR-10..12 books vs vendors, payouts vs bank and Tally, books vs GST | `/reconciliations`, `lib/engine/recon.ts` |
| FR-13 finance rules with tests | `lib/engine/rules/registry.ts`, `/rules`, `tests/rules.test.ts`, `tests/golden.test.ts` |
| FR-14, 15 every record labelled, per-outlet | status chips on `/reconciliations`, outlet filter, `/outlets` |
| FR-16..20 exception list, review, side-by-side, resolve/comment/escalate, filter/sort | `/exceptions` and its drawer |
| FR-21 what to do | recommended action per exception, "What to do this week" on the dashboard |
| FR-22 match rates per source and outlet | dashboard, `/reconciliations`, `/outlets` |
| Alerts | alert bell, toasts, `/activity` |

## Architecture

```
Browser (Next.js app router, zustand + IndexedDB)  <->  stateless API routes (app/api/*)  <->  pure TypeScript engine (lib/engine)
```

* **No database and no server state.** The server parses, extracts and reconciles, then returns JSON. The workspace (files, parsed data, results,
  comments, activity) lives in the browser's IndexedDB, so it survives a refresh and the app deploys to Vercel unchanged.
* The engine (`lib/engine`, `lib/domain`, `lib/config`) is isomorphic: it runs on the server by default and in the browser if a payload is too large for the host.
* Parsers (`lib/parsers`) detect headers by synonyms, so reasonable variations of an export still load.
* Money is always integer paise. Amounts within ₹1 are treated as rounding.

```
app/            pages and API routes          lib/engine/      matching passes, recons, rules registry, exceptions
components/     UI kit and feature components lib/parsers/     classifier + one parser per file kind
lib/client/     store, pipeline, API wrappers lib/extraction/  provider abstraction: Claude, local PDF, demo fixture
scripts/        sample-data generator, smoke  tests/           unit, parser, rule, golden and API tests
public/samples/ generated sample files        docs/            plan, data formats, rules, planted issues
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run generate:samples` | regenerates `public/samples/*`, `lib/config/manifest.json`, the photo fixture and `docs/PLANTED_DISCREPANCIES.md` (seeded, deterministic) |
| `npm test` | Vitest: domain, parsers, rule examples, golden end-to-end (all 25 planted issues found, nothing else), API routes |
| `npm run smoke` | Playwright check against a running app (`BASE_URL`, default `http://localhost:3000`) |
| `npm run verify` | typecheck + lint + tests + build |

## Demo script (10 minutes)

1. Dashboard empty state, then **Load sample data**: watch the files go through classification and reconciliation.
2. Dashboard: cash at risk, prioritised "What to do this week" with copyable dispute messages.
3. Exceptions: open *Zomato short payment*, *Swiggy commission 25% vs 22%* and *Duplicate booking of Fresh Farms bill*. Show the side-by-side records and resolve one.
4. Extraction review: open the Shree Ganesh photo, correct the red 4,726 to 4,720, save. The low-severity exception disappears.
5. Upload: drop `public/samples/invalid/meeting_notes.txt` to see the rejection message and history.
6. Outlets and Finance rules: show where the leak differs by outlet and the tested rules.

## What is not production-grade

* No login, roles, multi-tenancy or audit trail. The workspace is one browser's IndexedDB (clearing site data loses it).
* No Tally integration beyond uploaded exports. No Windows agent, XML/ODBC sync or write-back.
* One month, one company GSTIN. Aggregator layouts are simulated; adapt the column maps in `lib/parsers/aggregators.ts` to real exports.
* The sample photo uses a **pre-recorded** extraction when no AI key is set (it is not OCR). Any other photo needs `ANTHROPIC_API_KEY`.
* Fuzzy matching thresholds are heuristic and untuned. No ML beyond the optional extraction call.
* Not covered: GSTR-1/3B outward reconciliation, 26AS/AIS, POS sales reconciliation, credit/debit notes in GSTR-2B.
* 4 MB per file and about 4 MB reconcile payload on the host (above that the browser runs the engine).

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In short: import the repo into Vercel, optionally set `ANTHROPIC_API_KEY`, deploy. No database is required.

## Differences from the original plan

`docs/IMPLEMENTATION_PLAN.md` is the plan written before the build. The build follows it with these deliberate changes: hand-rolled UI components instead of shadcn,
Claude extraction through tool-use (structured output via a forced tool call), `cacheComponents` disabled, in-transit Week-44 payouts are excluded from match-rate statistics, and
the Tally ledger CSV is de-duplicated against the Day Book.
