# Roadmap

Built: the web app, workout planning, and four widgets (Water, Steps, Condition, Calendar). What follows is in the order I would do it.

## Needs you first

- **Cloud**: the code is ready for Vercel and Neon, both free. The accounts are yours to connect: [docs/HOSTING.md](docs/HOSTING.md). Until then the app only works, and widgets only update, while the Mac is on and reachable.
- **Google Health**: register the production address and connect there: [docs/GOOGLE_HEALTH.md](docs/GOOGLE_HEALTH.md).
- **Real iPhone**: check the points in [docs/IOS.md](docs/IOS.md#check-on-the-iphone).

## Phase 2: complete the core

- [ ] Faster widget updates after a change on the web. iOS now refreshes about every 30 minutes; instant updates need push, and that needs a paid Apple Developer account.
- [ ] Google Health webhooks, so new measurements arrive without asking.
- [ ] Performance archive: monthly and annual overviews.
- [ ] Hevy import from its CSV export, with a preview and duplicate check. Hevy's API needs Hevy Pro.

## Later

- [ ] Reading and logging offline in the web app (the widgets already work offline)
- [ ] Repeating plans, such as Push every Monday
- [ ] Target strain for the day, based on recovery
- [ ] Light appearance (tokens are prepared, switched off)
- [ ] Automatic backups outside the server
