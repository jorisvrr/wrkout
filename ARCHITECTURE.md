# Architecture

One Next.js app serves the interface and the API. A small native iPhone app uses the same API for widgets.

```
iPhone web app (React) ──cookie──┐
                                 ├─ /api/v1 ─ src/server ─ Postgres (schema "wrkout")
iPhone companion + widget ─token─┘               │
Scheduler ─secret─ /api/cron/sync ───────────────┴─ Google Health API
```

## Decisions

| Decision | Why |
| --- | --- |
| **Postgres everywhere**: embedded PGlite locally, `postgres.js` once `DATABASE_URL` is set | The same SQL and migrations run in both, and local use needs no installation |
| **Own schema `wrkout`** | Can share a hosted database without touching other tables |
| **One owner, one password** (scrypt), and Face ID through passkeys. Browsers get an httpOnly cookie, each iPhone its own token | A device you use at least once a year stays signed in. Sessions are stored hashed and can be revoked one by one |
| **The lock is on the server**, per browser | A locked browser gets no data at all, not just a screen in front of it. Widgets have their own token and keep working |
| **Real or invented is a property of the database**, checked when it opens | No setting can show fixtures in production, or personal data in a preview. A fixture server refuses Google |
| **IDs are made on the device** | Sending something twice after a lost connection counts once |
| **Days are stored as dates in the time zone from Settings**, next to the exact time | Travelling does not move an old workout to another day |
| **Missing is `null`, never zero** | A day without the tracker is not a day without steps |
| **Scores are calculated when read**, not stored | A better formula applies to the past as well, and raw measurements stay untouched |
| **Removing marks a row** (`deletedAt`) | Undo works and history survives |
| **Google tokens are encrypted** (AES-GCM, `HEALTH_TOKEN_KEY`) and never sent to the browser | A database leak alone does not open the health account |

## Interface

- `src/components/nav.tsx`: every tab keeps its own stack and stays mounted, so scroll positions and open screens survive a switch. The address follows through the History API.
- `src/lib/motion.ts`: one gesture and spring layer for sheets, swipe-back, calendar, segmented controls and set rows. Everything can be caught and reversed mid-movement.
- `src/components/ui.tsx`: screens, sheets, confirmations, menus, rows. Layers are ordered by when they first rendered; only the top one can be reached.
- `src/styles/tokens.css`: colours, type and glass. Glass is for controls that float above content. Charts, records and lists are always on solid surfaces. It becomes solid with Reduce Transparency, Increase Contrast or without blur support.
- Text follows the iPhone's text size; Reduce Motion replaces movement with a cross-fade.

## Widget data: how a glass of water stays right

1. A tap writes the glass to a file of its own in the shared app group: ID, amount, day and time. From here on it counts.
2. The action returns at once, and iOS redraws the widget from what is on the phone.
3. Delivery follows in the same process. Failed or cut short, it goes along with the next refresh (5 minutes while something waits).
4. The server ignores an ID it already has and answers with all glasses of that day.
5. The total combines both lists **by ID**, so a glass that is on both sides counts once.
6. Every answer carries the database's clock. An older answer that arrives late is dropped.
7. At midnight in your own time zone a prepared entry starts the new day at zero, also offline.

Completing a planned workout from a widget works the same way. The widget chooses the workout's ID, and the server answers a repeated request with the workout that already exists.

### One source for every widget

- All widgets read the same stored answer through `ios/Shared/Board.swift`, so two widgets never show different numbers for the same thing.
- `ios/Shared/Sync.swift` is the only place that fetches and delivers. A tap redraws the widgets it affects at once.
- After 3 hours without new data, steps and scores say how old they are. Without data they say why, and show no number.
- Taps made on the fixture server are never sent to your own server, nor the other way round.

New widgets follow the same rules: store first, redraw from the phone, combine by ID, never invent a number, show fixture data as such, and do every action without opening the app.

`GET /api/v1/widgets/snapshot` is the contract. Fields are only ever added.

## Planned workouts

| Decision | Why |
| --- | --- |
| **A plan is a row in its own table** (`planned_workouts`), not a workout with a flag | Totals, records and streaks read only `workouts`, so a plan cannot count by accident |
| **Completing makes a workout that points to the plan** (`plan_id`) | Removing that workout brings the plan back |
| **One live workout per plan**, enforced by the database | Two devices completing the same plan give one workout |
| **Completing early counts for today**, a late one for the planned day | A workout never lies in the future |
| **Completing adds no sets** | You can add them afterwards; WRKOUT does not guess weights |

### Training schedule

What repeats every week is set in Settings › Training schedule (`schedule_items`), and written out as ordinary planned workouts up to the end of next year. The calendar, the widgets and completing a workout therefore know nothing about schedules. The logic is in `src/server/schedule.ts`.

| Choice | Why |
|---|---|
| **One plan per activity and week**, enforced by the database (`series_id`, `week`) | Nothing can be planned twice, whatever is tapped or retried |
| **A later change adds a version** of the activity; the last version that starts in or before a week holds for that week | The weeks before the change keep their plan |
| **Only open plans from today on are touched** | Completed and missed sessions are history |
| **A session changed by itself is marked `edited`** | "This session only" survives later changes to the schedule |
| **Pausing hides plans**, it does not delete them | They come back with the same identity, and days on pause are not missed |
| **Notes such as work** are never written out as plans | They cannot be completed or counted |

Marking a run as completed takes over its planned distance. The duration stays empty, because it was not measured.

A weight of 0 kg stands for "not filled in yet" and never counts as a record. Bodyweight is an empty weight.

A schedule can also come from a file (`{"app":"wrkout","kind":"schedule",…}`, checked by `zScheduleFile`). Adding the same file again only adds what is missing.

A calendar day is drawn the same way in the app and the widgets: completed in full category colour, planned at 25%, with the date first: a soft tint of the activity behind it and a short coloured mark below. Several activities each get a mark. Days without a workout are only a date.

## Estimates and measurements

Strain, recovery and sleep score are calculated by WRKOUT and labelled as estimates wherever they appear. Fitbit's own measurements (time asleep, resting heart rate, heart rate variability) stand apart under "Measured by Fitbit". Each score needs enough history; until then it shows what is missing.
