CREATE TABLE "wrkout"."planned_workouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"category_id" uuid NOT NULL,
	"template_id" uuid,
	"title" text NOT NULL,
	"local_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "wrkout"."workouts" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD CONSTRAINT "planned_workouts_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "wrkout"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wrkout"."planned_workouts" ADD CONSTRAINT "planned_workouts_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "wrkout"."templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_workouts_date" ON "wrkout"."planned_workouts" USING btree ("local_date");--> statement-breakpoint
ALTER TABLE "wrkout"."workouts" ADD CONSTRAINT "workouts_plan_id_planned_workouts_id_fk" FOREIGN KEY ("plan_id") REFERENCES "wrkout"."planned_workouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_plan" ON "wrkout"."workouts" USING btree ("plan_id") WHERE "wrkout"."workouts"."plan_id" is not null and "wrkout"."workouts"."deleted_at" is null;