# MedCore HMS — Hospital Management System

A full-stack, role-based inpatient Hospital Management System built with **Next.js 16** and **Supabase**. MedCore HMS streamlines hospital operations across **Admin**, **Doctor**, and **Nurse** workflows with real-time clinical tracking, automated billing, emergency alerts, and strict Row-Level Security (RLS).

**Live Demo:** https://medcore-hms-seven.vercel.app

---

## Key Features

### Role-Based Access Control (RBAC)
- Password-authenticated **Admin**, **Doctor**, and **Nurse** portals backed by Supabase Auth and secure cookie-based sessions.
- Route protection and role enforcement via Next.js proxy/middleware and PostgreSQL Row-Level Security (RLS).

### Admin Portal (`/admin`)
- **Active Admissions & Visual Ward Map:** Monitor real-time bed occupancy across wards and manage patient admissions and discharges.
- **Atomic Bed Transfers:** Safely reassign patient beds using a PostgreSQL RPC function to prevent double-booking or race conditions.
- **Staff Management:** Manage hospital accounts and role assignments for doctors and nurses.
- **Automated Itemized Billing:** Generate structured inpatient invoices automatically from stays, procedures, labs, and medications.
- **Security Audit Logs:** Track critical system actions and clinical updates for accountability.

### Doctor Portal (`/doctor`)
- **Day-Wise Inpatient Check-Offs:** Track daily rounds and clinical check-offs for admitted patients.
- **Diagnosis & Clinical History Logs:** Maintain structured patient diagnoses, notes, and longitudinal treatment histories.
- **Covering-Doctor Attribution & Availability:** Toggle on-duty status and log covering-doctor handoffs accurately.
- **Lab Order Tracking:** Request and review diagnostic lab work for inpatients.
- **Emergency Code Blue Alerts:** Receive immediate visibility into critical vitals and escalation events.

### Nurse Portal (`/nurse`)
- **Vitals Monitoring & Critical Alerts:** Record patient vitals and trigger Code Blue / critical status alerts when thresholds are breached.
- **Medication Administration Records (MAR):** Log scheduled and administered inpatient medications cleanly.
- **SBAR Shift Handover Board:** Standardize nurse-to-nurse shift handoffs using Situation, Background, Assessment, and Recommendation notes.
- **Inpatient Care Tracking:** Coordinate daily bedside checklists alongside physician orders.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | Next.js 16 (App Router), React, TypeScript |
| **Styling** | Tailwind CSS |
| **Backend & Database** | Supabase (PostgreSQL, Auth, Row-Level Security, RPC Functions) |
| **Deployment** | Vercel |

---

## Database & Security Architecture

- **Normalized PostgreSQL Schema:** Structured tables covering `profiles`, `patients`, `admissions`, `medical_logs`, and `audit_logs`.
- **Row-Level Security (RLS):** Database-level access policies isolate permissions by user role so sensitive patient records are protected even outside the UI.
- **Transactional Integrity:** Critical multi-step operations such as bed transfers execute atomically via Supabase RPC functions.
- **Server-Only Privileged Actions:** Administrative operations requiring elevated permissions use `SUPABASE_SERVICE_ROLE_KEY` exclusively on the server—never exposed to the browser.

---

## Demo Accounts

Select the matching role tab on the `/login` screen before signing in:

| Role | Email | Password |
|---|---|---|
| **Admin** | `admin@hms.com` | `Admin@123` |
| **Doctor** | `doctor@hms.com` | `Doctor@123` |
| **Nurse** | `nurse@hms.com` | `Nurse@123` |

---

## Local Development Setup

### 1. Clone the repository
```bash
git clone [https://github.com/sankhikroy/medcore-hms.git](https://github.com/sankhikroy/medcore-hms.git)
cd medcore-hms
```

### 2. Install dependencies
```bash
npm install
```

### 3. Configure environment variables
Create a `.env.local` file in the root directory and add your Supabase credentials:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

> **Security:** Never commit `.env.local` or your `SUPABASE_SERVICE_ROLE_KEY` to GitHub.

### 4. Set up the Supabase database
1. Open the **SQL Editor** in your Supabase project dashboard.
2. Run your schema, RLS policies, RPC functions, and seed SQL scripts.
3. In **Authentication → URL Configuration**, set **Site URL** to `http://localhost:3000` for local testing.

### 5. Run the development server
```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Deployment (Vercel + Supabase)

1. Import the GitHub repository into **Vercel** (Framework Preset: `Next.js`).
2. Add the three environment variables in **Vercel → Settings → Environment Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL` (Type: **Config**)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Type: **Config**)
   - `SUPABASE_SERVICE_ROLE_KEY` (Type: **Secret**)
3. Deploy the project and copy your production `.vercel.app` URL.
4. In **Supabase → Authentication → URL Configuration**, set:
   - **Site URL:** `https://your-app.vercel.app`
   - **Redirect URLs:** `https://your-app.vercel.app/**`

---

## Author

Built by **[sankhikroy](https://github.com/sankhikroy)**
