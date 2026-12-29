CREATE TABLE "wrkout"."schedule_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"series_id" uuid NOT NULL,
	"kind" text DEFAULT 'training' NOT NULL,
	"weekday" smallint NOT NULL,
	"part" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"category_id" uuid,
	"template_id" uuid,
	"title" text NOT NULL,
	"duration_min" integer,
	"distance_m" integer,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"paused" boolean DEFAULT false NOT NULL,
	"resume_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_weekday" CHECK ("wrkout"."schedule_items"."weekday" between 0 and 6),
	CONSTRAINT "schedule_category" CHECK ("wrkout"."schedule_items"."kind" = 'note' or "wrkout"."schedule_items"."category_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "part" text;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "duration_min" integer;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "distance_m" integer;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "week" date;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD COLUMN "suspended" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."settings" ADD COLUMN "schedule_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."settings" ADD COLUMN "schedule_resume_on" date;--> statement-breakpoint
ALTER TABLE "wrkout"."settings" ADD COLUMN "scheduled_through" date;--> statement-breakpoint
ALTER TABLE "wrkout"."template_exercises" ADD COLUMN "reps_min" integer;--> statement-breakpoint
ALTER TABLE "wrkout"."template_exercises" ADD COLUMN "reps_max" integer;--> statement-breakpoint
ALTER TABLE "wrkout"."template_exercises" ADD COLUMN "per_side" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."schedule_items" ADD CONSTRAINT "schedule_items_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "wrkout"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."schedule_items" ADD CONSTRAINT "schedule_items_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "wrkout"."templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_series" ON "wrkout"."schedule_items" USING btree ("series_id");--> statement-breakpoint
CREATE UNIQUE INDEX "planned_workouts_week" ON "wrkout"."planned_workouts" USING btree ("series_id","week");