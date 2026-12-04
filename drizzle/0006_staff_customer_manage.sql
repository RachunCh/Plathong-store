-- Staff can add and edit customers. Re-seeding only grants permissions that are
-- new to a database, so databases that already have `customer.manage` get this
-- grant here. A no-op when the role or permission doesn't exist yet (the seed
-- then applies the default).
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."code" = 'customer.manage'
WHERE r."code" = 'staff'
ON CONFLICT DO NOTHING;
