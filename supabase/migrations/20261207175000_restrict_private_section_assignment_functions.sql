-- Keep internal assignment routines inaccessible to client roles.
-- Authenticated users must call the permission-checked public RPC wrappers only.

revoke all on function private.assign_instructor_to_batch(uuid,uuid,text,date,date) from public, anon, authenticated;
revoke all on function private.manage_batch_instructor_assignment(text,uuid,uuid,uuid,text,date,date,text) from public, anon, authenticated;
grant execute on function private.assign_instructor_to_batch(uuid,uuid,text,date,date) to service_role;
grant execute on function private.manage_batch_instructor_assignment(text,uuid,uuid,uuid,text,date,date,text) to service_role;
