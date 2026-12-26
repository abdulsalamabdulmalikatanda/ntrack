grant update on public.certificates to authenticated;
create policy certificates_admin_revoke on public.certificates for update to authenticated
using (
  status='issued'
  and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id)
)
with check (
  status='revoked' and revoked_at is not null and revoked_by=(select auth.uid())
  and nullif(btrim(revocation_reason),'') is not null
  and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.is_active and p.role in ('admin','super_admin'))
  and private.can_manage_batch_attendance(organisation_id,batch_id)
);
create or replace function public.revoke_award_certificate(p_certificate_id uuid,p_reason text)
returns void language plpgsql security invoker set search_path=''
as $function$
declare v_actor uuid := (select auth.uid()); v_role text; v_org uuid; v_batch uuid; v_status text;
begin
  select p.role into v_role from public.profiles p where p.id=v_actor and p.is_active=true;
  if v_actor is null or v_role not in ('admin','super_admin') then raise exception 'Only active Admins and Super Admins can revoke certificates.' using errcode='42501'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'Provide a reason for revoking this certificate.' using errcode='22023'; end if;
  select organisation_id,batch_id,status into v_org,v_batch,v_status from public.certificates where id=p_certificate_id;
  if v_org is null or not private.can_manage_batch_attendance(v_org,v_batch) then raise exception 'Certificate not found or access denied.' using errcode='42501'; end if;
  if v_status<>'issued' then raise exception 'Only an issued certificate can be revoked.' using errcode='22023'; end if;
  update public.certificates set status='revoked',revoked_at=now(),revoked_by=v_actor,revocation_reason=btrim(p_reason) where id=p_certificate_id and status='issued';
  if not found then raise exception 'Certificate status changed before revocation completed.' using errcode='40001'; end if;
end;
$function$;
revoke all on function public.revoke_award_certificate(uuid,text) from public,anon;
grant execute on function public.revoke_award_certificate(uuid,text) to authenticated;