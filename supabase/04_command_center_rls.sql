begin;

drop policy if exists "Clinicians can trigger code blue alerts"
  on public.code_blue_alerts;
create policy "Clinicians can trigger code blue alerts"
  on public.code_blue_alerts for insert to authenticated
  with check (
    ((select public.is_clinician()) or (select public.is_admin()))
    and triggered_by = (select auth.uid())
    and status = 'ACTIVE'
  );

drop policy if exists "Admins can update code blue alerts"
  on public.code_blue_alerts;
create policy "Admins can update code blue alerts"
  on public.code_blue_alerts for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Clinicians can select audit logs"
  on public.audit_logs;
create policy "Clinicians can select audit logs"
  on public.audit_logs for select to authenticated
  using ((select public.is_clinician()));

commit;
