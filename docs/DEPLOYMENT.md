# Deployment

The app is a single Next.js project. API routes run on the Node.js runtime and keep no state.

**Vercel**

1. Import the repository.
2. Framework preset: Next.js. No build settings needed.
3. Optional environment variables: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`).
4. Deploy.

**Limits**

* Serverless request bodies are limited (about 4.5 MB on Vercel), so uploads are capped at 4 MB per file. Large photos are downscaled in the browser first.
* `/api/ingest` and `/api/extract` allow up to 60 s (PDF parsing and optional AI calls); `/api/reconcile` up to 30 s. If the reconcile payload is over ~4 MB the browser runs the same engine locally.
* `unpdf` is listed in `serverExternalPackages` so pdf.js is not bundled.

**Why no database**

The workspace is stored in the user's browser (IndexedDB). That keeps the demo free of infrastructure and keeps data private. The workflow reducer
(`lib/exceptions/workflow.ts`) is pure and API-shaped, so a database can replace IndexedDB later without changing the UI.

**Self-hosting**: `npm run build && npm start`.

**GitHub Actions**

* `.github/workflows/ci.yml` runs typecheck, lint, tests and the production build on every push to `main` and on pull requests.
* `.github/workflows/deploy.yml` deploys `main` to Vercel. GitHub Pages cannot host this app because it needs server-side API routes.
  Add the repository secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (from `vercel link` / your Vercel account). Without them the job skips itself.
