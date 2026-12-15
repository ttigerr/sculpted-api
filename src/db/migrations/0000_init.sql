CREATE TABLE "auth_handoffs" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"code_challenge" text NOT NULL,
	"user_id" uuid NOT NULL,
	"session_token_enc" text NOT NULL,
	"is_new_user" boolean NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "compass_entries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "compass_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"virtue1" text NOT NULL,
	"virtue1_score" smallint DEFAULT 0 NOT NULL,
	"virtue1_note" text,
	"virtue2" text NOT NULL,
	"virtue2_score" smallint DEFAULT 0 NOT NULL,
	"virtue2_note" text,
	"virtue3" text NOT NULL,
	"virtue3_score" smallint DEFAULT 0 NOT NULL,
	"virtue3_note" text,
	"overall_score" smallint GENERATED ALWAYS AS (((virtue1_score + virtue2_score + virtue3_score) * 100) / 30) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compass_entries_scores_range" CHECK ("compass_entries"."virtue1_score" between 0 and 10 and "compass_entries"."virtue2_score" between 0 and 10 and "compass_entries"."virtue3_score" between 0 and 10),
	CONSTRAINT "compass_entries_notes_length" CHECK (coalesce(length("compass_entries"."virtue1_note"), 0) <= 500 and coalesce(length("compass_entries"."virtue2_note"), 0) <= 500 and coalesce(length("compass_entries"."virtue3_note"), 0) <= 500)
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text,
	"gender" text,
	"birthday" date,
	"timezone" text DEFAULT 'Asia/Vientiane' NOT NULL,
	"reminder_time" time,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_virtues" (
	"user_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"virtue" text NOT NULL,
	CONSTRAINT "user_virtues_user_id_position_pk" PRIMARY KEY("user_id","position"),
	CONSTRAINT "user_virtues_position_range" CHECK ("user_virtues"."position" between 1 and 3)
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"scheduled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_title_length" CHECK (length("tasks"."title") between 1 and 100),
	CONSTRAINT "tasks_description_length" CHECK (length("tasks"."description") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "auth_handoffs" ADD CONSTRAINT "auth_handoffs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compass_entries" ADD CONSTRAINT "compass_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_virtues" ADD CONSTRAINT "user_virtues_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_handoffs_expires_idx" ON "auth_handoffs" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "compass_entries_user_date_uq" ON "compass_entries" USING btree ("user_id","entry_date");--> statement-breakpoint
CREATE INDEX "tasks_user_day_idx" ON "tasks" USING btree ("user_id",coalesce("scheduled_at", "created_at"));--> statement-breakpoint
CREATE INDEX "tasks_user_created_idx" ON "tasks" USING btree ("user_id","created_at" DESC NULLS LAST);