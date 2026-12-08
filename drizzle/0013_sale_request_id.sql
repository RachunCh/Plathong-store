ALTER TABLE "sales" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_request_id_unique" UNIQUE("request_id");