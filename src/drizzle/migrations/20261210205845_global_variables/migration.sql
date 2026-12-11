CREATE TABLE "global_variables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"funnel_id" text NOT NULL,
	"name" text NOT NULL,
	"key" text,
	"type" text NOT NULL,
	"value" text,
	"data" jsonb DEFAULT '{}' NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "global_variables_type_check" CHECK ("type" IN ('text', 'rich_text', 'number', 'date', 'color', 'image', 'link')),
	CONSTRAINT "global_variables_name_check" CHECK (char_length("name") BETWEEN 1 AND 200 AND "name" = btrim("name")),
	CONSTRAINT "global_variables_key_check" CHECK ("key" IS NULL OR char_length("key") BETWEEN 1 AND 200),
	CONSTRAINT "global_variables_value_check" CHECK ("value" IS NULL OR char_length("value") <= 2000000),
	CONSTRAINT "global_variables_data_check" CHECK (jsonb_typeof("data") = 'object'),
	CONSTRAINT "global_variables_order_check" CHECK ("order" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "global_variables_funnel_name_unique_idx" ON "global_variables" ("funnel_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "global_variables_funnel_key_unique_idx" ON "global_variables" ("funnel_id","key") WHERE "key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "global_variables_funnel_order_idx" ON "global_variables" ("funnel_id","order","created_at");--> statement-breakpoint
ALTER TABLE "global_variables" ADD CONSTRAINT "global_variables_funnel_id_funnels_id_fkey" FOREIGN KEY ("funnel_id") REFERENCES "funnels"("id") ON DELETE CASCADE;