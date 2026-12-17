"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import CodeBlueButton from "@/components/CodeBlueButton";
import LiveCommandCenter from "@/components/LiveCommandCenter";
import SignOutButton from "@/components/SignOutButton";

const shifts = ["MORNING", "EVENING", "NIGHT"] as const;
type Shift = (typeof shifts)[number];
type ClinicianRole = "DOCTOR" | "NURSE";
type Ward = "Ward-A" | "Ward-B" | "ICU";

type ClinicianTrackerProps = {
  role: ClinicianRole;
};

type Patient = {
  id: string;
  name: string;
  dob: string;
  blood_group: string | null;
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
};

type Profile = {
  id: string;
  name: string;
  role: string;
  is_on_leave: boolean;
};

type NurseRoster = {
  nurse_id: string;
  ward_no: Ward;
  shift_date: string;
  shift: Shift;
};

type CheckupLog = {
  id: string;
  admission_id: string;
  staff_id: string;
  check_date: string;
  shift: Shift;
  bp: string;
  temp_f: number;
  heart_rate: number;
  spo2: number;
  notes: string;
  created_at: string;
};

type Handover = {
  id: string;
  admission_id: string;
  author_id: string;
  shift: Shift;
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  created_at: string;
};

type DiagnosisLog = {
  id: string;
  admission_id: string;
  doctor_id: string;
  diagnosis: string;
  prescription: string;
  is_covering_doctor: boolean;
  created_at: string;
};

type Medication = {
  id: string;
  admission_id: string;
  doctor_id: string;
  drug_name: string;
  dosage: string;
  schedule: string;
  status: "PENDING" | "GIVEN" | "SKIPPED";
  administered_by: string | null;
  administered_at: string | null;
};

type LabOrder = {
  id: string;
  admission_id: string;
  doctor_id: string;
  test_name: string;
  status: "PENDING" | "COMPLETED";
  result_summary: string | null;
  created_at: string;
  completed_at: string | null;
};

type PatientHistory = {
  admissions: Admission[];
  checkups: CheckupLog[];
  diagnoses: DiagnosisLog[];
  medications: Medication[];
  labs: LabOrder[];
};

type DischargeSummary = {
  admission: Admission;
  patient: Patient | undefined;
  checkups: CheckupLog[];
  diagnoses: DiagnosisLog[];
  medications: Medication[];
  labs: LabOrder[];
};

type CheckupDraft = {
  shift: Shift;
  bp: string;
  temp_f: string;
  heart_rate: string;
  spo2: string;
  notes: string;
};

type TrackerPatient = {
  admission: Admission;
  patient: Patient;
  primaryDoctor: Profile | undefined;
  isAssigned: boolean;
  latestVitals: CheckupLog | undefined;
  loggedShifts: Set<Shift>;
  isCritical: boolean;
};

const emptyDraft: CheckupDraft = {
  shift: "MORNING",
  bp: "",
  temp_f: "",
  heart_rate: "",
  spo2: "",
  notes: "",
};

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

function localDateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value: string) {
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function isCriticalVitals(vitals: CheckupLog | undefined) {
  return Boolean(vitals && (Number(vitals.temp_f) > 101 || Number(vitals.spo2) < 94));
}

function VitalsTrendChart({ logs }: { logs: CheckupLog[] }) {
  const chartLogs = logs.slice(0, 20).reverse();
  if (chartLogs.length === 0) {
    return (
      <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        No checkup readings are available to chart.
      </p>
    );
  }

  const temperatures = chartLogs.map((log) => Number(log.temp_f));
  const minimumTemperature = Math.min(...temperatures) - 1;
  const temperatureRange = Math.max(
    2,
    Math.max(...temperatures) - minimumTemperature,
  );
  const x = (index: number) =>
    chartLogs.length === 1 ? 300 : 40 + (520 * index) / (chartLogs.length - 1);
  const temperatureY = (value: number) =>
    155 - ((value - minimumTemperature) / temperatureRange) * 120;
  const oxygenY = (value: number) => 155 - ((value - 70) / 30) * 120;
  const temperaturePoints = chartLogs
    .map((log, index) => `${x(index)},${temperatureY(Number(log.temp_f))}`)
    .join(" ");
  const oxygenPoints = chartLogs
    .map((log, index) => `${x(index)},${oxygenY(Number(log.spo2))}`)
    .join(" ");

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 text-xs font-medium text-slate-600">
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-cyan-700" />
          Temperature (°F)
        </span>
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
          SpO₂ (%)
        </span>
      </div>
      <svg
        role="img"
        aria-label="Temperature and oxygen saturation trend for recent checkups"
        viewBox="0 0 600 190"
        className="h-48 w-full rounded-xl bg-slate-50"
      >
        {[35, 75, 115, 155].map((lineY) => (
          <line
            key={lineY}
            x1="40"
            x2="560"
            y1={lineY}
            y2={lineY}
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        ))}
        <polyline
          points={temperaturePoints}
          fill="none"
          stroke="#0e7490"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <polyline
          points={oxygenPoints}
          fill="none"
          stroke="#e11d48"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {chartLogs.map((log, index) => (
          <g key={log.id}>
            <circle
              cx={x(index)}
              cy={temperatureY(Number(log.temp_f))}
              r="4"
              fill="#0e7490"
            />
            <circle
              cx={x(index)}
              cy={oxygenY(Number(log.spo2))}
              r="4"
              fill="#e11d48"
            />
          </g>
        ))}
        <text x="40" y="180" fill="#64748b" fontSize="10">
          {chartLogs[0].check_date}
        </text>
        <text x="560" y="180" fill="#64748b" fontSize="10" textAnchor="end">
          {chartLogs[chartLogs.length - 1].check_date}
        </text>
      </svg>
    </div>
  );
}

export default function ClinicianTracker({ role }: ClinicianTrackerProps) {
  const [selectedDate, setSelectedDate] = useState("");
  const [userId, setUserId] = useState("");
  const [staffProfile, setStaffProfile] = useState<Profile | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [rosters, setRosters] = useState<NurseRoster[]>([]);
  const [checkups, setCheckups] = useState<CheckupLog[]>([]);
  const [handovers, setHandovers] = useState<Handover[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedAdmission, setSelectedAdmission] = useState<Admission | null>(null);
  const [draft, setDraft] = useState<CheckupDraft>(emptyDraft);
  const [isSavingCheckup, setIsSavingCheckup] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [historyAdmission, setHistoryAdmission] = useState<Admission | null>(null);
  const [historyTab, setHistoryTab] = useState<"history" | "medications" | "labs">(
    "history",
  );
  const [historyData, setHistoryData] = useState<PatientHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [diagnosisText, setDiagnosisText] = useState("");
  const [prescriptionText, setPrescriptionText] = useState("");
  const [isSavingDiagnosis, setIsSavingDiagnosis] = useState(false);
  const [medicationDraft, setMedicationDraft] = useState({
    drug_name: "",
    dosage: "",
    schedule: "",
  });
  const [isSavingMedication, setIsSavingMedication] = useState(false);
  const [labTestName, setLabTestName] = useState("");
  const [labResultsDrafts, setLabResultsDrafts] = useState<Record<string, string>>({});
  const [isSavingLab, setIsSavingLab] = useState(false);
  const [printSummary, setPrintSummary] = useState<DischargeSummary | null>(null);
  const [activePanel, setActivePanel] = useState<"tracker" | "handovers">("tracker");
  const [handoverAdmissionId, setHandoverAdmissionId] = useState("");
  const [handoverShift, setHandoverShift] = useState<Shift>("MORNING");
  const [handoverDraft, setHandoverDraft] = useState({
    situation: "",
    background: "",
    assessment: "",
    recommendation: "",
  });
  const [isSavingHandover, setIsSavingHandover] = useState(false);

  useEffect(() => {
    if (!selectedDate) {
      const dateTimer = window.setTimeout(
        () => setSelectedDate(localDateValue(new Date())),
        0,
      );
      return () => window.clearTimeout(dateTimer);
    }

    let isCurrent = true;

    async function loadTracker() {
      setIsLoading(true);
      setLoadError("");

      try {
        const supabase = createClient();
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError && authError.name !== "AuthSessionMissingError") {
          throw authError;
        }
        if (!user) {
          throw new Error("Your session has expired. Please sign in again.");
        }

        const [profileResult, profilesResult, admissionsResult, rostersResult] =
          await Promise.all([
            supabase
              .from("profiles")
              .select("*")
              .eq("id", user.id)
              .maybeSingle(),
            supabase.from("profiles").select("*"),
            supabase
              .from("admissions")
              .select("*")
              .eq("status", "ADMITTED"),
            role === "NURSE"
              ? supabase
                  .from("nurse_rosters")
                  .select("nurse_id,ward_no,shift_date,shift")
                  .eq("nurse_id", user.id)
                  .eq("shift_date", selectedDate)
              : Promise.resolve({ data: [], error: null }),
          ]);

        const baseError =
          profileResult.error ??
          profilesResult.error ??
          admissionsResult.error ??
          rostersResult.error;
        if (baseError) throw baseError;
        if (!profileResult.data) {
          throw new Error("Your staff profile could not be found.");
        }
        if (profileResult.data.role !== role) {
          throw new Error("You do not have access to this clinician portal.");
        }
        if (!isCurrent) return;

        const admissionRows = admissionsResult.data ?? [];
        const admissionIds = admissionRows.map((admission) => admission.id);
        const patientIds = [...new Set(admissionRows.map((admission) => admission.patient_id))];

        const [patientsResult, checkupsResult, handoversResult] = await Promise.all([
          patientIds.length > 0
            ? supabase.from("patients").select("*").in("id", patientIds)
            : Promise.resolve({ data: [], error: null }),
          admissionIds.length > 0
            ? supabase
                .from("checkup_logs")
                .select("*")
                .in("admission_id", admissionIds)
                .lte("check_date", selectedDate)
                .order("check_date", { ascending: false })
                .order("created_at", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
          admissionIds.length > 0
            ? supabase
                .from("sbar_handovers")
                .select("*")
                .in("admission_id", admissionIds)
                .order("created_at", { ascending: false })
            : Promise.resolve({ data: [], error: null }),
        ]);

        const detailError =
          patientsResult.error ?? checkupsResult.error ?? handoversResult.error;
        if (detailError) throw detailError;
        if (!isCurrent) return;

        setUserId(user.id);
        setStaffProfile(profileResult.data);
        setProfiles(profilesResult.data ?? []);
        setAdmissions(admissionRows);
        setPatients(patientsResult.data ?? []);
        setRosters(rostersResult.data ?? []);
        setCheckups(checkupsResult.data ?? []);
        setHandovers(handoversResult.data ?? []);
      } catch (error) {
        if (isCurrent) setLoadError(getErrorMessage(error));
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    void loadTracker();
    return () => {
      isCurrent = false;
    };
  }, [role, selectedDate, refreshKey]);

  useEffect(() => {
    if (!selectedAdmission && !historyAdmission) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedAdmission(null);
        setHistoryAdmission(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [historyAdmission, selectedAdmission]);

  useEffect(() => {
    if (!historyAdmission) return;

    const selectedHistoryAdmission = historyAdmission;
    let isCurrent = true;

    async function loadPatientHistory() {
      setHistoryLoading(true);
      setHistoryError("");
      setHistoryData(null);

      try {
        const supabase = createClient();
        const { data: admissionRows, error: admissionsError } = await supabase
          .from("admissions")
          .select("*")
          .eq("patient_id", selectedHistoryAdmission.patient_id)
          .order("admit_date", { ascending: false });
        if (admissionsError) throw admissionsError;

        const relatedAdmissions = admissionRows ?? [];
        const admissionIds = relatedAdmissions.map((admission) => admission.id);
        const [checkupsResult, diagnosesResult, medicationsResult, labsResult] =
          admissionIds.length > 0
            ? await Promise.all([
                supabase
                  .from("checkup_logs")
                  .select("*")
                  .in("admission_id", admissionIds)
                  .order("check_date", { ascending: false })
                  .order("created_at", { ascending: false }),
                supabase
                  .from("diagnosis_logs")
                  .select("*")
                  .in("admission_id", admissionIds)
                  .order("created_at", { ascending: false }),
                supabase
                  .from("medications")
                  .select("*")
                  .in("admission_id", admissionIds),
                supabase
                  .from("lab_orders")
                  .select("*")
                  .in("admission_id", admissionIds)
                  .order("created_at", { ascending: false }),
              ])
            : [
                { data: [], error: null },
                { data: [], error: null },
                { data: [], error: null },
                { data: [], error: null },
              ];

        const queryError =
          checkupsResult.error ??
          diagnosesResult.error ??
          medicationsResult.error ??
          labsResult.error;
        if (queryError) throw queryError;
        if (!isCurrent) return;

        setHistoryData({
          admissions: relatedAdmissions,
          checkups: checkupsResult.data ?? [],
          diagnoses: diagnosesResult.data ?? [],
          medications: medicationsResult.data ?? [],
          labs: labsResult.data ?? [],
        });
      } catch (error) {
        if (isCurrent) setHistoryError(getErrorMessage(error));
      } finally {
        if (isCurrent) setHistoryLoading(false);
      }
    }

    void loadPatientHistory();
    return () => {
      isCurrent = false;
    };
  }, [historyAdmission, historyRefreshKey]);

  useEffect(() => {
    if (!printSummary) return;

    const printTimer = window.setTimeout(() => window.print(), 100);
    return () => window.clearTimeout(printTimer);
  }, [printSummary]);

  const patientById = useMemo(
    () => new Map(patients.map((patient) => [patient.id, patient])),
    [patients],
  );
  const profileById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile])),
    [profiles],
  );
  const rosteredWards = useMemo(
    () => new Set(rosters.map((roster) => roster.ward_no)),
    [rosters],
  );
  const logsByAdmission = useMemo(() => {
    const shiftsByAdmission = new Map<string, Set<Shift>>();
    const latestByAdmission = new Map<string, CheckupLog>();

    for (const log of checkups) {
      if (log.check_date === selectedDate) {
        const shiftsForPatient = shiftsByAdmission.get(log.admission_id) ?? new Set<Shift>();
        shiftsForPatient.add(log.shift);
        shiftsByAdmission.set(log.admission_id, shiftsForPatient);
      }

      if (!latestByAdmission.has(log.admission_id)) {
        latestByAdmission.set(log.admission_id, log);
      }
    }

    return { shiftsByAdmission, latestByAdmission };
  }, [checkups, selectedDate]);
  const trackerPatients = useMemo(() => {
    const rows: TrackerPatient[] = [];

    for (const admission of admissions) {
      const patient = patientById.get(admission.patient_id);
      if (!patient) continue;

      const isAssigned =
        role === "DOCTOR"
          ? admission.primary_doctor_id === userId
          : rosteredWards.has(admission.ward_no);
      const latestVitals = logsByAdmission.latestByAdmission.get(admission.id);

      rows.push({
        admission,
        patient,
        primaryDoctor: profileById.get(admission.primary_doctor_id),
        isAssigned,
        latestVitals,
        loggedShifts: logsByAdmission.shiftsByAdmission.get(admission.id) ?? new Set(),
        isCritical: isCriticalVitals(latestVitals),
      });
    }

    return rows.sort((a, b) => {
      if (a.isAssigned !== b.isAssigned) return a.isAssigned ? -1 : 1;
      if (a.isCritical !== b.isCritical) return a.isCritical ? -1 : 1;
      return a.patient.name.localeCompare(b.patient.name);
    });
  }, [admissions, logsByAdmission, patientById, profileById, role, rosteredWards, userId]);
  const criticalPatients = trackerPatients.filter((row) => row.isCritical);
  const searchResults = useMemo(() => {
    const search = searchTerm.trim().toLocaleLowerCase();
    if (!search) return [];

    return trackerPatients.filter((row) => {
      const searchableText = [
        row.patient.name,
        row.admission.ward_no,
        row.admission.bed_no,
        row.primaryDoctor?.name ?? "",
      ]
        .join(" ")
        .toLocaleLowerCase();
      return searchableText.includes(search);
    });
  }, [searchTerm, trackerPatients]);
  const historyPatient = historyAdmission
    ? patientById.get(historyAdmission.patient_id)
    : undefined;
  const isCoveringDoctor =
    role === "DOCTOR" &&
    historyAdmission !== null &&
    historyAdmission.primary_doctor_id !== userId;

  function moveDate(days: number) {
    if (!selectedDate) return;
    const date = new Date(`${selectedDate}T12:00:00`);
    date.setDate(date.getDate() + days);
    setSelectedDate(localDateValue(date));
  }

  async function handleToggleAvailability() {
    if (role !== "DOCTOR" || !staffProfile || !userId) return;

    const nextOnLeave = !staffProfile.is_on_leave;
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({ is_on_leave: nextOnLeave })
        .eq("id", userId);
      if (error) throw error;

      setStaffProfile({ ...staffProfile, is_on_leave: nextOnLeave });
      setProfiles((items) =>
        items.map((profile) =>
          profile.id === userId ? { ...profile, is_on_leave: nextOnLeave } : profile,
        ),
      );

      const { error: auditError } = await supabase.from("audit_logs").insert({
        actor_id: userId,
        action: "DOCTOR_AVAILABILITY_UPDATED",
        details: { doctor_id: userId, is_on_leave: nextOnLeave },
      });
      setRefreshKey((key) => key + 1);
      if (auditError) {
        setActionError(
          `Availability updated, but audit logging failed: ${auditError.message}`,
        );
        return;
      }

      setActionNotice(
        `Availability set to ${nextOnLeave ? "On Leave" : "On Duty"}.`,
      );
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }

  function openCheckupModal(admission: Admission) {
    setActionError("");
    setActionNotice("");
    setDraft(emptyDraft);
    setSelectedAdmission(admission);
  }

  async function handleSaveCheckup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAdmission || !userId) return;

    setIsSavingCheckup(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { error } = await supabase.from("checkup_logs").insert({
        admission_id: selectedAdmission.id,
        staff_id: userId,
        check_date: selectedDate,
        shift: draft.shift,
        bp: draft.bp.trim(),
        temp_f: Number(draft.temp_f),
        heart_rate: Number(draft.heart_rate),
        spo2: Number(draft.spo2),
        notes: draft.notes.trim(),
      });
      if (error) throw error;

      const { error: auditError } = await supabase.from("audit_logs").insert({
        actor_id: userId,
        action: "CHECKUP_LOGGED",
        details: {
          admission_id: selectedAdmission.id,
          check_date: selectedDate,
          shift: draft.shift,
        },
      });

      setSelectedAdmission(null);
      setRefreshKey((key) => key + 1);
      if (auditError) {
        setActionError(`Checkup saved, but audit logging failed: ${auditError.message}`);
        return;
      }

      setActionNotice("Checkup recorded.");
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingCheckup(false);
    }
  }

  async function writeHistoryAudit(
    supabase: ReturnType<typeof createClient>,
    action: string,
    details: Record<string, unknown>,
  ) {
    try {
      const { error } = await supabase.from("audit_logs").insert({
        actor_id: userId,
        action,
        details,
      });
      return error?.message ?? null;
    } catch (error) {
      return getErrorMessage(error);
    }
  }

  function openHistoryDrawer(admission: Admission) {
    setHistoryTab("history");
    setHistoryError("");
    setHistoryAdmission(admission);
    setHistoryRefreshKey((key) => key + 1);
  }

  async function handleAddDiagnosis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role !== "DOCTOR" || !historyAdmission || !userId) return;

    setIsSavingDiagnosis(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { error } = await supabase.from("diagnosis_logs").insert({
        admission_id: historyAdmission.id,
        doctor_id: userId,
        diagnosis: diagnosisText.trim(),
        prescription: prescriptionText.trim(),
        is_covering_doctor: isCoveringDoctor,
      });
      if (error) throw error;

      const auditError = await writeHistoryAudit(supabase, "DIAGNOSIS_RECORDED", {
        admission_id: historyAdmission.id,
        is_covering_doctor: isCoveringDoctor,
      });
      setDiagnosisText("");
      setPrescriptionText("");
      setHistoryRefreshKey((key) => key + 1);

      if (auditError) {
        setActionError(`Diagnosis saved, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Diagnosis and prescription recorded.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingDiagnosis(false);
    }
  }

  async function handleAddMedication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role !== "DOCTOR" || !historyAdmission || !userId) return;

    setIsSavingMedication(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { error } = await supabase.from("medications").insert({
        admission_id: historyAdmission.id,
        doctor_id: userId,
        drug_name: medicationDraft.drug_name.trim(),
        dosage: medicationDraft.dosage.trim(),
        schedule: medicationDraft.schedule.trim(),
        status: "PENDING",
      });
      if (error) throw error;

      const auditError = await writeHistoryAudit(supabase, "MEDICATION_ORDERED", {
        admission_id: historyAdmission.id,
        drug_name: medicationDraft.drug_name.trim(),
        dosage: medicationDraft.dosage.trim(),
      });
      setMedicationDraft({ drug_name: "", dosage: "", schedule: "" });
      setHistoryRefreshKey((key) => key + 1);

      if (auditError) {
        setActionError(`Medication ordered, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Medication order added to the MAR.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingMedication(false);
    }
  }

  async function handleAdministerMedication(
    medication: Medication,
    status: "GIVEN" | "SKIPPED",
  ) {
    if (role !== "NURSE" || !userId) return;

    setIsSavingMedication(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("medications")
        .update({
          status,
          administered_by: userId,
          administered_at: new Date().toISOString(),
        })
        .eq("id", medication.id)
        .eq("status", "PENDING")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error(
          "This medication was already updated. Refresh the MAR and try again.",
        );
      }

      const auditError = await writeHistoryAudit(supabase, "MEDICATION_DOSE_RECORDED", {
        admission_id: medication.admission_id,
        medication_id: medication.id,
        status,
      });
      setHistoryRefreshKey((key) => key + 1);

      if (auditError) {
        setActionError(`Dose updated, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice(`Medication marked ${status.toLowerCase()}.`);
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingMedication(false);
    }
  }

  async function handleAddLabOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (role !== "DOCTOR" || !historyAdmission || !userId) return;

    setIsSavingLab(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { error } = await supabase.from("lab_orders").insert({
        admission_id: historyAdmission.id,
        doctor_id: userId,
        test_name: labTestName.trim(),
        status: "PENDING",
      });
      if (error) throw error;

      const auditError = await writeHistoryAudit(supabase, "LAB_ORDERED", {
        admission_id: historyAdmission.id,
        test_name: labTestName.trim(),
      });
      setLabTestName("");
      setHistoryRefreshKey((key) => key + 1);

      if (auditError) {
        setActionError(`Lab order saved, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Lab order created.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingLab(false);
    }
  }

  async function handleCompleteLabOrder(lab: LabOrder) {
    if (!userId) return;
    const resultSummary = (labResultsDrafts[lab.id] ?? "").trim();
    if (!resultSummary) {
      setActionError("Enter a result summary before completing this lab order.");
      return;
    }

    setIsSavingLab(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("lab_orders")
        .update({
          status: "COMPLETED",
          result_summary: resultSummary,
          completed_at: new Date().toISOString(),
        })
        .eq("id", lab.id)
        .eq("status", "PENDING")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error(
          "This lab order was already updated. Refresh the lab list and try again.",
        );
      }

      const auditError = await writeHistoryAudit(supabase, "LAB_RESULT_COMPLETED", {
        admission_id: lab.admission_id,
        lab_order_id: lab.id,
      });
      setLabResultsDrafts((drafts) => ({ ...drafts, [lab.id]: "" }));
      setHistoryRefreshKey((key) => key + 1);

      if (auditError) {
        setActionError(`Lab completed, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Lab result recorded and order completed.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingLab(false);
    }
  }

  function handlePrintDischargeSummary(admission: Admission) {
    if (!historyData) return;

    setPrintSummary({
      admission,
      patient: patientById.get(admission.patient_id),
      checkups: historyData.checkups.filter((log) => log.admission_id === admission.id),
      diagnoses: historyData.diagnoses.filter(
        (log) => log.admission_id === admission.id,
      ),
      medications: historyData.medications.filter(
        (medication) => medication.admission_id === admission.id,
      ),
      labs: historyData.labs.filter((lab) => lab.admission_id === admission.id),
    });
  }

  async function handlePostHandover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !handoverAdmissionId) return;

    setIsSavingHandover(true);
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("sbar_handovers")
        .insert({
          admission_id: handoverAdmissionId,
          author_id: userId,
          shift: handoverShift,
          situation: handoverDraft.situation.trim(),
          background: handoverDraft.background.trim(),
          assessment: handoverDraft.assessment.trim(),
          recommendation: handoverDraft.recommendation.trim(),
        })
        .select("id")
        .single();
      if (error) throw error;

      const auditError = await writeHistoryAudit(supabase, "SBAR_HANDOVER_POSTED", {
        handover_id: data.id,
        admission_id: handoverAdmissionId,
        shift: handoverShift,
      });
      setHandoverDraft({
        situation: "",
        background: "",
        assessment: "",
        recommendation: "",
      });
      setRefreshKey((key) => key + 1);
      if (auditError) {
        setActionError(`Handover posted, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Shift handover posted.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsSavingHandover(false);
    }
  }

  async function handleAcknowledgeHandover(handover: Handover) {
    if (!userId || handover.acknowledged_by) return;
    setActionError("");
    setActionNotice("");

    try {
      const supabase = createClient();
      const acknowledgedAt = new Date().toISOString();
      const { data, error } = await supabase
        .from("sbar_handovers")
        .update({
          acknowledged_by: userId,
          acknowledged_at: acknowledgedAt,
        })
        .eq("id", handover.id)
        .is("acknowledged_by", null)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error("This handover was already acknowledged. Refresh the board.");
      }

      const auditError = await writeHistoryAudit(supabase, "SBAR_HANDOVER_ACKNOWLEDGED", {
        handover_id: handover.id,
        admission_id: handover.admission_id,
      });
      setRefreshKey((key) => key + 1);
      if (auditError) {
        setActionError(`Handover acknowledged, but audit logging failed: ${auditError}`);
      } else {
        setActionNotice("Handover acknowledged.");
      }
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }

  const displayName = staffProfile?.name || (role === "DOCTOR" ? "Doctor" : "Nurse");

  return (
    <>
    <LiveCommandCenter role={role} />
    <main className="clinician-app min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-800 text-lg font-bold text-white">
              M
            </div>
            <div>
              <p className="text-sm font-bold tracking-wide text-slate-950">
                MedCore HMS
              </p>
              <p className="text-xs text-slate-500">
                {role === "DOCTOR" ? "Doctor portal" : "Nurse portal"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-slate-700">{displayName}</span>
            {role === "DOCTOR" && staffProfile && (
              <button
                type="button"
                onClick={() => void handleToggleAvailability()}
                className={`rounded-full px-3 py-2 text-xs font-semibold transition ${
                  staffProfile.is_on_leave
                    ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                    : "bg-emerald-100 text-emerald-900 hover:bg-emerald-200"
                }`}
              >
                {staffProfile.is_on_leave ? "On Leave · Return to duty" : "On Duty · Set on leave"}
              </button>
            )}
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-cyan-800">
              Clinical tracker
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">
              {role === "DOCTOR" ? "Patient rounds" : "Ward checkups"}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {selectedDate ? formatDate(selectedDate) : "Loading date..."}
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            <button
              type="button"
              onClick={() => moveDate(-1)}
              disabled={!selectedDate}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              ‹ Prev Day
            </button>
            <input
              aria-label="Select tracker date"
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
            <button
              type="button"
              onClick={() => moveDate(1)}
              disabled={!selectedDate}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Next Day ›
            </button>
          </div>
        </div>

        {role === "DOCTOR" && staffProfile?.is_on_leave && (
          <div
            role="status"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            You are marked On Leave. Your assigned patients are flagged as needing
            coverage.
          </div>
        )}

        {criticalPatients.length > 0 && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-red-900"
          >
            <span className="mt-0.5 h-3 w-3 animate-pulse rounded-full bg-red-600" />
            <div>
              <p className="font-bold">
                CRITICAL · {criticalPatients.length} patient
                {criticalPatients.length === 1 ? "" : "s"} require attention
              </p>
              <p className="mt-1 text-sm">
                {criticalPatients
                  .map((row) => row.patient.name)
                  .join(", ")}
              </p>
            </div>
          </div>
        )}

        {actionError && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {actionError}
          </p>
        )}
        {actionNotice && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {actionNotice}
          </p>
        )}
        {loadError && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            Unable to load the patient tracker: {loadError}
          </p>
        )}

        <nav
          aria-label="Clinical workspace"
          className="mb-5 flex gap-2 overflow-x-auto border-b border-slate-200"
        >
          {[
            { id: "tracker", label: "Patient Tracker" },
            { id: "handovers", label: "SBAR Shift Handovers" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActivePanel(tab.id as "tracker" | "handovers")}
              aria-current={activePanel === tab.id ? "page" : undefined}
              className={`-mb-px shrink-0 border-b-2 px-4 py-3 text-sm font-medium ${
                activePanel === tab.id
                  ? "border-cyan-800 text-cyan-900"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activePanel === "tracker" ? (
          <>
        <div className="relative mb-5">
          <label
            htmlFor="patient-history-search"
            className="mb-2 block text-sm font-medium text-slate-700"
          >
            Search admitted patients
          </label>
          <input
            id="patient-history-search"
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search by patient, ward, bed, or doctor"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10"
          />
          {searchTerm.trim() && (
            <div className="absolute z-20 mt-2 max-h-80 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
              {searchResults.length === 0 ? (
                <p className="px-4 py-3 text-sm text-slate-500">
                  {isLoading ? "Searching..." : "No admitted patients match this search."}
                </p>
              ) : (
                searchResults.slice(0, 10).map((row) => (
                  <button
                    key={row.admission.id}
                    type="button"
                    onClick={() => {
                      setSearchTerm("");
                      openHistoryDrawer(row.admission);
                    }}
                    className="flex w-full items-center justify-between gap-4 border-b border-slate-100 px-4 py-3 text-left last:border-0 hover:bg-cyan-50"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-slate-900">
                        {row.patient.name}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {row.admission.ward_no} · Bed {row.admission.bed_no}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-cyan-800">
                      Open history
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-950">
                Admitted patients
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Sorted by assignment, latest critical vitals, then patient name.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
              {trackerPatients.length} admitted
            </span>
          </div>

          {isLoading ? (
            <p role="status" className="px-6 py-10 text-center text-sm text-slate-500">
              Loading admitted patients...
            </p>
          ) : trackerPatients.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-slate-500">
              No admitted patients found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Patient</th>
                    <th className="px-5 py-3 font-semibold">Ward / Bed</th>
                    <th className="px-5 py-3 font-semibold">Primary doctor</th>
                    <th className="px-4 py-3 text-center font-semibold">Morning</th>
                    <th className="px-4 py-3 text-center font-semibold">Evening</th>
                    <th className="px-4 py-3 text-center font-semibold">Night</th>
                    <th className="px-5 py-3 text-right font-semibold">Checkup</th>
                    <th className="px-5 py-3 text-right font-semibold">History</th>
                    <th className="px-5 py-3 text-right font-semibold">Emergency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trackerPatients.map((row) => (
                    <tr key={row.admission.id} className="align-middle">
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-950">
                            {row.patient.name}
                          </span>
                          {row.isCritical && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-1 text-[10px] font-bold tracking-wide text-red-800">
                              <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />
                              CRITICAL
                            </span>
                          )}
                          {role === "DOCTOR" &&
                            row.primaryDoctor?.is_on_leave && (
                              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-900">
                                Needs Coverage
                              </span>
                            )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {row.latestVitals
                            ? `Temp ${Number(row.latestVitals.temp_f).toFixed(1)}°F · SpO₂ ${row.latestVitals.spo2}%`
                            : "No vitals recorded"}
                          {row.patient.allergies
                            ? ` · Allergies: ${row.patient.allergies}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <span className="font-medium">{row.admission.ward_no}</span>
                        <span className="ml-1 text-slate-500">{row.admission.bed_no}</span>
                      </td>
                      <td className="px-5 py-4 text-slate-700">
                        {row.primaryDoctor?.name ?? "Unassigned"}
                      </td>
                      {shifts.map((shift) => {
                        const isLogged = row.loggedShifts.has(shift);
                        return (
                          <td key={shift} className="px-4 py-4 text-center">
                            <span
                              aria-label={`${shift}: ${isLogged ? "logged" : "not logged"}`}
                              title={`${shift}: ${isLogged ? "checkup logged" : "checkup missed"}`}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${
                                isLogged
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {isLogged ? "✓" : "×"}
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => openCheckupModal(row.admission)}
                          className="rounded-lg bg-cyan-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-cyan-900"
                        >
                          Log Checkup
                        </button>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => openHistoryDrawer(row.admission)}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                        >
                          History
                        </button>
                      </td>
                      <td className="px-5 py-4">
                        <CodeBlueButton
                          admissionId={row.admission.id}
                          patientName={row.patient.name}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
          </>
        ) : (
          <section className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <p className="text-sm font-semibold uppercase tracking-[0.14em] text-cyan-800">
                  Situation · Background · Assessment · Recommendation
                </p>
                <h2 className="mt-1 text-xl font-semibold text-slate-950">
                  Post shift handover
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Share a concise briefing for an admitted patient.
                </p>
              </div>
              <form onSubmit={handlePostHandover} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Patient
                    <select
                      required
                      value={handoverAdmissionId}
                      onChange={(event) => setHandoverAdmissionId(event.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
                    >
                      <option value="">Select an admitted patient</option>
                      {admissions.map((admission) => (
                        <option key={admission.id} value={admission.id}>
                          {patientById.get(admission.patient_id)?.name ?? "Patient"} ·{" "}
                          {admission.ward_no} {admission.bed_no}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Shift
                    <select
                      value={handoverShift}
                      onChange={(event) =>
                        setHandoverShift(event.target.value as Shift)
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
                    >
                      {shifts.map((shift) => (
                        <option key={shift} value={shift}>
                          {shift}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {(
                  [
                    ["situation", "Situation"],
                    ["background", "Background"],
                    ["assessment", "Assessment"],
                    ["recommendation", "Recommendation"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="block text-sm font-medium text-slate-700"
                  >
                    {label}
                    <textarea
                      required
                      rows={2}
                      value={handoverDraft[key]}
                      onChange={(event) =>
                        setHandoverDraft((draft) => ({
                          ...draft,
                          [key]: event.target.value,
                        }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                    />
                  </label>
                ))}
                <button
                  type="submit"
                  disabled={isSavingHandover || admissions.length === 0}
                  className="rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSavingHandover ? "Posting..." : "Post handover"}
                </button>
              </form>
            </div>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
                <h2 className="text-lg font-semibold text-slate-950">
                  Recent handovers
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Acknowledge briefings once reviewed.
                </p>
              </div>
              {handovers.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-slate-500">
                  No handovers are available for the current admissions.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {handovers.map((handover) => {
                    const admission = admissions.find(
                      (item) => item.id === handover.admission_id,
                    );
                    const patient = admission
                      ? patientById.get(admission.patient_id)
                      : undefined;
                    return (
                      <article key={handover.id} className="p-5 sm:p-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="font-semibold text-slate-950">
                              {patient?.name ?? "Patient"} · {admission?.ward_no}{" "}
                              {admission?.bed_no}
                            </h3>
                            <p className="mt-1 text-xs text-slate-500">
                              {handover.shift} · {profiles.find(
                                (profile) => profile.id === handover.author_id,
                              )?.name ?? "Clinical staff"} ·{" "}
                              {new Date(handover.created_at).toLocaleString()}
                            </p>
                          </div>
                          {handover.acknowledged_by ? (
                            <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                              Acknowledged by{" "}
                              {profiles.find(
                                (profile) => profile.id === handover.acknowledged_by,
                              )?.name ?? "Clinical staff"}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleAcknowledgeHandover(handover)}
                              className="rounded-lg border border-cyan-800 px-3 py-2 text-xs font-semibold text-cyan-900 hover:bg-cyan-50"
                            >
                              Acknowledge Handover
                            </button>
                          )}
                        </div>
                        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                          {(
                            [
                              ["Situation", handover.situation],
                              ["Background", handover.background],
                              ["Assessment", handover.assessment],
                              ["Recommendation", handover.recommendation],
                            ] as const
                          ).map(([label, text]) => (
                            <div
                              key={label}
                              className="rounded-xl bg-slate-50 p-3"
                            >
                              <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">
                                {label}
                              </dt>
                              <dd className="mt-1 whitespace-pre-wrap text-sm text-slate-800">
                                {text}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </section>
        )}
      </div>

      {selectedAdmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkup-modal-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan-800">
                  {selectedAdmission.ward_no} · Bed {selectedAdmission.bed_no}
                </p>
                <h2
                  id="checkup-modal-title"
                  className="mt-1 text-xl font-semibold text-slate-950"
                >
                  Log Checkup
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {patientById.get(selectedAdmission.patient_id)?.name}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close checkup form"
                onClick={() => setSelectedAdmission(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSaveCheckup} className="space-y-4 px-6 py-5">
              <label className="block text-sm font-medium text-slate-700">
                Shift
                <select
                  required
                  value={draft.shift}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      shift: event.target.value as Shift,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                >
                  {shifts.map((shift) => (
                    <option key={shift} value={shift}>
                      {shift}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Blood pressure
                  <input
                    required
                    value={draft.bp}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, bp: event.target.value }))
                    }
                    placeholder="e.g. 120/80"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Temperature (°F)
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="70"
                    max="115"
                    value={draft.temp_f}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        temp_f: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Heart rate (bpm)
                  <input
                    required
                    type="number"
                    step="1"
                    min="0"
                    max="300"
                    value={draft.heart_rate}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        heart_rate: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  SpO₂ (%)
                  <input
                    required
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    value={draft.spo2}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        spo2: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                  />
                </label>
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Notes
                <textarea
                  rows={3}
                  value={draft.notes}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, notes: event.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                />
              </label>

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setSelectedAdmission(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingCheckup}
                  className="rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSavingCheckup ? "Saving..." : "Save checkup"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {historyAdmission && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50"
          onClick={() => setHistoryAdmission(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="patient-history-title"
            onClick={(event) => event.stopPropagation()}
            className="ml-auto flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl"
          >
            <header className="border-b border-slate-200 px-5 py-5 sm:px-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan-800">
                    {historyAdmission.ward_no} · Bed {historyAdmission.bed_no}
                  </p>
                  <h2
                    id="patient-history-title"
                    className="mt-1 text-2xl font-semibold text-slate-950"
                  >
                    {historyPatient?.name ?? "Patient history"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    DOB {historyPatient?.dob ?? "—"}
                    {historyPatient?.blood_group
                      ? ` · Blood group ${historyPatient.blood_group}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close patient history"
                  onClick={() => setHistoryAdmission(null)}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  ×
                </button>
              </div>
              {historyPatient?.allergies && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-red-300 bg-red-100 px-4 py-3 text-sm font-semibold text-red-900"
                >
                  ALLERGY ALERT: {historyPatient.allergies}
                </div>
              )}
            </header>

            <nav
              aria-label="Patient history sections"
              className="flex gap-2 overflow-x-auto border-b border-slate-200 px-5 sm:px-7"
            >
              {[
                { id: "history", label: "History" },
                { id: "medications", label: "Medications (MAR)" },
                { id: "labs", label: "Lab Orders" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() =>
                    setHistoryTab(tab.id as "history" | "medications" | "labs")
                  }
                  aria-current={historyTab === tab.id ? "page" : undefined}
                  className={`shrink-0 border-b-2 px-3 py-3 text-sm font-medium ${
                    historyTab === tab.id
                      ? "border-cyan-800 text-cyan-900"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
              {actionError && (
                <p
                  role="alert"
                  className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {actionError}
                </p>
              )}
              {actionNotice && (
                <p
                  role="status"
                  className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                >
                  {actionNotice}
                </p>
              )}
              {historyError && (
                <p
                  role="alert"
                  className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  Unable to load patient history: {historyError}
                </p>
              )}
              {historyLoading ? (
                <p role="status" className="py-12 text-center text-sm text-slate-500">
                  Loading patient history...
                </p>
              ) : historyData && historyAdmission && historyTab === "history" ? (
                <div className="space-y-6">
                  <section>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 className="font-semibold text-slate-950">
                        Vitals trend
                      </h3>
                      <span className="text-xs text-slate-500">
                        Most recent 20 checkups
                      </span>
                    </div>
                    <VitalsTrendChart logs={historyData.checkups} />
                  </section>

                  {role === "DOCTOR" && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold text-slate-950">
                          Diagnosis and prescription
                        </h3>
                        {isCoveringDoctor && (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
                            Covering Doctor
                          </span>
                        )}
                      </div>
                      {historyPatient?.allergies && (
                        <div
                          role="alert"
                          className="mb-4 rounded-xl border border-red-300 bg-red-100 px-4 py-3 text-sm font-semibold text-red-900"
                        >
                          ALLERGY ALERT: {historyPatient.allergies}
                        </div>
                      )}
                      <form onSubmit={handleAddDiagnosis} className="space-y-4">
                        <label className="block text-sm font-medium text-slate-700">
                          Diagnosis
                          <textarea
                            required
                            rows={2}
                            value={diagnosisText}
                            onChange={(event) => setDiagnosisText(event.target.value)}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                          />
                        </label>
                        <label className="block text-sm font-medium text-slate-700">
                          Prescription
                          <textarea
                            required
                            rows={3}
                            value={prescriptionText}
                            onChange={(event) =>
                              setPrescriptionText(event.target.value)
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={isSavingDiagnosis}
                          className="rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:opacity-60"
                        >
                          {isSavingDiagnosis ? "Saving..." : "Save diagnosis"}
                        </button>
                      </form>
                    </section>
                  )}

                  <section>
                    <h3 className="mb-3 font-semibold text-slate-950">Checkup logs</h3>
                    {historyData.checkups.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">
                        No checkup logs recorded.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[720px] text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="px-3 py-2.5 font-semibold">Date / shift</th>
                              <th className="px-3 py-2.5 font-semibold">BP</th>
                              <th className="px-3 py-2.5 font-semibold">Temp °F</th>
                              <th className="px-3 py-2.5 font-semibold">Heart rate</th>
                              <th className="px-3 py-2.5 font-semibold">SpO₂</th>
                              <th className="px-3 py-2.5 font-semibold">Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {historyData.checkups.map((log) => (
                              <tr key={log.id}>
                                <td className="whitespace-nowrap px-3 py-2.5">
                                  {formatDate(log.check_date)} · {log.shift}
                                </td>
                                <td className="px-3 py-2.5">{log.bp}</td>
                                <td
                                  className={`px-3 py-2.5 ${
                                    Number(log.temp_f) > 101
                                      ? "font-bold text-red-700"
                                      : ""
                                  }`}
                                >
                                  {Number(log.temp_f).toFixed(1)}
                                </td>
                                <td className="px-3 py-2.5">{log.heart_rate}</td>
                                <td
                                  className={`px-3 py-2.5 ${
                                    Number(log.spo2) < 94
                                      ? "font-bold text-red-700"
                                      : ""
                                  }`}
                                >
                                  {log.spo2}%
                                </td>
                                <td className="max-w-48 px-3 py-2.5">
                                  {log.notes || "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>

                  <section>
                    <h3 className="mb-3 font-semibold text-slate-950">
                      Previous discharged admissions
                    </h3>
                    {historyData.admissions.filter(
                      (admission) => admission.status === "DISCHARGED",
                    ).length === 0 ? (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">
                        No previous discharged admissions.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {historyData.admissions
                          .filter((admission) => admission.status === "DISCHARGED")
                          .map((admission) => (
                            <div
                              key={admission.id}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
                            >
                              <div>
                                <p className="text-sm font-semibold text-slate-900">
                                  {admission.ward_no} · Bed {admission.bed_no}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  {formatDate(admission.admit_date)} –{" "}
                                  {formatDate(admission.discharge_date ?? "")}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={!historyData}
                                onClick={() =>
                                  handlePrintDischargeSummary(admission)
                                }
                                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Print discharge summary
                              </button>
                            </div>
                          ))}
                      </div>
                    )}
                  </section>

                  <section>
                    <h3 className="mb-3 font-semibold text-slate-950">
                      Previous diagnoses
                    </h3>
                    {historyData.diagnoses.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">
                        No diagnosis logs recorded.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {historyData.diagnoses.map((entry) => (
                          <article
                            key={entry.id}
                            className="rounded-xl border border-slate-200 p-4"
                          >
                            <p className="text-xs text-slate-500">
                              {formatDate(entry.created_at)} ·{" "}
                              {profileById.get(entry.doctor_id)?.name ?? "Doctor"}
                              {entry.is_covering_doctor ? " · Covering Doctor" : ""}
                            </p>
                            <p className="mt-2 text-sm font-semibold text-slate-900">
                              {entry.diagnosis}
                            </p>
                            {entry.prescription && (
                              <p className="mt-1 text-sm text-slate-600">
                                Prescription: {entry.prescription}
                              </p>
                            )}
                          </article>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : historyData && historyAdmission && historyTab === "medications" ? (
                <div className="space-y-5">
                  {role === "DOCTOR" && (
                    <form
                      onSubmit={handleAddMedication}
                      className="rounded-2xl border border-slate-200 p-4 sm:p-5"
                    >
                      <h3 className="mb-4 font-semibold text-slate-950">
                        Add medication order
                      </h3>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="block text-sm font-medium text-slate-700">
                          Drug name
                          <input
                            required
                            value={medicationDraft.drug_name}
                            onChange={(event) =>
                              setMedicationDraft((current) => ({
                                ...current,
                                drug_name: event.target.value,
                              }))
                            }
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                          />
                        </label>
                        <label className="block text-sm font-medium text-slate-700">
                          Dosage
                          <input
                            required
                            value={medicationDraft.dosage}
                            onChange={(event) =>
                              setMedicationDraft((current) => ({
                                ...current,
                                dosage: event.target.value,
                              }))
                            }
                            placeholder="e.g. 500 mg"
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                          />
                        </label>
                        <label className="block text-sm font-medium text-slate-700">
                          Schedule
                          <input
                            required
                            value={medicationDraft.schedule}
                            onChange={(event) =>
                              setMedicationDraft((current) => ({
                                ...current,
                                schedule: event.target.value,
                              }))
                            }
                            placeholder="e.g. Every 8 hours"
                            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={isSavingMedication}
                        className="mt-4 rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:opacity-60"
                      >
                        {isSavingMedication ? "Saving..." : "Add to MAR"}
                      </button>
                    </form>
                  )}

                  <section>
                    <h3 className="mb-3 font-semibold text-slate-950">
                      Medication Administration Record
                    </h3>
                    {historyData.medications.filter(
                      (medication) =>
                        medication.admission_id === historyAdmission.id,
                    ).length === 0 ? (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">
                        No medication orders for this admission.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {historyData.medications
                          .filter(
                            (medication) =>
                              medication.admission_id === historyAdmission.id,
                          )
                          .map((medication) => (
                            <article
                              key={medication.id}
                              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-4"
                            >
                              <div>
                                <p className="font-semibold text-slate-900">
                                  {medication.drug_name} · {medication.dosage}
                                </p>
                                <p className="mt-1 text-sm text-slate-600">
                                  {medication.schedule}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  {medication.status}
                                  {medication.administered_at
                                    ? ` · ${new Date(medication.administered_at).toLocaleString()}`
                                    : ""}
                                </p>
                              </div>
                              {role === "NURSE" &&
                                medication.status === "PENDING" && (
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      disabled={isSavingMedication}
                                      onClick={() =>
                                        void handleAdministerMedication(
                                          medication,
                                          "GIVEN",
                                        )
                                      }
                                      className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                                    >
                                      Given
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isSavingMedication}
                                      onClick={() =>
                                        void handleAdministerMedication(
                                          medication,
                                          "SKIPPED",
                                        )
                                      }
                                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                                    >
                                      Skipped
                                    </button>
                                  </div>
                                )}
                            </article>
                          ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : historyData && historyAdmission && historyTab === "labs" ? (
                <div className="space-y-5">
                  {role === "DOCTOR" && (
                    <form
                      onSubmit={handleAddLabOrder}
                      className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 p-4 sm:p-5"
                    >
                      <label className="block min-w-56 flex-1 text-sm font-medium text-slate-700">
                        Order a lab test
                        <input
                          required
                          value={labTestName}
                          onChange={(event) => setLabTestName(event.target.value)}
                          placeholder="Test name"
                          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={isSavingLab}
                        className="rounded-lg bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:opacity-60"
                      >
                        {isSavingLab ? "Saving..." : "Order test"}
                      </button>
                    </form>
                  )}

                  <section>
                    <h3 className="mb-3 font-semibold text-slate-950">Lab orders</h3>
                    {historyData.labs.filter(
                      (lab) => lab.admission_id === historyAdmission.id,
                    ).length === 0 ? (
                      <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">
                        No lab orders for this admission.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {historyData.labs
                          .filter((lab) => lab.admission_id === historyAdmission.id)
                          .map((lab) => (
                            <article
                              key={lab.id}
                              className="rounded-xl border border-slate-200 p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <p className="font-semibold text-slate-900">
                                    {lab.test_name}
                                  </p>
                                  <p className="mt-1 text-xs text-slate-500">
                                    Ordered {new Date(lab.created_at).toLocaleString()} ·{" "}
                                    {lab.status}
                                  </p>
                                  {lab.status === "COMPLETED" && (
                                    <p className="mt-2 text-sm text-slate-700">
                                      Result: {lab.result_summary || "No summary provided"}
                                    </p>
                                  )}
                                </div>
                              </div>
                              {lab.status === "PENDING" && (
                                <form
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    void handleCompleteLabOrder(lab);
                                  }}
                                  className="mt-4 flex flex-wrap items-end gap-3"
                                >
                                  <label className="block min-w-56 flex-1 text-sm font-medium text-slate-700">
                                    Result summary
                                    <textarea
                                      required
                                      rows={2}
                                      value={labResultsDrafts[lab.id] ?? ""}
                                      onChange={(event) =>
                                        setLabResultsDrafts((drafts) => ({
                                          ...drafts,
                                          [lab.id]: event.target.value,
                                        }))
                                      }
                                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5"
                                    />
                                  </label>
                                  <button
                                    type="submit"
                                    disabled={isSavingLab}
                                    className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                                  >
                                    Mark completed
                                  </button>
                                </form>
                              )}
                            </article>
                          ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </main>
    {printSummary && (
      <article className="discharge-summary-print">
        <header className="discharge-summary-header">
          <div>
            <p className="discharge-summary-brand">MedCore HMS</p>
            <h1>Medical Discharge Summary</h1>
          </div>
          <p>Admission: {printSummary.admission.id}</p>
        </header>
        <section>
          <h2>Patient</h2>
          <p>
            <strong>Name:</strong> {printSummary.patient?.name ?? "Unknown patient"}
          </p>
          <p>
            <strong>Date of birth:</strong> {printSummary.patient?.dob ?? "—"}
          </p>
          <p>
            <strong>Blood group:</strong>{" "}
            {printSummary.patient?.blood_group ?? "Not recorded"}
          </p>
          <p>
            <strong>Allergies:</strong>{" "}
            {printSummary.patient?.allergies || "None recorded"}
          </p>
        </section>
        <section>
          <h2>Admission</h2>
          <p>
            {printSummary.admission.ward_no} · Bed {printSummary.admission.bed_no}
          </p>
          <p>
            {formatDate(printSummary.admission.admit_date)} –{" "}
            {formatDate(printSummary.admission.discharge_date ?? "")}
          </p>
        </section>
        <section>
          <h2>Diagnoses and prescriptions</h2>
          {printSummary.diagnoses.length === 0 ? (
            <p>No diagnoses recorded.</p>
          ) : (
            printSummary.diagnoses.map((entry) => (
              <div key={entry.id} className="discharge-summary-entry">
                <p>
                  <strong>Diagnosis:</strong> {entry.diagnosis}
                </p>
                <p>
                  <strong>Prescription:</strong> {entry.prescription || "—"}
                </p>
              </div>
            ))
          )}
        </section>
        <section>
          <h2>Checkup summary</h2>
          {printSummary.checkups.length === 0 ? (
            <p>No checkups recorded.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date / shift</th>
                  <th>BP</th>
                  <th>Temp °F</th>
                  <th>Heart rate</th>
                  <th>SpO₂</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {printSummary.checkups.map((log) => (
                  <tr key={log.id}>
                    <td>{formatDate(log.check_date)} · {log.shift}</td>
                    <td>{log.bp}</td>
                    <td>{Number(log.temp_f).toFixed(1)}</td>
                    <td>{log.heart_rate}</td>
                    <td>{log.spo2}%</td>
                    <td>{log.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section>
          <h2>Medications</h2>
          {printSummary.medications.length === 0 ? (
            <p>No medication orders recorded.</p>
          ) : (
            <ul>
              {printSummary.medications.map((medication) => (
                <li key={medication.id}>
                  {medication.drug_name} · {medication.dosage} ·{" "}
                  {medication.schedule} · {medication.status}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Lab orders and results</h2>
          {printSummary.labs.length === 0 ? (
            <p>No lab orders recorded.</p>
          ) : (
            <ul>
              {printSummary.labs.map((lab) => (
                <li key={lab.id}>
                  {lab.test_name} · {lab.status} · {lab.result_summary || "No result"}
                </li>
              ))}
            </ul>
          )}
        </section>
      </article>
    )}
    </>
  );
}
