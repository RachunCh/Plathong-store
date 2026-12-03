ALTER TABLE "products" ADD COLUMN "image_path" text;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_th_lower_idx" ON "categories" USING btree (lower("name_th"));--> statement-breakpoint
CREATE UNIQUE INDEX "categories_name_ja_lower_idx" ON "categories" USING btree (lower("name_ja"));--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_names_check" CHECK (length(trim("categories"."name_th")) > 0 and length(trim("categories"."name_ja")) > 0);