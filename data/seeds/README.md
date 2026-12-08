# Demo seeds

This directory will contain reviewed seed inputs for:

- 15 independent Southern California boutiques
- Store segments and Eric-line dummy pricing
- Sample replies covering every classification category

Files:

- `stores.json`: the 15 stores
- `research.json`: results the scanner saved, loaded only for stores that have no result yet
- `outreach-message.txt`: sample message, used until someone saves their own
- `replies.json`: ten made-up replies, one per category

Segment pricing is seeded in `apps/api/src/database.ts` and is a placeholder.

The demo does not depend on Google Sheets or Excel.

`stores.json` contains 15 Southern California stores reviewed on 2026-12-08. Each row records a public home URL, a research URL, city, segment and the official page used as evidence that denim is present. Product inventory changes, so the pre-run must refresh every store and a person must review the extracted brand list before the client walkthrough.

`research.json` contains a saved result for every demo store. It is used only when the database has no saved result. The By the Creek and General Quarters records were manually verified from their public collection pages after the sites rate-limited the demo scanner. Lone Flag is intentionally saved with zero current brands because its storefront says it is not taking orders.

