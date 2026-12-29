# WRKOUT

Private performance dashboard for one person: steps, energy, sleep, strain, recovery, water, and training that you log or plan. Mobile only, installed on an iPhone Home Screen, with a native companion for widgets.

## Start

Needs Node 24. Nothing else: without a `DATABASE_URL` the app keeps its data in an embedded Postgres under `data/personal`.

```sh
npm install
cp .env.example .env.local
npm run dev            # http://localhost:3200, first visit asks you to create the password
npm run google:check   # are the Google keys and redirect address right?
npm run dev:fixtures   # http://localhost:3201, invented data, password: fixtures-only
```

On a computer the app opens inside an iPhone-sized preview. Pick another size at the top.

**Fixtures never touch your own data.** They live in `data/fixtures`, are always labelled "Fixture data" in the app and "Fixture" on the widgets, and are refused by a production server.

## Open it on your iPhone

1. Put the iPhone and the Mac on the same Wi-Fi.
2. Run `npm run dev:lan` (your data) or `npm run dev:fixtures -- --lan` (fixtures).
3. In Safari open `http://<name-of-your-mac>.local:3200` (or `:3201`). `scutil --get LocalHostName` prints the name.
4. Share › Add to Home Screen for the full-screen app.

This is plain http, so use it on a network you trust. For the widgets see [docs/IOS.md](docs/IOS.md).

## In the cloud

WRKOUT is made to run on Vercel with a Neon database, both on their free plan, so it works while your Mac is off. Steps, limits and costs: [docs/HOSTING.md](docs/HOSTING.md).

## Backup

- **Export:** Settings › Export all data gives one JSON file. Passwords and Google keys are not in it.
- **Restore:** stop the server, then `npm run db:restore -- backup.json`.
- The embedded database copies itself before a migration. Migrations only add; removed workouts and water are marked, not erased.

## Tests

```sh
npm run typecheck
npm test               # calculations: dates, scores, records
npm run test:db        # API and storage, against a throwaway database
NEXT_DIST_DIR=.next-e2e npm run build && npm run e2e   # the app in WebKit at iPhone size
```

The scripts call tools through `node node_modules/…` because the `::` in the parent folder's name breaks `npx`.

## More

[Architecture](ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Hosting](docs/HOSTING.md) · [Google Health](docs/GOOGLE_HEALTH.md) · [How the scores work](docs/SCORES.md) · [iPhone app and widgets](docs/IOS.md)
