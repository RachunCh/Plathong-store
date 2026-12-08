ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_quantity_check";--> statement-breakpoint
ALTER TABLE "sale_items" DROP CONSTRAINT "sale_items_total_check";--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "stock_quantity" SET DATA TYPE numeric(12, 3);--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "quantity_change" SET DATA TYPE numeric(12, 3);--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "quantity_after" SET DATA TYPE numeric(12, 3);--> statement-breakpoint
ALTER TABLE "sale_items" ALTER COLUMN "quantity" SET DATA TYPE numeric(9, 3);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sold_by_weight" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_stock_whole_check" CHECK ("products"."sold_by_weight" or "products"."stock_quantity" = trunc("products"."stock_quantity"));--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_quantity_check" CHECK ("sale_items"."quantity" > 0 and "sale_items"."quantity" <= 9999);--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_total_check" CHECK ("sale_items"."line_total" = round("sale_items"."unit_price" * "sale_items"."quantity"));