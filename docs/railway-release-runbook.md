# Railway dry run, release and rollback

This is the operational evidence checklist for EP-23 and EP-29. It does not send email.

## Railway configuration

1. Link the repository to the Railway service.
2. Mount a persistent volume at `/data`.
3. Set `DATABASE_PATH=/data/app.db` and the other names from `.env.example` in Railway.
4. Set a long random `TEAM_KEY`. Never put its value in Git, logs or screenshots.
5. Leave `FORCE_FAIL` empty except during the controlled team dry run.
6. Confirm `GET /api/v1/health` returns `{"ok":true,"db":true}`.

## 15-store preparation and dry run

Run this only against the private Railway URL:

```text
DEMO_BASE_URL=https://<private-service> TEAM_KEY=<private> DRY_RUN_PREPARE=1 pnpm dry-run
```

`DRY_RUN_PREPARE=1` starts missing research and creates a local draft set only when usable findings exist. Nothing is sent. Then run without `DRY_RUN_PREPARE` for the recorded check.

Controlled forced-failure checks are done one at a time by setting `FORCE_FAIL` to `scan`, `draft` or `sort`, redeploying before the freeze, running the relevant button once, confirming the last good result remains, and immediately clearing `FORCE_FAIL`.

## Persistence check across a redeploy

Before the redeploy:

```text
DEMO_BASE_URL=https://<private-service> DRY_RUN_SNAPSHOT_PATH=before-redeploy.json pnpm dry-run
```

After the redeploy:

```text
DEMO_BASE_URL=https://<private-service> DRY_RUN_COMPARE_PATH=before-redeploy.json pnpm dry-run
```

The snapshot is operational evidence and must not contain secrets. Do not commit it.

## Release record

- Hardening work started from main commit: `c958276`.
- Record the release-candidate commit before merging: `________________`.
- Record the previous Railway deployment ID before deploying: `________________`.
- Record the new Railway deployment ID after the health check: `________________`.
- Required path: `dev` to `staging` to `main`, using the repository branch rules.
- A failing automated test blocks `staging`.
- The release may add tables or columns; it must not destructively remove persisted data.

## Freeze

No Railway deploy is allowed from the evening of 8 Dec 2026 until the walkthrough is declared finished. The current repository can be verified locally during the freeze, but deployment waits. Clear `FORCE_FAIL` and record that it is empty before the freeze starts.

## Rollback

1. Confirm the persistent volume is still mounted at `/data`; never delete or replace it.
2. Redeploy the recorded previous Railway deployment or previous main commit.
3. Run the health check and the persistence comparison.
4. If the older application cannot read an additive column/table, stop and roll forward with a compatibility fix. Do not reset or delete the SQLite database.
