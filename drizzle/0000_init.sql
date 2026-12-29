CREATE SCHEMA "wrkout";
--> statement-breakpoint
CREATE TABLE "wrkout"."categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"mode" text DEFAULT 'session' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "wrkout"."exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."health_connection" (
	"provider" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"provider_user_id" text,
	"access_token_enc" text,
	"refresh_token_enc" text,
	"access_expires_at" timestamp with time zone,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"connected_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"sync_started_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "wrkout"."health_daily" (
	"local_date" date NOT NULL,
	"metric" text NOT NULL,
	"value" double precision NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "health_daily_metric_local_date_pk" PRIMARY KEY("metric","local_date")
);
--> statement-breakpoint
CREATE TABLE "wrkout"."health_heart_day" (
	"local_date" date PRIMARY KEY NOT NULL,
	"day_start" timestamp with time zone NOT NULL,
	"bpm" smallint[] NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."health_hourly" (
	"bucket_start" timestamp with time zone NOT NULL,
	"metric" text NOT NULL,
	"local_date" date NOT NULL,
	"hour" smallint NOT NULL,
	"value" double precision NOT NULL,
	CONSTRAINT "health_hourly_metric_bucket_start_pk" PRIMARY KEY("metric","bucket_start")
);
--> statement-breakpoint
CREATE TABLE "wrkout"."health_sync_state" (
	"data_type" text PRIMARY KEY NOT NULL,
	"synced_from" date,
	"synced_through" date,
	"last_success_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "wrkout"."login_attempts" (
	"key" text PRIMARY KEY NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"window_start" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."oauth_states" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"verifier_enc" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."owner" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_singleton" CHECK ("wrkout"."owner"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "wrkout"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "wrkout"."settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"timezone" text DEFAULT 'Europe/Amsterdam' NOT NULL,
	"water_quick_add" integer[] DEFAULT '{250,500}' NOT NULL,
	"sleep_goal_min" integer DEFAULT 480 NOT NULL,
	"birth_year" integer,
	"sex" text,
	"max_heart_rate" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_singleton" CHECK ("wrkout"."settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "wrkout"."sleep_sessions" (
	"external_id" text PRIMARY KEY NOT NULL,
	"local_date" date NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"is_main" boolean NOT NULL,
	"minutes_in_period" integer NOT NULL,
	"minutes_asleep" integer NOT NULL,
	"minutes_awake" integer NOT NULL,
	"minutes_deep" integer,
	"minutes_rem" integer,
	"minutes_light" integer,
	"long_awakenings" integer,
	"raw" jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."template_exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"sets" integer DEFAULT 3 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "wrkout"."water_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"amount_ml" integer NOT NULL,
	"local_date" date NOT NULL,
	"logged_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" text DEFAULT 'web' NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "wrkout"."workout_exercises" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."workout_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_exercise_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"reps" integer NOT NULL,
	"weight_kg" double precision,
	"warmup" boolean DEFAULT false NOT NULL,
	CONSTRAINT "reps_positive" CHECK ("wrkout"."workout_sets"."reps" > 0)
);
--> statement-breakpoint
CREATE TABLE "wrkout"."workouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"category_id" uuid NOT NULL,
	"template_id" uuid,
	"title" text NOT NULL,
	"local_date" date NOT NULL,
	"started_at" timestamp with time zone,
	"duration_min" integer,
	"distance_m" integer,
	"notes" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"external_id" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "wrkout"."template_exercises" ADD CONSTRAINT "template_exercises_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "wrkout"."templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."template_exercises" ADD CONSTRAINT "template_exercises_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "wrkout"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."templates" ADD CONSTRAINT "templates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "wrkout"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."workout_exercises" ADD CONSTRAINT "workout_exercises_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "wrkout"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."workout_exercises" ADD CONSTRAINT "workout_exercises_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "wrkout"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."workout_sets" ADD CONSTRAINT "workout_sets_workout_exercise_id_workout_exercises_id_fk" FOREIGN KEY ("workout_exercise_id") REFERENCES "wrkout"."workout_exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."workouts" ADD CONSTRAINT "workouts_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "wrkout"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."workouts" ADD CONSTRAINT "workouts_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "wrkout"."templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_live" ON "wrkout"."categories" USING btree (lower("name")) WHERE "wrkout"."categories"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "exercises_name" ON "wrkout"."exercises" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "health_hourly_date" ON "wrkout"."health_hourly" USING btree ("local_date");--> statement-breakpoint
CREATE INDEX "sleep_date" ON "wrkout"."sleep_sessions" USING btree ("local_date");--> statement-breakpoint
CREATE INDEX "water_date" ON "wrkout"."water_entries" USING btree ("local_date");--> statement-breakpoint
CREATE INDEX "workout_exercises_workout" ON "wrkout"."workout_exercises" USING btree ("workout_id");--> statement-breakpoint
CREATE INDEX "workout_exercises_exercise" ON "wrkout"."workout_exercises" USING btree ("exercise_id");--> statement-breakpoint
CREATE INDEX "workout_sets_exercise" ON "wrkout"."workout_sets" USING btree ("workout_exercise_id");--> statement-breakpoint
CREATE INDEX "workouts_date" ON "wrkout"."workouts" USING btree ("local_date");--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_external" ON "wrkout"."workouts" USING btree ("source","external_id") WHERE "wrkout"."workouts"."external_id" is not null;