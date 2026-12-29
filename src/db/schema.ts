import { sql } from 'drizzle-orm'
import {
  boolean, check, date, doublePrecision, index, integer, jsonb, pgSchema, primaryKey, smallint, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core'

// Everything lives in its own schema: Supabase only exposes `public` through its Data API, so health data is never reachable from a browser key.
export const wrkout = pgSchema('wrkout')

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })
const createdAt = () => at('created_at').notNull().defaultNow()
const updatedAt = () => at('updated_at').notNull().defaultNow()

/* ── Owner & access ─────────────────────────────────────────────── */

export const owner = wrkout.table('owner', {
  id: smallint('id').primaryKey().default(1),
  passwordHash: text('password_hash').notNull(),
  createdAt: createdAt(),
}, (t) => [check('owner_singleton', sql`${t.id} = 1`)])

export const sessions = wrkout.table('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique(),
  kind: text('kind', { enum: ['web', 'device'] }).notNull(),
  name: text('name').notNull(),
  createdAt: createdAt(),
  lastUsedAt: at('last_used_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  revokedAt: at('revoked_at'),
  /** Only kept while the owner has a lock switched on: when this browser was last in use, and when it was locked on purpose. */
  activeAt: at('active_at').notNull().defaultNow(),
  lockedAt: at('locked_at'),
})

/** Face ID or Touch ID on a device of the owner. Only the public key is stored; the private one never leaves the device. */
export const passkeys = wrkout.table('passkeys', {
  id: uuid('id').primaryKey().defaultRandom(),
  credentialId: text('credential_id').notNull().unique(),
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  transports: text('transports').array().notNull().default([]),
  name: text('name').notNull(),
  createdAt: createdAt(),
  lastUsedAt: at('last_used_at'),
})

/** One-time questions a passkey has to sign. Deleted when answered, worthless after a few minutes. */
export const authChallenges = wrkout.table('auth_challenges', {
  challenge: text('challenge').primaryKey(),
  purpose: text('purpose', { enum: ['register', 'sign_in'] }).notNull(),
  expiresAt: at('expires_at').notNull(),
})

export const loginAttempts = wrkout.table('login_attempts', {
  key: text('key').primaryKey(),
  failures: integer('failures').notNull().default(0),
  windowStart: at('window_start').notNull().defaultNow(),
})

export const settings = wrkout.table('settings', {
  id: smallint('id').primaryKey().default(1),
  timezone: text('timezone').notNull().default('Europe/Amsterdam'),
  waterQuickAdd: integer('water_quick_add').array().notNull().default([250, 500]),
  sleepGoalMin: integer('sleep_goal_min').notNull().default(480),
  birthYear: integer('birth_year'),
  sex: text('sex', { enum: ['male', 'female'] }),
  maxHeartRate: integer('max_heart_rate'),
  /** When a browser asks for Face ID again: null never, 0 every time it opens, otherwise after so many minutes away. */
  lockAfterMin: integer('lock_after_min'),
  /** Set once by the fixture seed. A database is either invented or real, and the app refuses to open the wrong kind. */
  fixtures: boolean('fixtures').notNull().default(false),
  /** Pauses the whole training schedule, for good or until a day. */
  schedulePaused: boolean('schedule_paused').notNull().default(false),
  scheduleResumeOn: date('schedule_resume_on', { mode: 'string' }),
  /** How far the training schedule has been written out as planned workouts. */
  scheduledThrough: date('scheduled_through', { mode: 'string' }),
  updatedAt: updatedAt(),
}, (t) => [check('settings_singleton', sql`${t.id} = 1`)])

/* ── Training (entered by hand) ─────────────────────────────────── */

export const categories = wrkout.table('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  // 'sets' logs exercises, sets and weights; 'session' logs duration and distance.
  mode: text('mode', { enum: ['sets', 'session'] }).notNull().default('session'),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at('deleted_at'),
}, (t) => [uniqueIndex('categories_name_live').on(sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`)])

export const exercises = wrkout.table('exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('exercises_name').on(sql`lower(${t.name})`)])

export const templates = wrkout.table('templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  position: integer('position').notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at('deleted_at'),
})

export const templateExercises = wrkout.table('template_exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').notNull().references(() => templates.id, { onDelete: 'cascade' }),
  exerciseId: uuid('exercise_id').notNull().references(() => exercises.id),
  position: integer('position').notNull(),
  sets: integer('sets').notNull().default(3),
  /** What to aim for. The same number twice is an exact target, null is no target. */
  repsMin: integer('reps_min'),
  repsMax: integer('reps_max'),
  perSide: boolean('per_side').notNull().default(false),
})

/**
 * What comes back every week. `training` is written out as planned workouts; `note` (work) is only shown and never
 * becomes a workout. A change from a later day on adds a version: the last one that starts in or before a week governs it.
 */
export const scheduleItems = wrkout.table('schedule_items', {
  id: uuid('id').primaryKey(),
  seriesId: uuid('series_id').notNull(),
  kind: text('kind', { enum: ['training', 'note'] }).notNull().default('training'),
  /** 0 is Monday. */
  weekday: smallint('weekday').notNull(),
  part: text('part', { enum: ['morning', 'afternoon', 'evening'] }).notNull(),
  position: integer('position').notNull().default(0),
  categoryId: uuid('category_id').references(() => categories.id),
  templateId: uuid('template_id').references(() => templates.id),
  title: text('title').notNull(),
  durationMin: integer('duration_min'),
  distanceM: integer('distance_m'),
  startsOn: date('starts_on', { mode: 'string' }).notNull(),
  endsOn: date('ends_on', { mode: 'string' }),
  paused: boolean('paused').notNull().default(false),
  resumeOn: date('resume_on', { mode: 'string' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('schedule_series').on(t.seriesId), check('schedule_weekday', sql`${t.weekday} between 0 and 6`), check('schedule_category', sql`${t.kind} = 'note' or ${t.categoryId} is not null`)])

/** What the owner intends to do. Kept apart from `workouts`, so no total, record or streak can ever count a plan by accident. */
export const plannedWorkouts = wrkout.table('planned_workouts', {
  id: uuid('id').primaryKey(),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  templateId: uuid('template_id').references(() => templates.id),
  title: text('title').notNull(),
  localDate: date('local_date', { mode: 'string' }).notNull(),
  part: text('part', { enum: ['morning', 'afternoon', 'evening'] }),
  position: integer('position').notNull().default(0),
  durationMin: integer('duration_min'),
  distanceM: integer('distance_m'),
  /** Written by the training schedule, for the week that starts on this Monday. There is one per week, wherever it is moved to. */
  seriesId: uuid('series_id'),
  week: date('week', { mode: 'string' }),
  /** Changed for this session only, so changes to the schedule leave it alone. */
  edited: boolean('edited').notNull().default(false),
  /** Hidden while the schedule is paused. */
  suspended: boolean('suspended').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at('deleted_at'),
}, (t) => [index('planned_workouts_date').on(t.localDate), uniqueIndex('planned_workouts_week').on(t.seriesId, t.week)])

export const workouts = wrkout.table('workouts', {
  id: uuid('id').primaryKey(),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  templateId: uuid('template_id').references(() => templates.id),
  title: text('title').notNull(),
  // The calendar day the owner trained on. Stored as a date so travel or a timezone change never moves a workout.
  localDate: date('local_date', { mode: 'string' }).notNull(),
  startedAt: at('started_at'),
  durationMin: integer('duration_min'),
  distanceM: integer('distance_m'),
  notes: text('notes'),
  source: text('source', { enum: ['manual', 'hevy'] }).notNull().default('manual'),
  externalId: text('external_id'),
  // The plan this workout completed. A plan is open as long as no workout points to it, so deleting the workout brings the plan back.
  planId: uuid('plan_id').references(() => plannedWorkouts.id),
  version: integer('version').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: at('deleted_at'),
}, (t) => [
  index('workouts_date').on(t.localDate),
  uniqueIndex('workouts_external').on(t.source, t.externalId).where(sql`${t.externalId} is not null`),
  uniqueIndex('workouts_plan').on(t.planId).where(sql`${t.planId} is not null and ${t.deletedAt} is null`),
])

export const workoutExercises = wrkout.table('workout_exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  workoutId: uuid('workout_id').notNull().references(() => workouts.id, { onDelete: 'cascade' }),
  exerciseId: uuid('exercise_id').notNull().references(() => exercises.id),
  position: integer('position').notNull(),
}, (t) => [index('workout_exercises_workout').on(t.workoutId), index('workout_exercises_exercise').on(t.exerciseId)])

export const workoutSets = wrkout.table('workout_sets', {
  id: uuid('id').primaryKey().defaultRandom(),
  workoutExerciseId: uuid('workout_exercise_id').notNull().references(() => workoutExercises.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  reps: integer('reps').notNull(),
  // Null means bodyweight; 0 is a placeholder for a weight that was not entered, and never a record. Grams would be exact too, but doubles represent every plate combination (0.25 kg steps) exactly.
  weightKg: doublePrecision('weight_kg'),
  warmup: boolean('warmup').notNull().default(false),
}, (t) => [index('workout_sets_exercise').on(t.workoutExerciseId), check('reps_positive', sql`${t.reps} > 0`)])

export const waterEntries = wrkout.table('water_entries', {
  id: uuid('id').primaryKey(),
  amountMl: integer('amount_ml').notNull(),
  localDate: date('local_date', { mode: 'string' }).notNull(),
  loggedAt: at('logged_at').notNull().defaultNow(),
  source: text('source', { enum: ['web', 'widget', 'ios'] }).notNull().default('web'),
  deletedAt: at('deleted_at'),
}, (t) => [index('water_date').on(t.localDate)])

/* ── Health (imported; never written by hand) ───────────────────── */

export const healthConnection = wrkout.table('health_connection', {
  provider: text('provider').primaryKey(),
  status: text('status', { enum: ['connected', 'needs_reconnect', 'disconnected'] }).notNull(),
  providerUserId: text('provider_user_id'),
  accessTokenEnc: text('access_token_enc'),
  refreshTokenEnc: text('refresh_token_enc'),
  accessExpiresAt: at('access_expires_at'),
  scopes: text('scopes').array().notNull().default([]),
  connectedAt: at('connected_at'),
  lastSyncAt: at('last_sync_at'),
  syncStartedAt: at('sync_started_at'),
  lastError: text('last_error'),
  /** The tracker as Google reports it, when the owner allowed that. Explains old data: the phone has to fetch it first. */
  device: jsonb('device').$type<{ name: string; batteryLevel: number | null; lastSyncTime: string | null }>(),
  /** How far back the owner asked to import. Worked through in pieces, also by the daily sync. */
  historyFrom: date('history_from', { mode: 'string' }),
})

export const oauthStates = wrkout.table('oauth_states', {
  stateHash: text('state_hash').primaryKey(),
  verifierEnc: text('verifier_enc').notNull(),
  expiresAt: at('expires_at').notNull(),
})

export const healthSyncState = wrkout.table('health_sync_state', {
  dataType: text('data_type').primaryKey(),
  syncedFrom: date('synced_from', { mode: 'string' }),
  syncedThrough: date('synced_through', { mode: 'string' }),
  lastSuccessAt: at('last_success_at'),
  lastError: text('last_error'),
  /** What recorded it, in Google's words, for example "Fitbit Air". */
  source: text('source'),
  sourceCheckedAt: at('source_checked_at'),
})

// One value per metric per day. The primary key is what makes a repeated import harmless.
export const healthDaily = wrkout.table('health_daily', {
  localDate: date('local_date', { mode: 'string' }).notNull(),
  metric: text('metric').notNull(),
  value: doublePrecision('value').notNull(),
  syncedAt: at('synced_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.metric, t.localDate] })])

export const healthHourly = wrkout.table('health_hourly', {
  bucketStart: at('bucket_start').notNull(),
  metric: text('metric').notNull(),
  localDate: date('local_date', { mode: 'string' }).notNull(),
  hour: smallint('hour').notNull(),
  value: doublePrecision('value').notNull(),
}, (t) => [primaryKey({ columns: [t.metric, t.bucketStart] }), index('health_hourly_date').on(t.localDate)])

// Average heart rate per minute, indexed by minutes since local midnight. 0 = no reading. One row per day keeps years of data small.
export const healthHeartDay = wrkout.table('health_heart_day', {
  localDate: date('local_date', { mode: 'string' }).primaryKey(),
  dayStart: at('day_start').notNull(),
  bpm: smallint('bpm').array().notNull(),
  syncedAt: at('synced_at').notNull().defaultNow(),
})

export const sleepSessions = wrkout.table('sleep_sessions', {
  externalId: text('external_id').primaryKey(),
  // The day the owner woke up.
  localDate: date('local_date', { mode: 'string' }).notNull(),
  startAt: at('start_at').notNull(),
  endAt: at('end_at').notNull(),
  isMain: boolean('is_main').notNull(),
  minutesInPeriod: integer('minutes_in_period').notNull(),
  minutesAsleep: integer('minutes_asleep').notNull(),
  minutesAwake: integer('minutes_awake').notNull(),
  // Null when the device recorded no stages for this sleep.
  minutesDeep: integer('minutes_deep'),
  minutesRem: integer('minutes_rem'),
  minutesLight: integer('minutes_light'),
  // Awakenings of five minutes or longer.
  longAwakenings: integer('long_awakenings'),
  raw: jsonb('raw').notNull(),
  syncedAt: at('synced_at').notNull().defaultNow(),
}, (t) => [index('sleep_date').on(t.localDate)])

