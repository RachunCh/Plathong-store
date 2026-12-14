ALTER TABLE "sales" DROP CONSTRAINT "sales_delivery_fields_check";--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_delivery_fields_check" CHECK (("sales"."fulfillment" = 'pickup' and "sales"."delivery_name" is null and "sales"."delivery_phone" is null and "sales"."delivery_postal_code" is null
            and "sales"."delivery_address" is null and "sales"."carrier" is null and "sales"."tracking_number" is null and "sales"."delivery_status" is null
            and "sales"."shipped_at" is null and "sales"."delivered_at" is null)
        or ("sales"."fulfillment" = 'delivery' and length(trim(coalesce("sales"."delivery_name", ''))) > 0
            -- the phone is optional (null), but never an empty string
            and ("sales"."delivery_phone" is null or length(trim("sales"."delivery_phone")) > 0)
            and "sales"."delivery_postal_code" ~ '^[0-9]{3}-[0-9]{4}$' and length(trim(coalesce("sales"."delivery_address", ''))) > 0
            and "sales"."carrier" is not null and "sales"."delivery_status" is not null));