-- Audit logs are append-only: reject UPDATE, DELETE and TRUNCATE for every role.
CREATE FUNCTION "public"."prevent_audit_logs_modification"() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
	RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_update_delete"
BEFORE UPDATE OR DELETE ON "public"."audit_logs"
FOR EACH ROW EXECUTE FUNCTION "public"."prevent_audit_logs_modification"();
--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_truncate"
BEFORE TRUNCATE ON "public"."audit_logs"
FOR EACH STATEMENT EXECUTE FUNCTION "public"."prevent_audit_logs_modification"();
