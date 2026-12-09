ALTER TABLE "sale_items" ADD COLUMN "sold_by_weight" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Sales made before this change keep what the product was then: mark the lines of products
-- that are sold by weight. The lines are append-only, so the protection is lifted for this
-- one correction only.
ALTER TABLE "sale_items" DISABLE TRIGGER "sale_items_append_only";
--> statement-breakpoint
UPDATE "sale_items" SET "sold_by_weight" = true WHERE "product_id" IN (SELECT "id" FROM "products" WHERE "sold_by_weight");
--> statement-breakpoint
ALTER TABLE "sale_items" ENABLE TRIGGER "sale_items_append_only";
