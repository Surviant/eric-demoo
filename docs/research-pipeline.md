# Research pipeline

## Flow

1. `POST /api/v1/stores/:id/research` creates or joins a run.
   A run has 45 seconds (`RUN_TIMEOUT_MS`) and retries once. Runs cut off by a restart are marked failed.
2. The scanner follows the site's robots.txt. The safe fetcher allows only public HTTP(S) destinations on standard ports, validates every redirect, enforces a timeout and caps response size.
3. The scraper reads the store's reviewed `researchUrl`, then the store's public denim product feed where there is one, or otherwise same-origin denim/product links. It asks for US prices and leaves prices out if the site shows another currency. It preserves the evidence URL for every extracted product.
4. Sale items are excluded from margin calculations.
5. A brand needs at least three full-price styles before a typical price and margin are calculated.
6. Unknown brands are labelled `Couldn't determine`; the code never infers a brand from a product name.
7. Completed results are saved in SQLite and become the result shown by the website. A failed run does not replace the last successful result.

## API

- `GET /api/v1/health`
- `GET /api/v1/stores`
- `GET /api/v1/stores/:id`
- `POST /api/v1/stores/:id/research`
- `GET /api/v1/stores/:id/research/:runId`
- `GET /api/v1/stores/:id/research`
- `POST /api/v1/stores/:id/research/use-saved`
- `GET | POST /api/v1/stores/:id/drafts` (POST writes three emails from `selectedFindings`)
- `POST /api/v1/stores/:id/drafts/versions` (saves an edit as a new version)
- `POST /api/v1/stores/:id/drafts/versions/:versionId/approve`
- `POST /api/v1/stores/:id/drafts/reject` and `/undo`
- `GET | PUT /api/v1/outreach-message`
- `GET | PUT /api/v1/voice`
- `GET /api/v1/replies`, `POST /api/v1/replies/sort`

There is no endpoint that sends email.

## Demo data

The 15-store seed lives in `data/seeds/stores.json`. Google Sheets and Excel are not used. Run research again before the walkthrough and manually check the returned brands against their evidence URLs because store inventory can change.

