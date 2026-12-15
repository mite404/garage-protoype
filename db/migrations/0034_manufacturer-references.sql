CREATE TABLE "signal_desk"."manufacturer_references" (
	"id" text PRIMARY KEY NOT NULL,
	"opportunity_id" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"pages" jsonb NOT NULL,
	"permission" text NOT NULL,
	"provenance" text NOT NULL,
	"specs" jsonb NOT NULL,
	"make" text,
	"model" text,
	"year" integer,
	"build" text,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
