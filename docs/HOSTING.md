# Hosting

The web app, the API and the database run in the cloud, so the iPhone and widgets work while your Mac is off. A push to `main` updates the web app; nothing has to be installed again.

| Part | Where | Cost |
| --- | --- | --- |
| Web app, API, daily sync | Vercel Hobby, Frankfurt | €0 |
| Database | Neon Free, Frankfurt | €0 |
| iPhone app and widgets | Your own Apple account | €0, or $99 a year (below) |

**Limits of the free plans.** Vercel Hobby is for personal, non-commercial use and runs a scheduled job once a day, somewhere within the hour. Neon Free has 1 GB of storage and 100 compute hours a month, and sleeps after 5 minutes without use, so the first request then takes a moment longer. Neon does not bill beyond the free plan: writing stops when it is full. Expected use is about 30 compute hours a month. Nothing here can start to cost money without you choosing a paid plan.

## Set up once

1. **GitHub.** This folder is a repository of its own. A **private** GitHub repository is the better choice: the code holds no keys or health data, but nobody else needs it.
2. **Vercel.** [vercel.com/new](https://vercel.com/new) › import the repository. Don't deploy yet if it asks for settings; `vercel.json` already holds them.
3. **Database.** In the Vercel project: Storage › Create › Neon, region Frankfurt, Free plan. Connect it to **Production only**. This fills in `DATABASE_URL`.
4. **Settings › Environment Variables**, all for *Production* only and marked *Sensitive*: 

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Filled in by Neon. Check that at least the first is there |
   | `SETUP_TOKEN` | `openssl rand -hex 12`. You need it once, to create the password |
   | `CRON_SECRET` | `openssl rand -hex 32` |
   | `HEALTH_TOKEN_KEY` | `openssl rand -base64 32`. Keep a copy in your password manager |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The same as in `.env.local` |
   | `APP_URL` | `https://YOUR-PRODUCTION-ADDRESS`, without a slash at the end. Also change it if you add a domain |

   Leave *Automatically expose System Environment Variables* on. Don't add `APP_DATA`; it is only for fixtures.
5. **Deploy.** The build creates the tables, templates, categories and settings. It adds no workouts or measurements.
6. **Open the address**, enter the setup code and choose a password. After that the code has no use; it can stay.
7. **Google.** Register `https://YOUR-PRODUCTION-ADDRESS/api/v1/health/callback`, fill in the branding page and connect: [GOOGLE_HEALTH.md](GOOGLE_HEALTH.md). The home page and privacy policy it asks for are at `/about` and `/privacy`.
8. **iPhone.** Safari › the address › Share › Add to Home Screen. In Settings › Access and Face ID, set up Face ID. Then put the address in `WRKOUT_SERVER` in `ios/Config/Project.xcconfig`, and connect the WRKOUT app with it.

Keep the production address. Face ID belongs to that address; on another one you sign in with the password and set it up again.

## Real and invented data

- Production only opens a database with your own data. It refuses one with fixtures.
- A preview deployment (any branch other than `main`) is always in fixture mode and refuses your own data. Without a database of its own it does not work; that is safe, and you can add a second Neon database for *Preview* later.
- `data/personal` on the Mac is separate from production. To take over what you logged there: Settings › Export all data, then `DATABASE_URL="…" npm run db:restore -- backup.json`. Google data can simply be imported again.

## Backups

Neon Free keeps only a short history. Make an export now and then: Settings › Export all data.

## iPhone app: the 7 days

| Option | What it means |
| --- | --- |
| Free Apple account | €0. App and widgets stop after 7 days, until you press Run in Xcode again. Unsent water is kept |
| Apple Developer Program | $99 a year. Install about once a year. Also allows push updates for widgets |

The web app on the Home Screen never expires. Only the widgets depend on this choice.
