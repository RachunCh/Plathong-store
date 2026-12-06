ALTER TABLE "tax_rates" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tax_rates_one_default_idx" ON "tax_rates" USING btree ("is_default") WHERE "tax_rates"."is_default";--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_default_active_check" CHECK (not "tax_rates"."is_default" or "tax_rates"."is_active");--> statement-breakpoint
-- The store mainly sells food and drink, so the reduced 8% rate (when it exists and
-- is active) becomes the starting default for existing databases. New databases get
-- it from the seed.
UPDATE "tax_rates" SET "is_default" = true WHERE "rate_percentage" = 8 AND "is_active";
