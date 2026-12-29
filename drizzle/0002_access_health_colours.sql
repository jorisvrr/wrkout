CREATE TABLE "wrkout"."auth_challenges" (
	"challenge" text PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wrkout"."passkeys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" integer DEFAULT 0 NOT NULL,
	"transports" text[] DEFAULT '{}' NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "passkeys_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
ALTER TABLE "wrkout"."health_connection" ADD COLUMN "device" jsonb;--> statement-breakpoint
ALTER TABLE "wrkout"."health_connection" ADD COLUMN "history_from" date;--> statement-breakpoint
ALTER TABLE "wrkout"."health_sync_state" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "wrkout"."health_sync_state" ADD COLUMN "source_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wrkout"."sessions" ADD COLUMN "active_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "wrkout"."sessions" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wrkout"."settings" ADD COLUMN "lock_after_min" integer;--> statement-breakpoint
ALTER TABLE "wrkout"."settings" ADD COLUMN "fixtures" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The calmer palette. Only the exact colours WRKOUT used to offer are replaced; a colour the owner mixed is left alone.
UPDATE "wrkout"."categories" SET "color" = CASE upper("color")
	WHEN '#4C8DFF' THEN '#708ED4'
	WHEN '#12805C' THEN '#2B8560'
	WHEN '#EB7A35' THEN '#D18C55'
	WHEN '#D65BA0' THEN '#C0668A'
	WHEN '#8A6FF0' THEN '#8C74C4'
	WHEN '#2FB5C4' THEN '#3E9AA6'
	WHEN '#D9A520' THEN '#B79A4E'
	WHEN '#D9534A' THEN '#B95B54'
	WHEN '#7D9A3C' THEN '#85935A'
	WHEN '#A57C5B' THEN '#A1836B'
	WHEN '#8892A0' THEN '#8A93A0'
	ELSE "color" END;
