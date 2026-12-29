# Google Health

WRKOUT reads steps, energy, heart rate, sleep and overnight measurements from the Google Health API, where a Fitbit Air stores them. It never writes anything back.

## Set up once

All links open [Google Cloud Console](https://console.cloud.google.com). Check that the WRKOUT project is selected at the top.

1. **Enable the API.** [APIs & Services › Library](https://console.cloud.google.com/apis/library) › *Google Health API* › Enable.
2. **Permissions.** [Google Auth Platform › Data Access](https://console.cloud.google.com/auth/scopes) › Add scopes. All four only read, and start with `https://www.googleapis.com/auth/googlehealth.`:

   | Ends with | Gives |
   | --- | --- |
   | `activity_and_fitness.readonly` | Steps, calories, active zone minutes |
   | `health_metrics_and_measurements.readonly` | Heart rate, HRV, breathing, oxygen, skin temperature |
   | `sleep.readonly` | Sleep and stages |
   | `settings.readonly` | Tracker name, battery and last phone sync. Optional |

3. **Audience.** [Audience](https://console.cloud.google.com/auth/audience): type *External*.
   - **To test:** add your own Google account under *Test users*. Without that you get "Access blocked". Google ends a test connection after 7 days.
   - **To keep it connected:** fill in the [Branding](https://console.cloud.google.com/auth/branding) page with the production addresses below, then **Publish app** and connect again. Publishing does not make any data public.

     | Field | Value |
     | --- | --- |
     | Authorized domain | `YOUR-PRODUCTION-ADDRESS`, without https:// |
     | Application home page | `https://YOUR-PRODUCTION-ADDRESS/about` |
     | Privacy policy | `https://YOUR-PRODUCTION-ADDRESS/privacy` |

     If Google asks to prove that the address is yours: in Search Console choose *URL prefix*, then *HTML tag*. Put the code from the tag in `GOOGLE_SITE_VERIFICATION` in Vercel and redeploy.
4. **Redirect addresses.** [Clients](https://console.cloud.google.com/auth/clients) › your *Web application* client › Authorized redirect URIs. Add both; they have to match to the letter:

   ```
   http://localhost:3200/api/v1/health/callback
   https://YOUR-PRODUCTION-ADDRESS/api/v1/health/callback
   ```

   The exact address for a server is shown in WRKOUT under Settings › Google Health › Set-up and technical details.
5. **Keys.** Never in chat, a commit or a screenshot.

   | Name | Local: `.env.local` | Production: Vercel, only *Production*, marked *Sensitive* |
   | --- | --- | --- |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 4 | The same |
   | `HEALTH_TOKEN_KEY` | `openssl rand -base64 32` | A different one |
   | `CRON_SECRET` | `openssl rand -hex 32` | A different one |
   | `APP_URL` | `http://localhost:3200` | Only with a domain of your own |

6. **Check.** `npm run google:check` asks Google whether the keys and the local address are right, without connecting or showing them. For production: `npm run google:check -- https://YOUR-PRODUCTION-ADDRESS`.

## Personal mode: simpler, but not confirmed for Google Health

Since WRKOUT has one user, Google's [Personal mode](https://support.google.com/cloud/answer/15544987#personal-mode-onboarding) would fit. Checked in Google's documentation on 29 December 2026:

- **For it:** only the account that created the project can connect. No verification, no "not verified" warning, no 7-day limit and nothing to publish. Web applications with redirect addresses are supported.
- **Against it:** an existing External project cannot be switched, so it takes a new project. The [Google Health setup guide](https://developers.google.com/health/setup) says the client must be *External* and does not mention Personal mode.

It can be tried without risk: make a separate project in Personal mode with the Google account that your Fitbit Air uses, enable the Google Health API and create a web client with the same redirect addresses. If connecting works, WRKOUT only needs the new client ID and secret. Leave the External project as it is until then.

## Connect

1. Open WRKOUT › Settings › Google Health › **Connect Google Health** and choose the account your Fitbit Air uses. For the local server, do this on the Mac.
2. Google says it has not verified the app. That is your own app: **Advanced › Go to WRKOUT**.
3. Leave every permission ticked. The first import, 42 days, starts by itself.
4. Older data: same screen, **Import older data**, up to 3 years. It works in pieces, so you can leave the screen; the daily sync finishes the rest.

## When it updates

- When you open WRKOUT or a widget refreshes, if the last import is over 15 minutes old. The refresh button on the Steps and Condition widgets asks for anything over a minute old.
- Every morning by itself, through `/api/cron/sync`.
- Each import goes back 3 extra days, because trackers upload late and Google revises recent nights.

The tracker first has to sync with its own app on your phone. If WRKOUT is behind, compare *Read by your phone* on the Google Health screen.

**Signing in again is not needed.** Google's access lasts about an hour and WRKOUT renews it. If Google withdraws it, for example after a password change or when you remove WRKOUT from your account, the screen says "Connection ended" and offers Reconnect. Everything already imported stays.

## What it reads

| Google data type | Used for |
| --- | --- |
| `steps` | Daily total and hourly chart |
| `total-calories` | Energy |
| `active-zone-minutes` | Active minutes |
| `heart-rate`, averaged per minute | Strain |
| `sleep` | Sleep times, stages, sleep score |
| `daily-resting-heart-rate`, `daily-heart-rate-variability` | Recovery, unusual values |
| `daily-respiratory-rate`, `daily-oxygen-saturation`, `daily-sleep-temperature-derivations` | Recovery, unusual values |

Strain, recovery and sleep score are WRKOUT's own estimates: [SCORES.md](SCORES.md). A value Google leaves out means the tracker was not worn. It is shown as missing, never as zero.

## Safety

- Google's tokens are encrypted in the database (AES-256-GCM) and never reach the browser or the widgets.
- A server with fixture data refuses to connect, so invented and real measurements cannot mix.
- Disconnecting removes the tokens here and asks Google to withdraw access. Imported history stays.
- *Delete Google Health data*, on the same screen, also deletes every imported measurement. Workouts and water stay.

## When something is wrong

| You see | Do this |
| --- | --- |
| "Access blocked", error 403 `access_denied` | The app is in *Testing* and your account is not a test user: step 3 |
| `redirect_uri_mismatch` | Step 4. `npm run google:check` shows the address that is missing |
| "Not set up yet" | A key from step 5 is missing. In Vercel, redeploy after adding it |
| "That attempt expired" | An attempt lasts 10 minutes and works once. Tap Connect again |
| "Connection ended" every week | The app is still in *Testing*: step 3, then reconnect |
| One metric stays behind | Tap it on the Google Health screen for the reason. The others continue, and this one catches up |
