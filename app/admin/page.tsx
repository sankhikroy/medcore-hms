"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import CodeBlueButton from "@/components/CodeBlueButton";
import LiveCommandCenter from "@/components/LiveCommandCenter";
import SignOutButton from "@/components/SignOutButton";
import { createStaffAccount } from "./actions";

const wards = ["Ward-A", "Ward-B", "ICU"] as const;
const shifts = ["MORNING", "EVENING", "NIGHT"] as const;
const bedsByWard: Record<Ward, string[]> = {
  "Ward-A": ["A-101", "A-102", "A-103", "A-104", "A-105", "A-106"],
  "Ward-B": ["B-201", "B-202", "B-203", "B-204", "B-205", "B-206"],
  ICU: ["ICU-01", "ICU-02", "ICU-03", "ICU-04"],
};

const tabs = [
  { id: "active", label: "Active Admissions" },
  { id: "map", label: "Ward & Bed Map" },
  { id: "discharged", label: "Discharged Stays" },
  { id: "rosters", label: "Nurse Rosters" },
  { id: "staff", label: "Staff" },
  { id: "audit", label: "Audit Log" },
] as const;

type TabId = (typeof tabs)[number]["id"];
type Ward = (typeof wards)[number];
type Shift = (typeof shifts)[number];
type StaffRole = "DOCTOR" | "NURSE";
type Profile = {
  id: string;
  name: string;
  email: string;
  role: string;
  is_on_leave: boolean;
};
type Patient = {
  id: string;
  name: string;
  dob: string;
  blood_group: string | null;
  contact: string | null;
  allergies: string;
};
type Admission = {
  id: string;
  patient_id: string;
  primary_doctor_id: string;
  ward_no: Ward;
  bed_no: string;
  admit_date: string;
  discharge_date: string | null;
  status: "ADMITTED" | "DISCHARGED";
  bill_paid: boolean;
};
type NurseRoster = {
  id: string;
  nurse_id: string;
  ward_no: Ward;
  shift_date: string;
  shift: Shift;
};
type CompletedLabOrder = {
  id: string;
  admission_id: string;
  test_name: string;
  completed_at: string | null;
};
type AdministeredDose = {
  id: string;
  admission_id: string;
  drug_name: string;
  dosage: string;
  administered_at: string | null;
};
type AuditLog = {
  id: string;
  actor_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};
type Invoice = {
  admission: Admission;
  patient: Patient | undefined;
  days: number;
  wardRate: number;
  labs: CompletedLabOrder[];
  doses: AdministeredDose[];
};
type Feedback = { kind: "success" | "error"; message: string } | null;
type TransferDraft = { ward: Ward; bed: string };

const fieldClass =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10 disabled:cursor-not-allowed disabled:bg-slate-100";
const labelClass = "block text-sm font-medium text-slate-700";
const primaryButtonClass =
  "rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function getErrorMessage(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }

  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString();
}

function getStayDays(admission: Admission) {
  if (!admission.discharge_date) return 0;
  const start = Date.parse(`${admission.admit_date.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${admission.discharge_date.slice(0, 10)}T00:00:00Z`);
  return Math.max(1, Math.ceil((end - start) / 86_400_000));
}

function getWardRate(ward: Ward) {
  return ward === "ICU" ? 8000 : 2000;
}

function getBeds(ward: Ward) {
  return bedsByWard[ward];
}

function csvCell(value: unknown) {
  const text = typeof value === "string" ? value : String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

export default function AdminPage() {
  const [activeTab, setActiveTab] = useState<TabId>("active");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [rosters, setRosters] = useState<NurseRoster[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [completedLabs, setCompletedLabs] = useState<CompletedLabOrder[]>([]);
  const [administeredDoses, setAdministeredDoses] = useState<AdministeredDose[]>([]);
  const [labCounts, setLabCounts] = useState<Record<string, number>>({});
  const [doseCounts, setDoseCounts] = useState<Record<string, number>>({});
  const [actorId, setActorId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [patientName, setPatientName] = useState("");
  const [patientDob, setPatientDob] = useState("");
  const [patientBloodGroup, setPatientBloodGroup] = useState("");
  const [patientContact, setPatientContact] = useState("");
  const [patientAllergies, setPatientAllergies] = useState("");
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [admissionWard, setAdmissionWard] = useState<Ward>("Ward-A");
  const [admissionBed, setAdmissionBed] = useState("");
  const [admissionDoctor, setAdmissionDoctor] = useState("");
  const [admitError, setAdmitError] = useState("");
  const [transferDrafts, setTransferDrafts] = useState<Record<string, TransferDraft>>({});
  const [rosterNurse, setRosterNurse] = useState("");
  const [rosterWard, setRosterWard] = useState<Ward>("Ward-A");
  const [rosterDate, setRosterDate] = useState("");
  const [rosterShift, setRosterShift] = useState<Shift>("MORNING");
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>("DOCTOR");
  const [isCreatingStaff, setIsCreatingStaff] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [isExportingAudit, setIsExportingAudit] = useState(false);

  useEffect(() => {
    let isCurrent = true;

    async function loadDashboard() {
      setIsLoading(true);
      setLoadError("");
      setRosterDate((date) => date || new Date().toISOString().slice(0, 10));

      try {
        const supabase = createClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError && userError.name !== "AuthSessionMissingError") {
          throw userError;
        }
        if (!user) {
          throw new Error("Your session has expired. Please sign in again.");
        }

        const [
          patientsResult,
          profilesResult,
          admissionsResult,
          rostersResult,
          auditResult,
          labsResult,
          medicationsResult,
        ] = await Promise.all([
          supabase.from("patients").select("*").order("name"),
          supabase.from("profiles").select("*").order("name"),
          supabase
            .from("admissions")
            .select("*")
            .order("admit_date", { ascending: false }),
          supabase
            .from("nurse_rosters")
            .select("*")
            .order("shift_date", { ascending: false }),
          supabase
            .from("audit_logs")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(200),
          supabase
            .from("lab_orders")
            .select("id,admission_id,test_name,completed_at")
            .eq("status", "COMPLETED"),
          supabase
            .from("medications")
            .select("id,admission_id,drug_name,dosage,administered_at")
            .eq("status", "GIVEN"),
        ]);

        const queryError =
          patientsResult.error ??
          profilesResult.error ??
          admissionsResult.error ??
          rostersResult.error ??
          auditResult.error ??
          labsResult.error ??
          medicationsResult.error;
        if (queryError) throw queryError;
        if (!isCurrent) return;

        setActorId(user.id);
        setPatients(patientsResult.data ?? []);
        setProfiles(profilesResult.data ?? []);
        setAdmissions(admissionsResult.data ?? []);
        setRosters(rostersResult.data ?? []);
        setAuditLogs(auditResult.data ?? []);
        setCompletedLabs(labsResult.data ?? []);
        setAdministeredDoses(medicationsResult.data ?? []);
        setLabCounts(
          (labsResult.data ?? []).reduce<Record<string, number>>((counts, row) => {
            counts[row.admission_id] = (counts[row.admission_id] ?? 0) + 1;
            return counts;
          }, {}),
        );
        setDoseCounts(
          (medicationsResult.data ?? []).reduce<Record<string, number>>((counts, row) => {
            counts[row.admission_id] = (counts[row.admission_id] ?? 0) + 1;
            return counts;
          }, {}),
        );
      } catch (error) {
        if (isCurrent) setLoadError(getErrorMessage(error));
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      isCurrent = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!selectedInvoice) return;

    const printTimer = window.setTimeout(() => window.print(), 100);
    return () => window.clearTimeout(printTimer);
  }, [selectedInvoice]);

  const doctors = useMemo(
    () => profiles.filter((profile) => profile.role === "DOCTOR"),
    [profiles],
  );
  const nurses = useMemo(
    () => profiles.filter((profile) => profile.role === "NURSE"),
    [profiles],
  );
  const patientById = useMemo(
    () => new Map(patients.map((patient) => [patient.id, patient])),
    [patients],
  );
  const profileById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile])),
    [profiles],
  );
  const activeAdmissions = useMemo(
    () => admissions.filter((admission) => admission.status === "ADMITTED"),
    [admissions],
  );
  const dischargedAdmissions = useMemo(
    () => admissions.filter((admission) => admission.status === "DISCHARGED"),
    [admissions],
  );
  const invoiceTotal = selectedInvoice
    ? selectedInvoice.days * selectedInvoice.wardRate +
      selectedInvoice.labs.length * 500 +
      selectedInvoice.doses.length * 100
    : 0;

  async function writeAudit(
    supabase: ReturnType<typeof createClient>,
    action: string,
    details: Record<string, unknown>,
  ) {
    if (!actorId) return "The current staff profile could not be identified.";

    try {
      const { error } = await supabase.from("audit_logs").insert({
        actor_id: actorId,
        action,
        details,
      });

      return error?.message ?? null;
    } catch (error) {
      return getErrorMessage(error);
    }
  }

  function reportAction(
    result: string | null,
    successMessage: string,
    auditFailurePrefix: string,
  ) {
    setFeedback(
      result
        ? { kind: "error", message: `${auditFailurePrefix}: ${result}` }
        : { kind: "success", message: successMessage },
    );
  }

  async function handleRegisterPatient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("patients")
        .insert({
          name: patientName.trim(),
          dob: patientDob,
          blood_group: patientBloodGroup || null,
          contact: patientContact.trim() || null,
          allergies: patientAllergies.trim(),
        })
        .select("id")
        .single();

      if (error) throw error;

      setSelectedPatientId(data.id);
      setPatientName("");
      setPatientDob("");
      setPatientBloodGroup("");
      setPatientContact("");
      setPatientAllergies("");

      const auditError = await writeAudit(supabase, "PATIENT_REGISTERED", {
        patient_id: data.id,
        patient_name: patientName.trim(),
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Permanent patient record registered.", "Patient registered, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleAdmitPatient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAdmitError("");
    setFeedback(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("admissions")
        .insert({
          patient_id: selectedPatientId,
          primary_doctor_id: admissionDoctor,
          ward_no: admissionWard,
          bed_no: admissionBed.trim(),
          admit_date: new Date().toISOString().slice(0, 10),
          status: "ADMITTED",
        })
        .select("id")
        .single();

      if (error?.code === "23505") {
        setAdmitError("Bed already occupied");
        return;
      }
      if (error) throw error;

      setAdmissionBed("");

      const auditError = await writeAudit(supabase, "PATIENT_ADMITTED", {
        admission_id: data.id,
        patient_id: selectedPatientId,
        ward_no: admissionWard,
        bed_no: admissionBed.trim(),
        primary_doctor_id: admissionDoctor,
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Patient admitted successfully.", "Admission saved, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleReassignDoctor(admission: Admission, doctorId: string) {
    if (!doctorId || doctorId === admission.primary_doctor_id) return;
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("admissions")
        .update({ primary_doctor_id: doctorId })
        .eq("id", admission.id);
      if (error) throw error;

      const auditError = await writeAudit(supabase, "PRIMARY_DOCTOR_REASSIGNED", {
        admission_id: admission.id,
        from_doctor_id: admission.primary_doctor_id,
        to_doctor_id: doctorId,
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Primary doctor reassigned.", "Doctor reassigned, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleTransfer(admission: Admission) {
    const draft = transferDrafts[admission.id] ?? {
      ward: admission.ward_no,
      bed: admission.bed_no,
    };
    if (!draft.bed.trim()) {
      setFeedback({ kind: "error", message: "Enter a destination bed number." });
      return;
    }
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("transfer_patient_bed", {
        p_admission_id: admission.id,
        p_new_ward: draft.ward,
        p_new_bed: draft.bed.trim(),
        p_actor_id: actorId,
      });

      if (error?.code === "23505") {
        setFeedback({ kind: "error", message: "Bed already occupied" });
        return;
      }
      if (error) throw error;

      setRefreshKey((key) => key + 1);
      setFeedback({ kind: "success", message: "Patient transferred and audit logged." });
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleDischarge(admission: Admission) {
    const patientNameForConfirm =
      patientById.get(admission.patient_id)?.name ?? "this patient";
    if (!window.confirm(`Discharge ${patientNameForConfirm}?`)) return;
    setFeedback(null);

    try {
      const supabase = createClient();
      const dischargeDate = new Date().toISOString().slice(0, 10);
      const { error } = await supabase
        .from("admissions")
        .update({ status: "DISCHARGED", discharge_date: dischargeDate })
        .eq("id", admission.id);
      if (error) throw error;

      const auditError = await writeAudit(supabase, "PATIENT_DISCHARGED", {
        admission_id: admission.id,
        patient_id: admission.patient_id,
        discharge_date: dischargeDate,
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Patient discharged.", "Discharge saved, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleAddRoster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("nurse_rosters")
        .insert({
          nurse_id: rosterNurse,
          ward_no: rosterWard,
          shift_date: rosterDate,
          shift: rosterShift,
        })
        .select("id")
        .single();

      if (error?.code === "23505") {
        setFeedback({
          kind: "error",
          message: "This nurse is already assigned to that ward and shift.",
        });
        return;
      }
      if (error) throw error;

      const auditError = await writeAudit(supabase, "NURSE_ROSTER_CREATED", {
        roster_id: data.id,
        nurse_id: rosterNurse,
        ward_no: rosterWard,
        shift_date: rosterDate,
        shift: rosterShift,
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Nurse roster assigned.", "Roster saved, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleDeleteRoster(roster: NurseRoster) {
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("nurse_rosters")
        .delete()
        .eq("id", roster.id);
      if (error) throw error;

      const auditError = await writeAudit(supabase, "NURSE_ROSTER_REMOVED", {
        roster_id: roster.id,
        nurse_id: roster.nurse_id,
        ward_no: roster.ward_no,
        shift_date: roster.shift_date,
        shift: roster.shift,
      });
      setRefreshKey((key) => key + 1);
      reportAction(auditError, "Nurse roster removed.", "Roster removed, but audit logging failed");
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleToggleDoctor(profile: Profile) {
    const nextOnLeave = !profile.is_on_leave;
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({ is_on_leave: nextOnLeave })
        .eq("id", profile.id);
      if (error) throw error;

      const auditError = await writeAudit(supabase, "DOCTOR_AVAILABILITY_UPDATED", {
        doctor_id: profile.id,
        is_on_leave: nextOnLeave,
      });
      setRefreshKey((key) => key + 1);
      reportAction(
        auditError,
        `${profile.name} is now ${nextOnLeave ? "on leave" : "on duty"}.`,
        "Availability updated, but audit logging failed",
      );
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  async function handleCreateStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsCreatingStaff(true);

    try {
      const result = await createStaffAccount({
        name: staffName,
        email: staffEmail,
        password: staffPassword,
        role: staffRole,
      });

      if (!result.success) {
        setFeedback({ kind: "error", message: result.message });
        return;
      }

      setStaffName("");
      setStaffEmail("");
      setStaffPassword("");
      setStaffRole("DOCTOR");
      setRefreshKey((key) => key + 1);
      setFeedback({
        kind: "success",
        message: "Staff account created and audit logged.",
      });
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    } finally {
      setIsCreatingStaff(false);
    }
  }

  async function handleToggleBillPaid(admission: Admission) {
    const nextPaid = !admission.bill_paid;
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("admissions")
        .update({ bill_paid: nextPaid })
        .eq("id", admission.id);
      if (error) throw error;

      const auditError = await writeAudit(supabase, "DISCHARGE_BILL_PAYMENT_UPDATED", {
        admission_id: admission.id,
        bill_paid: nextPaid,
      });
      setRefreshKey((key) => key + 1);
      reportAction(
        auditError,
        `Invoice marked ${nextPaid ? "paid" : "unpaid"}.`,
        "Payment status updated, but audit logging failed",
      );
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    }
  }

  function handleViewBill(admission: Admission) {
    setSelectedInvoice({
      admission,
      patient: patientById.get(admission.patient_id),
      days: getStayDays(admission),
      wardRate: getWardRate(admission.ward_no),
      labs: completedLabs.filter((lab) => lab.admission_id === admission.id),
      doses: administeredDoses.filter((dose) => dose.admission_id === admission.id),
    });
  }

  function openBedInAdmissionForm(ward: Ward, bed: string) {
    setAdmissionWard(ward);
    setAdmissionBed(bed);
    setActiveTab("active");
  }

  async function exportAuditLog() {
    setIsExportingAudit(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const exportedLogs: AuditLog[] = [];
      const pageSize = 1000;

      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;

        const page = data ?? [];
        exportedLogs.push(...page);
        if (page.length < pageSize) break;
      }

      const header = ["Timestamp", "Actor", "Action", "Details"];
      const rows = exportedLogs.map((log) => [
        log.created_at,
        profileById.get(log.actor_id)?.name ?? log.actor_id,
        log.action,
        JSON.stringify(log.details),
      ]);
      const csv = [header, ...rows]
        .map((row) => row.map(csvCell).join(","))
        .join("\r\n");
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "medcore-audit-log.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      setFeedback({ kind: "error", message: getErrorMessage(error) });
    } finally {
      setIsExportingAudit(false);
    }
  }

  return (
    <>
    <LiveCommandCenter role="ADMIN" />
    <main className="admin-dashboard min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-800 text-lg font-bold text-white">
              M
            </div>
            <div>
              <p className="text-sm font-bold tracking-wide text-slate-950">
                MedCore HMS
              </p>
              <p className="text-xs text-slate-500">Administration</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-slate-500 sm:inline">
              Admin portal
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-7">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-cyan-800">
            Command center
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">
            Hospital administration
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Manage patient stays, staff assignments, and operational records.
          </p>
        </div>

        <nav
          aria-label="Administration sections"
          className="mb-6 flex gap-2 overflow-x-auto border-b border-slate-200"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              aria-current={activeTab === tab.id ? "page" : undefined}
              className={`-mb-px shrink-0 border-b-2 px-4 py-3 text-sm font-medium transition ${
                activeTab === tab.id
                  ? "border-cyan-800 text-cyan-900"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
              feedback.kind === "error"
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {feedback.message}
          </div>
        )}
        {loadError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            Unable to load the administration data: {loadError}
          </div>
        )}
        {isLoading && (
          <p className="mb-5 text-sm text-slate-500" role="status">
            Loading hospital records...
          </p>
        )}

        {activeTab === "active" && (
          <section className="space-y-6">
            <div className="grid gap-6 xl:grid-cols-2">
              <form
                onSubmit={handleRegisterPatient}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
              >
                <div className="mb-5">
                  <h2 className="text-lg font-semibold text-slate-950">
                    Register permanent patient
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Add a patient identity record before creating an admission.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={labelClass}>
                    Full name
                    <input
                      required
                      value={patientName}
                      onChange={(event) => setPatientName(event.target.value)}
                      className={fieldClass}
                    />
                  </label>
                  <label className={labelClass}>
                    Date of birth
                    <input
                      required
                      type="date"
                      value={patientDob}
                      onChange={(event) => setPatientDob(event.target.value)}
                      className={fieldClass}
                    />
                  </label>
                  <label className={labelClass}>
                    Blood group
                    <select
                      value={patientBloodGroup}
                      onChange={(event) => setPatientBloodGroup(event.target.value)}
                      className={fieldClass}
                    >
                      <option value="">Not specified</option>
                      {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(
                        (group) => (
                          <option key={group} value={group}>
                            {group}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className={labelClass}>
                    Contact
                    <input
                      type="tel"
                      value={patientContact}
                      onChange={(event) => setPatientContact(event.target.value)}
                      className={fieldClass}
                    />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    Allergies
                    <textarea
                      rows={2}
                      value={patientAllergies}
                      onChange={(event) => setPatientAllergies(event.target.value)}
                      className={fieldClass}
                      placeholder="List known allergies, or leave blank"
                    />
                  </label>
                </div>
                <button type="submit" className={`${primaryButtonClass} mt-5`}>
                  Register patient
                </button>
              </form>

              <form
                onSubmit={handleAdmitPatient}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
              >
                <div className="mb-5">
                  <h2 className="text-lg font-semibold text-slate-950">
                    Admit patient
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Assign the patient to an available ward bed and primary doctor.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className={`${labelClass} sm:col-span-2`}>
                    Patient
                    <select
                      required
                      value={selectedPatientId}
                      onChange={(event) => setSelectedPatientId(event.target.value)}
                      className={fieldClass}
                    >
                      <option value="">Select a registered patient</option>
                      {patients.map((patient) => (
                        <option key={patient.id} value={patient.id}>
                          {patient.name} · DOB {formatDate(patient.dob)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    Ward
                    <select
                      required
                      value={admissionWard}
                      onChange={(event) => setAdmissionWard(event.target.value as Ward)}
                      className={fieldClass}
                    >
                      {wards.map((ward) => (
                        <option key={ward} value={ward}>
                          {ward}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    Bed number
                    <input
                      required
                      value={admissionBed}
                      onChange={(event) => setAdmissionBed(event.target.value)}
                      className={fieldClass}
                      placeholder="e.g. A-01"
                    />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    Primary doctor
                    <select
                      required
                      value={admissionDoctor}
                      onChange={(event) => setAdmissionDoctor(event.target.value)}
                      className={fieldClass}
                      disabled={doctors.length === 0}
                    >
                      <option value="">Select a doctor</option>
                      {doctors.map((doctor) => (
                        <option key={doctor.id} value={doctor.id}>
                          {doctor.name} ({doctor.email})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {admitError && (
                  <p className="mt-3 text-sm font-medium text-red-700" role="alert">
                    {admitError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={patients.length === 0 || doctors.length === 0}
                  className={`${primaryButtonClass} mt-5`}
                >
                  Create admission
                </button>
              </form>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6">
                <div>
                  <h2 className="text-lg font-semibold text-slate-950">
                    Active admissions
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {activeAdmissions.length} patient
                    {activeAdmissions.length === 1 ? "" : "s"} currently admitted
                  </p>
                </div>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => {
                    const rows = activeAdmissions.map((admission) => [
                      patientById.get(admission.patient_id)?.name ?? "",
                      admission.ward_no,
                      admission.bed_no,
                      profileById.get(admission.primary_doctor_id)?.name ?? "",
                      admission.admit_date,
                    ]);
                    const csv = [
                      ["Patient", "Ward", "Bed", "Primary doctor", "Admit date"],
                      ...rows,
                    ]
                      .map((row) => row.map(csvCell).join(","))
                      .join("\r\n");
                    const url = URL.createObjectURL(
                      new Blob([csv], { type: "text/csv;charset=utf-8;" }),
                    );
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "medcore-active-admissions.csv";
                    link.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 0);
                  }}
                >
                  Export CSV
                </button>
              </div>
              {activeAdmissions.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">
                  No active admissions.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-[1180px] w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Patient</th>
                        <th className="px-5 py-3 font-semibold">Bed</th>
                        <th className="px-5 py-3 font-semibold">Primary doctor</th>
                        <th className="px-5 py-3 font-semibold">Admitted</th>
                        <th className="px-5 py-3 font-semibold">Transfer</th>
                        <th className="px-5 py-3 font-semibold">Action</th>
                        <th className="px-5 py-3 font-semibold">Emergency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeAdmissions.map((admission) => {
                        const patient = patientById.get(admission.patient_id);
                        const draft = transferDrafts[admission.id] ?? {
                          ward: admission.ward_no,
                          bed: admission.bed_no,
                        };

                        return (
                          <tr key={admission.id} className="align-top">
                            <td className="px-5 py-4">
                              <p className="font-semibold text-slate-900">
                                {patient?.name ?? "Unknown patient"}
                              </p>
                              <p className="mt-1 text-xs text-slate-500">
                                {patient?.blood_group || "Blood group not recorded"}
                                {patient?.allergies
                                  ? ` · Allergies: ${patient.allergies}`
                                  : ""}
                              </p>
                            </td>
                            <td className="px-5 py-4">
                              <span className="font-medium">{admission.ward_no}</span>
                              <span className="ml-1 text-slate-500">{admission.bed_no}</span>
                            </td>
                            <td className="px-5 py-4">
                              <select
                                aria-label={`Reassign primary doctor for ${patient?.name ?? "patient"}`}
                                value={admission.primary_doctor_id}
                                onChange={(event) =>
                                  void handleReassignDoctor(admission, event.target.value)
                                }
                                className="max-w-56 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                              >
                                {doctors.map((doctor) => (
                                  <option key={doctor.id} value={doctor.id}>
                                    {doctor.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                              {formatDate(admission.admit_date)}
                            </td>
                            <td className="px-5 py-4">
                              <div className="flex min-w-[260px] gap-2">
                                <select
                                  aria-label={`Transfer ${patient?.name ?? "patient"} to ward`}
                                  value={draft.ward}
                                  onChange={(event) =>
                                    setTransferDrafts((drafts) => ({
                                      ...drafts,
                                      [admission.id]: {
                                        ...draft,
                                        ward: event.target.value as Ward,
                                      },
                                    }))
                                  }
                                  className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
                                >
                                  {wards.map((ward) => (
                                    <option key={ward} value={ward}>
                                      {ward}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  aria-label={`Transfer ${patient?.name ?? "patient"} to bed`}
                                  value={draft.bed}
                                  onChange={(event) =>
                                    setTransferDrafts((drafts) => ({
                                      ...drafts,
                                      [admission.id]: {
                                        ...draft,
                                        bed: event.target.value,
                                      },
                                    }))
                                  }
                                  className="w-24 rounded-lg border border-slate-300 px-2 py-2 text-sm"
                                />
                                <button
                                  type="button"
                                  className={secondaryButtonClass}
                                  onClick={() => void handleTransfer(admission)}
                                >
                                  Move
                                </button>
                              </div>
                            </td>
                            <td className="px-5 py-4">
                              <button
                                type="button"
                                onClick={() => void handleDischarge(admission)}
                                className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
                              >
                                Discharge
                              </button>
                            </td>
                            <td className="px-5 py-4">
                              <CodeBlueButton
                                admissionId={admission.id}
                                patientName={patient?.name ?? "Unknown patient"}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "map" && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-slate-950">
                  Ward and bed occupancy
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Select an available bed to prefill the admission form.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-emerald-500" /> Available
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-red-500" /> Occupied
                </span>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              {wards.map((ward) => {
                const beds = getBeds(ward);
                const occupied = activeAdmissions.filter(
                  (admission) => admission.ward_no === ward,
                );
                const admissionByBed = new Map(
                  occupied.map((admission) => [admission.bed_no, admission]),
                );

                return (
                  <article
                    key={ward}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <div className="mb-4 flex items-center justify-between">
                      <h3 className="font-semibold text-slate-950">{ward}</h3>
                      <span className="text-xs text-slate-500">
                        {occupied.length}/{beds.length} beds occupied
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {beds.map((bed) => {
                        const admission = admissionByBed.get(bed);
                        const patient = admission
                          ? patientById.get(admission.patient_id)
                          : undefined;

                        return (
                          <button
                            key={bed}
                            type="button"
                            disabled={Boolean(admission)}
                            onClick={() => openBedInAdmissionForm(ward, bed)}
                            title={
                              admission
                                ? `${bed}: ${patient?.name ?? "Occupied"}`
                                : `Select ${bed}`
                            }
                            className={`min-h-16 rounded-lg border px-2 py-2 text-center transition ${
                              admission
                                ? "cursor-not-allowed border-red-200 bg-red-50 text-red-800"
                                : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100"
                            }`}
                          >
                            <span className="block text-xs font-bold">{bed}</span>
                            {admission && (
                              <span className="mt-1 block truncate text-[10px]">
                                {patient?.name ?? "Occupied"}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === "discharged" && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
              <h2 className="text-lg font-semibold text-slate-950">Discharged stays</h2>
              <p className="mt-1 text-sm text-slate-500">
                Review stay charges, related orders, and payment status.
              </p>
            </div>
            {dischargedAdmissions.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500">
                No discharged stays found.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[1000px] w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Patient</th>
                      <th className="px-5 py-3 font-semibold">Stay</th>
                      <th className="px-5 py-3 font-semibold">Itemized total</th>
                      <th className="px-5 py-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dischargedAdmissions.map((admission) => {
                      const patient = patientById.get(admission.patient_id);
                      const days = getStayDays(admission);
                      const wardCharge = days * getWardRate(admission.ward_no);
                      const completedLabCount = labCounts[admission.id] ?? 0;
                      const administeredDoseCount = doseCounts[admission.id] ?? 0;
                      const total =
                        wardCharge +
                        completedLabCount * 500 +
                        administeredDoseCount * 100;

                      return (
                        <tr key={admission.id}>
                          <td className="px-5 py-4">
                            <p className="font-semibold text-slate-900">
                              {patient?.name ?? "Unknown patient"}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              {admission.ward_no} · Bed {admission.bed_no}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                            {formatDate(admission.admit_date)} –{" "}
                            {formatDate(admission.discharge_date)}
                            <p className="mt-1 text-xs text-slate-500">
                              {days} day{days === 1 ? "" : "s"}
                            </p>
                          </td>
                          <td className="px-5 py-4">
                            <p className="font-medium text-slate-900">
                              Ward: {days} × ₹{getWardRate(admission.ward_no).toLocaleString("en-IN")} = ₹
                              {wardCharge.toLocaleString("en-IN")}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              Labs: {completedLabCount} × ₹500 · Doses:{" "}
                              {administeredDoseCount} × ₹100
                            </p>
                            <p className="mt-1 font-semibold text-slate-900">
                              Total: ₹{total.toLocaleString("en-IN")}
                            </p>
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => handleViewBill(admission)}
                                className={secondaryButtonClass}
                              >
                                View Bill
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleBillPaid(admission)}
                                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                                  admission.bill_paid
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {admission.bill_paid ? "Mark as Unpaid" : "Mark as Paid"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === "rosters" && (
          <section className="space-y-6">
            <form
              onSubmit={handleAddRoster}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <div className="mb-5">
                <h2 className="text-lg font-semibold text-slate-950">
                  Assign a nurse roster
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Assign a nurse to a ward and shift for a selected date.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className={labelClass}>
                  Nurse
                  <select
                    required
                    value={rosterNurse}
                    onChange={(event) => setRosterNurse(event.target.value)}
                    disabled={nurses.length === 0}
                    className={fieldClass}
                  >
                    <option value="">Select nurse</option>
                    {nurses.map((nurse) => (
                      <option key={nurse.id} value={nurse.id}>
                        {nurse.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Ward
                  <select
                    value={rosterWard}
                    onChange={(event) => setRosterWard(event.target.value as Ward)}
                    className={fieldClass}
                  >
                    {wards.map((ward) => (
                      <option key={ward} value={ward}>
                        {ward}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Date
                  <input
                    required
                    type="date"
                    value={rosterDate}
                    onChange={(event) => setRosterDate(event.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Shift
                  <select
                    value={rosterShift}
                    onChange={(event) => setRosterShift(event.target.value as Shift)}
                    className={fieldClass}
                  >
                    {shifts.map((shift) => (
                      <option key={shift} value={shift}>
                        {shift}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                type="submit"
                disabled={!rosterNurse}
                className={`${primaryButtonClass} mt-5`}
              >
                Assign roster
              </button>
            </form>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-semibold text-slate-950">Scheduled nurse shifts</h2>
              </div>
              {rosters.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">
                  No nurse rosters found.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[650px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Nurse</th>
                        <th className="px-5 py-3 font-semibold">Ward</th>
                        <th className="px-5 py-3 font-semibold">Date</th>
                        <th className="px-5 py-3 font-semibold">Shift</th>
                        <th className="px-5 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rosters.map((roster) => (
                        <tr key={roster.id}>
                          <td className="px-5 py-4 font-medium">
                            {profileById.get(roster.nurse_id)?.name ?? "Unknown nurse"}
                          </td>
                          <td className="px-5 py-4">{roster.ward_no}</td>
                          <td className="px-5 py-4">{formatDate(roster.shift_date)}</td>
                          <td className="px-5 py-4">{roster.shift}</td>
                          <td className="px-5 py-4 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteRoster(roster)}
                              className="text-sm font-medium text-red-700 hover:text-red-900"
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "staff" && (
          <section className="space-y-6">
            <form
              onSubmit={handleCreateStaff}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
            >
              <div className="mb-5">
                <h2 className="text-lg font-semibold text-slate-950">
                  Create new staff
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Create a confirmed doctor or nurse account securely.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className={labelClass}>
                  Name
                  <input
                    required
                    autoComplete="name"
                    value={staffName}
                    onChange={(event) => setStaffName(event.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Email
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={staffEmail}
                    onChange={(event) => setStaffEmail(event.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Password
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={staffPassword}
                    onChange={(event) => setStaffPassword(event.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Role
                  <select
                    value={staffRole}
                    onChange={(event) => setStaffRole(event.target.value as StaffRole)}
                    className={fieldClass}
                  >
                    <option value="DOCTOR">Doctor</option>
                    <option value="NURSE">Nurse</option>
                  </select>
                </label>
              </div>
              <button
                type="submit"
                disabled={isCreatingStaff}
                className={`${primaryButtonClass} mt-5`}
              >
                {isCreatingStaff ? "Creating account..." : "Create staff account"}
              </button>
            </form>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
                <h2 className="text-lg font-semibold text-slate-950">
                  Staff management
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Manage doctor availability and review staff accounts.
                </p>
              </div>
              {profiles.filter((profile) => profile.role !== "ADMIN").length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">
                  No doctors or nurses found.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {profiles
                    .filter(
                      (profile) =>
                        profile.role === "DOCTOR" || profile.role === "NURSE",
                    )
                    .map((profile) => (
                      <div
                        key={profile.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{profile.name}</p>
                          <p className="mt-1 text-sm text-slate-500">
                            {profile.email} · {profile.role}
                          </p>
                        </div>
                        {profile.role === "DOCTOR" ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleDoctor(profile)}
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                              profile.is_on_leave
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {profile.is_on_leave
                              ? "On Leave · Set on duty"
                              : "On Duty · Set on leave"}
                          </button>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
                            Nurse
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "audit" && (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-950">Security audit log</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Latest {auditLogs.length} recorded administrative and clinical actions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void exportAuditLog()}
                disabled={auditLogs.length === 0 || isExportingAudit}
                className={secondaryButtonClass}
              >
                {isExportingAudit ? "Preparing CSV..." : "Export CSV"}
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-slate-500">
                No audit entries found.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-[850px] w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Time</th>
                      <th className="px-5 py-3 font-semibold">Actor</th>
                      <th className="px-5 py-3 font-semibold">Action</th>
                      <th className="px-5 py-3 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="px-5 py-4">
                          {profileById.get(log.actor_id)?.name ?? log.actor_id}
                        </td>
                        <td className="px-5 py-4 font-medium text-slate-800">
                          {log.action}
                        </td>
                        <td className="max-w-lg break-words px-5 py-4 text-xs text-slate-600">
                          {JSON.stringify(log.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
    {selectedInvoice && (
      <section className="print-invoice" aria-label="Itemized hospital invoice">
        <header className="invoice-header">
          <div>
            <p className="invoice-brand">MedCore HMS</p>
            <h1>Itemized Hospital Invoice</h1>
          </div>
          <div className="invoice-status">
            <p>Admission: {selectedInvoice.admission.id}</p>
            <p>{selectedInvoice.admission.bill_paid ? "PAID" : "UNPAID"}</p>
          </div>
        </header>

        <section className="invoice-patient">
          <h2>Patient and stay</h2>
          <p>
            <strong>Patient:</strong> {selectedInvoice.patient?.name ?? "Unknown patient"}
          </p>
          <p>
            <strong>Ward / bed:</strong> {selectedInvoice.admission.ward_no} /{" "}
            {selectedInvoice.admission.bed_no}
          </p>
          <p>
            <strong>Admitted:</strong> {formatDate(selectedInvoice.admission.admit_date)}
            {" · "}
            <strong>Discharged:</strong>{" "}
            {formatDate(selectedInvoice.admission.discharge_date)}
          </p>
          <p>
            <strong>Billable days:</strong> {selectedInvoice.days}
          </p>
        </section>

        <table className="invoice-table">
          <thead>
            <tr>
              <th>Description</th>
              <th>Quantity</th>
              <th>Rate</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Ward stay — {selectedInvoice.admission.ward_no}</td>
              <td>{selectedInvoice.days} day(s)</td>
              <td>₹{selectedInvoice.wardRate.toLocaleString("en-IN")} / day</td>
              <td>
                ₹
                {(selectedInvoice.days * selectedInvoice.wardRate).toLocaleString(
                  "en-IN",
                )}
              </td>
            </tr>
            {selectedInvoice.labs.map((lab) => (
              <tr key={lab.id}>
                <td>Completed lab order — {lab.test_name}</td>
                <td>1</td>
                <td>₹500</td>
                <td>₹500</td>
              </tr>
            ))}
            {selectedInvoice.doses.map((dose) => (
              <tr key={dose.id}>
                <td>
                  Administered dose — {dose.drug_name} ({dose.dosage})
                </td>
                <td>1</td>
                <td>₹100</td>
                <td>₹100</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={3}>Grand total</th>
              <th>₹{invoiceTotal.toLocaleString("en-IN")}</th>
            </tr>
          </tfoot>
        </table>

        <p className="invoice-note">
          Completed lab orders are charged at ₹500 each. Administered MAR doses are charged
          at ₹100 each.
        </p>
      </section>
    )}
    </>
  );
}
