ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_price_check";--> statement-breakpoint
ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_source_check";--> statement-breakpoint
ALTER TABLE "sales" DROP CONSTRAINT "sales_amounts_check";--> statement-breakpoint
DROP INDEX "sale_items_sale_product_idx";--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "free_reason" text;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "free_note" text;--> statement-breakpoint
CREATE UNIQUE INDEX "sale_items_sale_product_idx" ON "sale_items" USING btree ("sale_id","product_id",coalesce("pack_id", '00000000-0000-0000-0000-000000000000'::uuid),("price_source" = 'free'));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_price_check" CHECK (("sale_items"."price_source" = 'free' and "sale_items"."unit_price" = 0) or ("sale_items"."price_source" <> 'free' and "sale_items"."unit_price" > 0));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_source_check" CHECK ("sale_items"."price_source" in ('standard', 'group', 'free'));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_free_check" CHECK (("sales"."free_reason" is null and "sales"."free_note" is null)
        or ("sales"."free_reason" in ('gift', 'manufacturer') and "sales"."free_note" is null)
        or ("sales"."free_reason" = 'other' and length(trim(coalesce("sales"."free_note", ''))) > 0));--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_amounts_check" CHECK ("sales"."subtotal" >= 0 and "sales"."discount_amount" <= "sales"."subtotal" and "sales"."total" = "sales"."subtotal" - "sales"."discount_amount");
--> statement-breakpoint
-- Free (¥0) items are now built: Admin and Staff may give items away by default (the Owner always
-- can). The permission already exists on databases made before (as "not used yet"), so it is
-- granted here once; the Owner can take it away on the Roles screen and this never runs again.
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."code" IN ('admin', 'staff') AND p."code" = 'sale.free'
ON CONFLICT DO NOTHING;
