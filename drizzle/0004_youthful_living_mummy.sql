ALTER TABLE "model_pricing" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "model_pricing" ADD COLUMN "verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "model_pricing" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "model_pricing" ADD COLUMN "status" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "model_pricing" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "model_pricing" ADD COLUMN "published_by" text;--> statement-breakpoint
CREATE INDEX "model_pricing_status_idx" ON "model_pricing" USING btree ("status");
