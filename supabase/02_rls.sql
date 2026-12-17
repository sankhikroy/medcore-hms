create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles as p
    where p.id = (select auth.uid())
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() = 'ADMIN', false)
$$;

create or replace function public.is_clinician()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() in ('DOCTOR', 'NURSE'), false)
$$;

alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.admissions enable row level security;
alter table public.nurse_rosters enable row level security;
alter table public.checkup_logs enable row level security;
alter table public.diagnosis_logs enable row level security;
alter table public.medications enable row level security;
alter table public.lab_orders enable row level security;
alter table public.sbar_handovers enable row level security;
alter table public.code_blue_alerts enable row level security;
alter table public.audit_logs enable row level security;

create policy "Users can select their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "Authenticated users can select profiles"
  on public.profiles for select to authenticated
  using (true);
create policy "Admins can insert profiles"
  on public.profiles for insert to authenticated
  with check ((select public.is_admin()));
create policy "Admins can update profiles"
  on public.profiles for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
revoke update on public.profiles from authenticated;
grant update (is_on_leave) on public.profiles to authenticated;
create policy "Doctors can update their own leave status"
  on public.profiles for update to authenticated
  using (
    id = (select auth.uid())
    and (select public.current_user_role()) = 'DOCTOR'
  )
  with check (
    id = (select auth.uid())
    and (select public.current_user_role()) = 'DOCTOR'
  );

create policy "Authenticated users can select patients"
  on public.patients for select to authenticated
  using (true);
create policy "Admins can insert patients"
  on public.patients for insert to authenticated
  with check ((select public.is_admin()));
create policy "Admins can update patients"
  on public.patients for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Authenticated users can select admissions"
  on public.admissions for select to authenticated
  using (true);
create policy "Admins can insert admissions"
  on public.admissions for insert to authenticated
  with check ((select public.is_admin()));
create policy "Admins can update admissions"
  on public.admissions for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Clinicians can select nurse rosters"
  on public.nurse_rosters for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Admins can insert nurse rosters"
  on public.nurse_rosters for insert to authenticated
  with check ((select public.is_admin()));
create policy "Admins can update nurse rosters"
  on public.nurse_rosters for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy "Admins can delete nurse rosters"
  on public.nurse_rosters for delete to authenticated
  using ((select public.is_admin()));

create policy "Clinicians can select checkup logs"
  on public.checkup_logs for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Clinicians can insert own checkup logs"
  on public.checkup_logs for insert to authenticated
  with check (
    (select public.is_clinician())
    and staff_id = (select auth.uid())
  );

create policy "Clinicians can select diagnosis logs"
  on public.diagnosis_logs for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Doctors can insert own diagnosis logs"
  on public.diagnosis_logs for insert to authenticated
  with check (
    (select public.current_user_role()) = 'DOCTOR'
    and doctor_id = (select auth.uid())
  );

create policy "Clinicians can select medications"
  on public.medications for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Doctors can insert own medication orders"
  on public.medications for insert to authenticated
  with check (
    (select public.current_user_role()) = 'DOCTOR'
    and doctor_id = (select auth.uid())
    and status = 'PENDING'
    and administered_by is null
    and administered_at is null
  );
create policy "Nurses can administer medications"
  on public.medications for update to authenticated
  using ((select public.current_user_role()) = 'NURSE')
  with check (
    (select public.current_user_role()) = 'NURSE'
    and administered_by = (select auth.uid())
    and status in ('GIVEN', 'SKIPPED')
    and administered_at is not null
  );

create policy "Clinicians can select lab orders"
  on public.lab_orders for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Doctors can insert own lab orders"
  on public.lab_orders for insert to authenticated
  with check (
    (select public.current_user_role()) = 'DOCTOR'
    and doctor_id = (select auth.uid())
    and status = 'PENDING'
    and completed_at is null
  );
create policy "Clinicians can complete lab orders"
  on public.lab_orders for update to authenticated
  using ((select public.is_clinician()))
  with check (
    (select public.is_clinician())
    and status = 'COMPLETED'
    and completed_at is not null
  );

create policy "Clinicians can select SBAR handovers"
  on public.sbar_handovers for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Clinicians can insert own SBAR handovers"
  on public.sbar_handovers for insert to authenticated
  with check (
    (select public.is_clinician())
    and author_id = (select auth.uid())
  );
create policy "Clinicians can acknowledge SBAR handovers"
  on public.sbar_handovers for update to authenticated
  using ((select public.is_clinician()))
  with check (
    (select public.is_clinician())
    and acknowledged_by = (select auth.uid())
    and acknowledged_at is not null
  );

create policy "Clinicians can select code blue alerts"
  on public.code_blue_alerts for select to authenticated
  using ((select public.is_clinician()) or (select public.is_admin()));
create policy "Clinicians can trigger code blue alerts"
  on public.code_blue_alerts for insert to authenticated
  with check (
    ((select public.is_clinician()) or (select public.is_admin()))
    and triggered_by = (select auth.uid())
    and status = 'ACTIVE'
  );
create policy "Clinicians can respond to code blue alerts"
  on public.code_blue_alerts for update to authenticated
  using ((select public.is_clinician()))
  with check (
    (select public.is_clinician())
    and (
      (status = 'RESPONDING' and responder_id = (select auth.uid()))
      or status = 'RESOLVED'
    )
  );
create policy "Admins can update code blue alerts"
  on public.code_blue_alerts for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Admins can select audit logs"
  on public.audit_logs for select to authenticated
  using ((select public.is_admin()));
create policy "Clinicians can select audit logs"
  on public.audit_logs for select to authenticated
  using ((select public.is_clinician()));
create policy "Authenticated users can insert own audit logs"
  on public.audit_logs for insert to authenticated
  with check (actor_id = (select auth.uid()));
