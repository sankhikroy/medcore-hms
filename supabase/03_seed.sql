do $$
declare
  v_doctor_id uuid;
  v_nurse_id uuid;
  v_patient_chen uuid;
  v_patient_patel uuid;
  v_patient_williams uuid;
  v_active_chen uuid;
  v_active_patel uuid;
  v_discharged_williams uuid;
begin
  select id into v_doctor_id
    from public.profiles
    where lower(email) = lower('doctor@hms.com') and role = 'DOCTOR';
  if v_doctor_id is null then
    raise exception 'Required DOCTOR profile doctor@hms.com was not found';
  end if;

  select id into v_nurse_id
    from public.profiles
    where lower(email) = lower('nurse@hms.com') and role = 'NURSE';
  if v_nurse_id is null then
    raise exception 'Required NURSE profile nurse@hms.com was not found';
  end if;

  insert into public.patients (name, dob, blood_group, contact, allergies)
    values ('Margaret Chen', '1958-04-12', 'A+', '+1-555-0101', 'Penicillin')
    returning id into v_patient_chen;
  insert into public.patients (name, dob, blood_group, contact, allergies)
    values ('Arjun Patel', '1982-09-03', 'O+', '+1-555-0102', 'None known')
    returning id into v_patient_patel;
  insert into public.patients (name, dob, blood_group, contact, allergies)
    values ('Eleanor Williams', '1946-11-27', 'B-', '+1-555-0103', 'Aspirin')
    returning id into v_patient_williams;

  insert into public.admissions (
    patient_id, primary_doctor_id, ward_no, bed_no, admit_date, status
  ) values (
    v_patient_chen, v_doctor_id, 'Ward-A', 'A-01', current_date - 2, 'ADMITTED'
  ) returning id into v_active_chen;

  insert into public.admissions (
    patient_id, primary_doctor_id, ward_no, bed_no, admit_date, status
  ) values (
    v_patient_patel, v_doctor_id, 'Ward-B', 'B-03', current_date - 1, 'ADMITTED'
  ) returning id into v_active_patel;

  insert into public.admissions (
    patient_id, primary_doctor_id, ward_no, bed_no, admit_date,
    discharge_date, status, bill_paid
  ) values (
    v_patient_williams, v_doctor_id, 'Ward-A', 'A-04',
    current_date - 12, current_date - 8, 'DISCHARGED', true
  ) returning id into v_discharged_williams;

  insert into public.checkup_logs (
    admission_id, staff_id, check_date, shift, bp, temp_f, heart_rate, spo2, notes
  ) values
    (v_active_chen, v_nurse_id, current_date, 'MORNING', '138/84', 100.8, 96, 93, 'Mild fever; physician notified.'),
    (v_active_patel, v_nurse_id, current_date, 'MORNING', '124/78', 98.6, 82, 98, 'Comfortable; tolerating oral fluids.');

  insert into public.medications (
    admission_id, doctor_id, drug_name, dosage, schedule, status,
    administered_by, administered_at
  ) values
    (v_active_chen, v_doctor_id, 'Acetaminophen', '500 mg', 'Every 6 hours as needed', 'GIVEN', v_nurse_id, now() - interval '1 hour'),
    (v_active_patel, v_doctor_id, 'Normal saline', '75 mL/hour', 'Continuous IV', 'PENDING', null, null);

  insert into public.lab_orders (
    admission_id, doctor_id, test_name, status, result_summary, created_at, completed_at
  ) values
    (v_active_chen, v_doctor_id, 'Complete blood count', 'COMPLETED', 'Mild leukocytosis; correlate clinically.', now() - interval '1 day', now() - interval '18 hours'),
    (v_active_patel, v_doctor_id, 'Comprehensive metabolic panel', 'PENDING', null, now(), null),
    (v_discharged_williams, v_doctor_id, 'Basic metabolic panel', 'COMPLETED', 'Electrolytes within expected range.', now() - interval '10 days', now() - interval '10 days' + interval '4 hours');

  insert into public.nurse_rosters (nurse_id, ward_no, shift_date, shift)
    values
      (v_nurse_id, 'Ward-A', current_date, 'MORNING'),
      (v_nurse_id, 'Ward-B', current_date, 'EVENING');
end;
$$;
