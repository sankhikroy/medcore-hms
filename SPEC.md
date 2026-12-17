# MedCore HMS — Production-Grade Technical Specification

## 1. Overview & Tech Stack
Build **MedCore HMS**, a full-stack Hospital Management System for inpatient clinical workflows.
- **Frontend:** Next.js 16 (App Router, root `app/` folder, no `src/`, TypeScript), Tailwind CSS
- **Backend & Database:** Supabase (PostgreSQL, Supabase Auth, Row-Level Security)
- **Deployment:** Vercel (Hobby / Production)

---

## 2. Authentication & Strict Role-Based Access Control (RBAC)
- **Real Auth:** Use Supabase Auth (`auth.users`) with `@supabase/ssr` cookie-based sessions and Next.js 16 root `proxy.ts` (root `app/` folder, no `src/`, exporting `async function proxy`, using `await cookies()`, and never throwing `AuthSessionMissingError` when `getUser()` has no session). Never store plaintext passwords.
- **Three Distinct Roles:** `ADMIN`, `DOCTOR`, `NURSE` stored in a `profiles` table linked to `auth.users(id)`.
- **Strict Portal Isolation (`/login`):** Display 3 portal tabs (Admin, Doctor, Nurse). After `signInWithPassword()`, verify `profiles.role` matches the selected tab. If mismatched, immediately sign the user out and show `"Access Denied: Wrong Portal"`.
- **Row-Level Security (RLS):**
  - Only `ADMIN` can insert/update `admissions`, `nurse_rosters`, and `profiles`.
  - Only `DOCTOR` can insert into `diagnosis_logs` and `lab_orders`.
  - `checkup_logs`, `diagnosis_logs`, and `audit_logs` are **append-only** (allow `SELECT` and `INSERT`; deny `UPDATE` and `DELETE`).
  - All authenticated clinicians can `SELECT` admitted patients and medical history for emergency cross-coverage.

---

## 3. Normalized Database Schema (PostgreSQL / Supabase)
1. **`profiles`**: `id` (UUID PK -> `auth.users.id`), `name`, `email`, `role` (`ADMIN`|`DOCTOR`|`NURSE`), `is_on_leave` (boolean, default `false`).
2. **`patients`**: `id` (PK), `name`, `dob`, `blood_group`, `contact`, `allergies` (text, e.g., `"Penicillin, Aspirin"`). Permanent identity—never deleted.
3. **`admissions`**: `id` (PK), `patient_id` (FK -> `patients`), `primary_doctor_id` (FK -> `profiles`), `ward_no` (`Ward-A`|`Ward-B`|`ICU`), `bed_no`, `admit_date`, `discharge_date`, `status` (`ADMITTED`|`DISCHARGED`), `bill_paid` (boolean, default `false`).
   - **DB Constraint:** `CREATE UNIQUE INDEX unique_active_bed ON admissions (ward_no, bed_no) WHERE status = 'ADMITTED';` to prevent double-booking beds.
4. **`nurse_rosters`**: `id` (PK), `nurse_id` (FK -> `profiles`), `ward_no`, `shift_date`, `shift` (`MORNING`|`EVENING`|`NIGHT`).
5. **`checkup_logs`**: `id` (PK), `admission_id` (FK), `staff_id` (FK -> `profiles`), `check_date`, `shift` (`MORNING`|`EVENING`|`NIGHT`), `bp`, `temp_f` (numeric), `heart_rate` (int), `spo2` (int), `notes`, `created_at`.
6. **`diagnosis_logs`**: `id` (PK), `admission_id` (FK), `doctor_id` (FK -> `profiles`), `diagnosis`, `prescription`, `is_covering_doctor` (boolean), `created_at`.
7. **`medications`** (MAR): `id` (PK), `admission_id` (FK), `doctor_id` (FK), `drug_name`, `dosage`, `schedule`, `status` (`PENDING`|`GIVEN`|`SKIPPED`), `administered_by` (FK -> `profiles`), `administered_at`.
8. **`lab_orders`**: `id` (PK), `admission_id` (FK), `doctor_id` (FK), `test_name`, `status` (`PENDING`|`COMPLETED`), `result_summary`, `created_at`, `completed_at`.
9. **`sbar_handovers`**: `id` (PK), `admission_id` (FK), `author_id` (FK), `shift`, `situation`, `background`, `assessment`, `recommendation`, `acknowledged_by` (FK), `acknowledged_at`, `created_at`.
10. **`code_blue_alerts`**: `id` (PK), `admission_id` (FK), `triggered_by` (FK), `status` (`ACTIVE`|`RESPONDING`|`RESOLVED`), `responder_id` (FK), `created_at`, `resolved_at`.
11. **`audit_logs`**: `id` (PK), `actor_id` (FK), `action`, `details`, `created_at`.
- **RPC Function:** `transfer_patient_bed(p_admission_id, p_new_ward, p_new_bed, p_actor_id)` to atomically check bed availability, update `admissions`, and insert into `audit_logs`.

---

## 4. Admin Dashboard (`/admin`)
Tabbed interface with:
- **Active Admissions:** Register permanent patients (with allergies), admit patients to a ward/bed/primary doctor (catch `unique_active_bed` errors cleanly), reassign primary doctor inline, transfer ward/bed, discharge patients, and export Active Admissions to CSV.
- **Visual Ward & Bed Occupancy Map:** Visual grid for `Ward-A`, `Ward-B`, and `ICU`. Occupied beds in red (with patient name), available beds in green. Clicking a green bed pre-fills the Admit form.
- **Daily Nurse Rosters:** Assign nurses to a `ward_no` and `shift` for any date.
- **Staff Management:** List all doctors and nurses; toggle doctor availability (`On Duty` / `On Leave`); create new staff accounts securely via Server Action using `SUPABASE_SERVICE_ROLE_KEY`.
- **Discharged Stays & Automated Billing:** View past stays and open a printable **Itemized Hospital Invoice** auto-calculated from `(days admitted × ward rate) + lab orders + administered MAR doses` (Ward-A/B: ₹2,000/day, ICU: ₹8,000/day) with a **Mark as Paid** toggle.
- **Security Audit Log:** Reverse-chronological log of all clinical/admin actions with 1-click **Export CSV**.

---

## 5. Doctor & Nurse Dashboards (`/doctor`, `/nurse`)
- **Priority-Sorted Day-Wise Tracker:**
  - **Multi-Day Date Switcher:** `< Prev Day | Date Picker | Next Day >`.
  - **Automatic Sorting:** 1) Assigned First (`primary_doctor_id` for Doctors; assigned ward in `nurse_rosters` for Nurses), 2) Critical/Serious vitals first, 3) Non-Serious, 4) Alphabetical.
  - **Shift Columns:** Morning, Evening, and Night showing green ticks for logged checkups and red crosses for missed ones.
- **Structured Vitals & Critical Alerts:**
  - "Log Checkup" modal captures BP, Temp (°F), Heart Rate, SpO2 (%), and notes.
  - Automatically flags any patient with `Temp > 101°F` or `SpO2 < 94%` with a pulsing red **CRITICAL** badge and top alert banner.
- **Cross-Coverage Search & Patient History Drawer:**
  - Live search bar lets any Doctor or Nurse inspect any admitted patient's file.
  - **Allergy Safety Banner:** Bright red warning banner at the top of the drawer and above the Doctor's prescription form if allergies exist.
  - **Visual Vitals Trend Chart:** Mini SVG chart plotting Temperature and SpO2 across checkups.
  - **Covering-Doctor Diagnosis (Doctors only):** Automatically sets `is_covering_doctor = true` and displays an amber **"Covering Doctor"** badge when `logged_in_user.id !== admission.primary_doctor_id`.
  - **MAR Tab:** Doctors add medication orders; Nurses mark doses **Given** or **Skipped** with timestamps.
  - **Lab Orders Tab:** Doctors order tests; clinicians enter results to mark **Completed**.
  - **Previous Admissions & Printable Discharge Summary:** Lists past discharged stays and provides a print-ready medical report via `window.print()`.
- **Doctor On-Leave Coverage:** Doctors can toggle `On Duty / On Leave` in the navbar; when On Leave, their patients show a **"Needs Coverage"** badge for other doctors.
- **SBAR Shift Handover Board:** Dedicated tab to post Situation, Background, Assessment, and Recommendation briefings with an **Acknowledge Handover** button.
- **Emergency Code Blue:** One-click button on every patient row that triggers a flashing emergency banner across all dashboards with **Responding** and **Resolve** actions.

---

## 6. Interactive Command Center UI
- **Live Command Bar:** Real-time ticking clock and live bed occupancy percentage.
- **Navbar Controls:** Notification Bell dropdown (recent `audit_logs`), Dark/Light Mode toggle, and Web Audio API sound chime for Code Blue alerts with Mute toggle.
- **Keyboard Shortcut:** `Esc` closes any open modal or drawer.