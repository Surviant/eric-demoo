# Eric Demo

Monorepo for the Park Showroom follow-up demo.

## Run it

```
pnpm install
pnpm start
```

Open http://localhost:3000. One server serves the landing page, the demo sign-in, the app and the API. No API key is needed.

The sign-in accepts anything and protects nothing. Add real access control before putting this on a public address.

## Boundaries

- `apps/api`: Node.js API and the single deployable Railway service.
- `apps/web/public`: Landing page (`index.html`), demo sign-in (`login.html`) and the app (`app.html`, `app.js`, `map.js`). Plain HTML, CSS and JavaScript.
- `packages/contracts`: API request, response and validation contracts shared by both apps.
- `packages/scraper`: Boutique website fetching and denim/price extraction.
- `packages/margin-engine`: Deterministic margin calculations.
- `packages/email-generator`: Tone guidelines and the local draft writer. `DraftWriter` is the interface to implement if an AI provider is added later.
- `data/seeds`: The 15 demo stores and sample reply inputs. No Google Sheet dependency.
- `docs`: Local architecture and integration notes.

## Demo rules

- Everything is displayed and managed inside the website.
- Stores are persisted directly in the application database.
- The demo generates and approves drafts but does not send email.
- `packages/contracts` is the integration boundary between backend work and the website.
- Tone guidelines are saved once and reused for every draft. Source emails are never stored.

