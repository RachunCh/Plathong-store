-- The owner decided Admins must not see the audit log (it shows the Owner's name next to what
-- the Owner did). New databases already start that way (see ROLES in src/db/seed/access-data.ts);
-- this takes the permission from the Admin role on databases made before. The Owner can give it
-- back on the Roles screen, and this runs only once, so that choice is never undone.
DELETE FROM "role_permissions"
WHERE "role_id" = (SELECT "id" FROM "roles" WHERE "code" = 'admin')
  AND "permission_id" = (SELECT "id" FROM "permissions" WHERE "code" = 'audit.view');
