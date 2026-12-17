create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null unique,
  role text not null check (role in ('ADMIN', 'DOCTOR', 'NURSE')),
  is_on_leave boolean not null default false
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  dob date not null,
  blood_group text,
  contact text,
  allergies text not null default ''
);

create table public.admissions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  primary_doctor_id uuid not null references public.profiles (id),
  ward_no text not null check (ward_no in ('Ward-A', 'Ward-B', 'ICU')),
  bed_no text not null,
  admit_date date not null default current_date,
  discharge_date date,
  status text not null default 'ADMITTED' check (status in ('ADMITTED', 'DISCHARGED')),
  bill_paid boolean not null default false,
  check (discharge_date is null or discharge_date >= admit_date),
  check (
    (status = 'ADMITTED' and discharge_date is null)
    or (status = 'DISCHARGED' and discharge_date is not null)
  )
);

create unique index unique_active_bed
  on public.admissions (ward_no, bed_no)
  where status = 'ADMITTED';

create table public.nurse_rosters (
  id uuid primary key default gen_random_uuid(),
  nurse_id uuid not null references public.profiles (id),
  ward_no text not null check (ward_no in ('Ward-A', 'Ward-B', 'ICU')),
  shift_date date not null,
  shift text not null check (shift in ('MORNING', 'EVENING', 'NIGHT')),
  unique (nurse_id, ward_no, shift_date, shift)
);

create table public.checkup_logs (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  staff_id uuid not null references public.profiles (id),
  check_date date not null default current_date,
  shift text not null check (shift in ('MORNING', 'EVENING', 'NIGHT')),
  bp text not null,
  temp_f numeric(4, 1) not null check (temp_f between 70 and 115),
  heart_rate integer not null check (heart_rate between 0 and 300),
  spo2 integer not null check (spo2 between 0 and 100),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table public.diagnosis_logs (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  doctor_id uuid not null references public.profiles (id),
  diagnosis text not null,
  prescription text not null default '',
  is_covering_doctor boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.medications (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  doctor_id uuid not null references public.profiles (id),
  drug_name text not null,
  dosage text not null,
  schedule text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'GIVEN', 'SKIPPED')),
  administered_by uuid references public.profiles (id),
  administered_at timestamptz,
  check (
    (status = 'PENDING' and administered_by is null and administered_at is null)
    or (status in ('GIVEN', 'SKIPPED') and administered_by is not null and administered_at is not null)
  )
);

create table public.lab_orders (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  doctor_id uuid not null references public.profiles (id),
  test_name text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'COMPLETED')),
  result_summary text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (
    (status = 'PENDING' and completed_at is null)
    or (status = 'COMPLETED' and completed_at is not null)
  )
);

create table public.sbar_handovers (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  author_id uuid not null references public.profiles (id),
  shift text not null check (shift in ('MORNING', 'EVENING', 'NIGHT')),
  situation text not null,
  background text not null,
  assessment text not null,
  recommendation text not null,
  acknowledged_by uuid references public.profiles (id),
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  check ((acknowledged_by is null) = (acknowledged_at is null))
);

create table public.code_blue_alerts (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions (id),
  triggered_by uuid not null references public.profiles (id),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'RESPONDING', 'RESOLVED')),
  responder_id uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (
    (status = 'ACTIVE' and responder_id is null and resolved_at is null)
    or (status = 'RESPONDING' and responder_id is not null and resolved_at is null)
    or (status = 'RESOLVED' and resolved_at is not null)
  )
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.transfer_patient_bed(
  p_admission_id uuid,
  p_new_ward text,
  p_new_bed text,
  p_actor_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_ward text;
  v_old_bed text;
begin
  if auth.uid() is null
    or p_actor_id is distinct from auth.uid()
    or not public.is_admin()
  then
    raise exception 'Only an authenticated admin can transfer an admission'
      using errcode = '42501';
  end if;

  if p_new_ward not in ('Ward-A', 'Ward-B', 'ICU') then
    raise exception 'Invalid ward: %', p_new_ward using errcode = '22023';
  end if;

  select a.ward_no, a.bed_no
    into v_old_ward, v_old_bed
    from public.admissions as a
    where a.id = p_admission_id and a.status = 'ADMITTED'
    for update;

  if not found then
    raise exception 'Active admission not found: %', p_admission_id
      using errcode = 'P0002';
  end if;

  if exists (
    select 1
      from public.admissions as a
      where a.status = 'ADMITTED'
        and a.ward_no = p_new_ward
        and a.bed_no = p_new_bed
        and a.id <> p_admission_id
  ) then
    raise exception 'Bed % in % is already occupied', p_new_bed, p_new_ward
      using errcode = '23505';
  end if;

  update public.admissions
    set ward_no = p_new_ward, bed_no = p_new_bed
    where id = p_admission_id;

  insert into public.audit_logs (actor_id, action, details)
    values (
      p_actor_id,
      'PATIENT_BED_TRANSFER',
      jsonb_build_object(
        'admission_id', p_admission_id,
        'from_ward', v_old_ward,
        'from_bed', v_old_bed,
        'to_ward', p_new_ward,
        'to_bed', p_new_bed
      )
    );

  return p_admission_id;
end;
$$;
