"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";

type PortalRole = "ADMIN" | "DOCTOR" | "NURSE";
type AlertStatus = "ACTIVE" | "RESPONDING";

type CodeBlueAlert = {
  id: string;
  admission_id: string;
  triggered_by: string;
  status: AlertStatus;
  responder_id: string | null;
  created_at: string;
};

type AlertLocation = {
  id: string;
  patient_id: string;
  ward_no: string;
  bed_no: string;
};

type AuditLog = {
  id: string;
  actor_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};

type Person = { id: string; name: string };

type LiveCommandCenterProps = { role: PortalRole };

const capacity = 16;

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatAction(action: string) {
  return action
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export default function LiveCommandCenter({ role }: LiveCommandCenterProps) {
  const [clock, setClock] = useState("--:--:--");
  const [occupiedBeds, setOccupiedBeds] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<CodeBlueAlert[]>([]);
  const [locations, setLocations] = useState<Record<string, AlertLocation>>({});
  const [patients, setPatients] = useState<Record<string, Person>>({});
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [notifications, setNotifications] = useState<AuditLog[]>([]);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [userId, setUserId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pendingAlertId, setPendingAlertId] = useState("");
  const knownAlertIds = useRef<Set<string> | null>(null);
  const notificationPanel = useRef<HTMLDivElement>(null);
  const mutedRef = useRef(true);
  const audioContext = useRef<AudioContext | null>(null);

  function playChime() {
    const context = audioContext.current;
    if (!context) return;

    void context
      .resume()
      .then(() => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, now);
        oscillator.frequency.setValueAtTime(660, now + 0.18);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.4);
      })
      .catch((error: unknown) => {
        setActionError(`Emergency chime unavailable: ${messageFrom(error)}`);
      });
  }

  useEffect(() => {
    function updateClock() {
      setClock(formatTime(new Date().toISOString()));
    }

    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem("medcore-theme");
    const darkMode = storedTheme === "dark";
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
  }, []);

  useEffect(() => {
    function closeNotifications(event: MouseEvent) {
      if (
        notificationPanel.current &&
        !notificationPanel.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsNotificationsOpen(false);
    }

    document.addEventListener("mousedown", closeNotifications);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeNotifications);
      window.removeEventListener("keydown", closeOnEscape);
      if (audioContext.current) void audioContext.current.close();
    };
  }, []);

  useEffect(() => {
    let isCurrent = true;
    const supabase = createClient();

    async function refreshCommandData() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError && authError.name !== "AuthSessionMissingError") {
          throw authError;
        }
        if (!user) {
          if (isCurrent) {
            setLoadError("Your session has expired. Please sign in again.");
          }
          return;
        }

        const [admissionsResult, alertsResult, notificationsResult] =
          await Promise.all([
            supabase.from("admissions").select("id").eq("status", "ADMITTED"),
            supabase
              .from("code_blue_alerts")
              .select("id,admission_id,triggered_by,status,responder_id,created_at")
              .in("status", ["ACTIVE", "RESPONDING"])
              .order("created_at", { ascending: false }),
            supabase
              .from("audit_logs")
              .select("id,actor_id,action,details,created_at")
              .order("created_at", { ascending: false })
              .limit(8),
          ]);

        const queryError =
          admissionsResult.error ??
          alertsResult.error ??
          notificationsResult.error;
        if (queryError) throw queryError;

        const nextAlerts = alertsResult.data ?? [];
        const admissionIds = [...new Set(nextAlerts.map((alert) => alert.admission_id))];
        const personIds = [
          ...new Set([
            ...nextAlerts.map((alert) => alert.triggered_by),
            ...nextAlerts.flatMap((alert) =>
              alert.responder_id ? [alert.responder_id] : [],
            ),
            ...(notificationsResult.data ?? []).map((log) => log.actor_id),
          ]),
        ];

        let nextLocations: AlertLocation[] = [];
        let nextPatients: Person[] = [];
        let nextPeople: Person[] = [];
        if (admissionIds.length > 0) {
          const { data, error } = await supabase
            .from("admissions")
            .select("id,patient_id,ward_no,bed_no")
            .in("id", admissionIds);
          if (error) throw error;
          nextLocations = data ?? [];

          const patientIds = [...new Set(nextLocations.map((row) => row.patient_id))];
          if (patientIds.length > 0) {
            const { data: patientRows, error: patientError } = await supabase
              .from("patients")
              .select("id,name")
              .in("id", patientIds);
            if (patientError) throw patientError;
            nextPatients = patientRows ?? [];
          }
        }
        if (personIds.length > 0) {
          const { data, error } = await supabase
            .from("profiles")
            .select("id,name")
            .in("id", personIds);
          if (error) throw error;
          nextPeople = data ?? [];
        }
        if (!isCurrent) return;

        const currentAlertIds = new Set(nextAlerts.map((alert) => alert.id));
        if (knownAlertIds.current) {
          const hasNewAlert = [...currentAlertIds].some(
            (id) => !knownAlertIds.current?.has(id),
          );
          if (hasNewAlert && !mutedRef.current) playChime();
        }
        knownAlertIds.current = currentAlertIds;

        setUserId(user.id);
        setOccupiedBeds((admissionsResult.data ?? []).length);
        setAlerts(nextAlerts);
        setLocations(Object.fromEntries(nextLocations.map((row) => [row.id, row])));
        setPatients(Object.fromEntries(nextPatients.map((row) => [row.id, row])));
        setPeople(Object.fromEntries(nextPeople.map((row) => [row.id, row])));
        setNotifications(notificationsResult.data ?? []);
        setLoadError("");
      } catch (error) {
        if (isCurrent) setLoadError(messageFrom(error));
      }
    }

    void refreshCommandData();
    const timer = window.setInterval(() => void refreshCommandData(), 5000);
    return () => {
      isCurrent = false;
      window.clearInterval(timer);
    };
  }, []);

  async function handleAlertUpdate(
    alert: CodeBlueAlert,
    status: "RESPONDING" | "RESOLVED",
  ) {
    if (!userId || pendingAlertId) return;
    setPendingAlertId(alert.id);
    setActionError("");

    try {
      const supabase = createClient();
      const update =
        status === "RESPONDING"
          ? { status, responder_id: userId }
          : { status, resolved_at: new Date().toISOString() };
      const { data, error } = await supabase
        .from("code_blue_alerts")
        .update(update)
        .eq("id", alert.id)
        .eq("status", alert.status)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error("This alert has already changed. Refresh and try again.");
      }

      const { error: auditError } = await supabase.from("audit_logs").insert({
        actor_id: userId,
        action: status === "RESPONDING" ? "CODE_BLUE_RESPONDED" : "CODE_BLUE_RESOLVED",
        details: { alert_id: alert.id, admission_id: alert.admission_id },
      });
      if (auditError) {
        setActionError(`Alert updated, but audit logging failed: ${auditError.message}`);
      }

      setAlerts((current) =>
        status === "RESOLVED"
          ? current.filter((item) => item.id !== alert.id)
          : current.map((item) =>
              item.id === alert.id
                ? { ...item, status, responder_id: userId }
                : item,
            ),
      );
    } catch (error) {
      setActionError(messageFrom(error));
    } finally {
      setPendingAlertId("");
    }
  }

  function toggleTheme() {
    const nextIsDark = document.documentElement.dataset.theme !== "dark";
    document.documentElement.dataset.theme = nextIsDark ? "dark" : "light";
    window.localStorage.setItem("medcore-theme", nextIsDark ? "dark" : "light");
  }

  function toggleMute() {
    const nextMuted = !mutedRef.current;
    if (!nextMuted && !audioContext.current) {
      const AudioContextConstructor =
        window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextConstructor) {
        setActionError("Web Audio is not available in this browser.");
        return;
      }

      audioContext.current = new AudioContextConstructor();
      void audioContext.current.resume().catch((error: unknown) => {
        setActionError(`Emergency chime unavailable: ${messageFrom(error)}`);
      });
    }
    mutedRef.current = nextMuted;
    setIsMuted(nextMuted);
  }

  return (
    <div className="live-command-center sticky top-0 z-40">
      <div className="border-b border-slate-700 bg-slate-950 text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-cyan-300">
              Live Command
            </span>
            <span className="font-mono text-sm tabular-nums" aria-live="off">
              {clock}
            </span>
            <span className="text-xs text-slate-300">
              Bed occupancy{" "}
              <strong className="text-white">
                {occupiedBeds === null
                  ? "—"
                  : `${Math.round((occupiedBeds / capacity) * 100)}%`}
              </strong>
              {occupiedBeds !== null && ` · ${occupiedBeds}/${capacity}`}
            </span>
            <span className="sr-only">{role} live command controls</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative" ref={notificationPanel}>
              <button
                type="button"
                aria-label={`Notifications, ${notifications.length} recent`}
                aria-expanded={isNotificationsOpen}
                onClick={() => setIsNotificationsOpen((open) => !open)}
                className="relative rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="inline-block h-4 w-4 align-[-2px]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"
                  />
                </svg>
                <span className="ml-1.5">Notifications</span>
                {notifications.length > 0 && (
                  <span className="ml-2 rounded-full bg-cyan-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {notifications.length}
                  </span>
                )}
              </button>
              {isNotificationsOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-[min(90vw,24rem)] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl">
                  <div className="border-b border-slate-200 px-4 py-3">
                    <p className="text-sm font-semibold">Recent activity</p>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-slate-500">
                      No recent notifications.
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.map((log) => (
                        <li key={log.id} className="px-4 py-3">
                          <p className="text-sm font-medium">
                            {formatAction(log.action)}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {people[log.actor_id]?.name ?? "Staff member"} ·{" "}
                            {new Date(log.created_at).toLocaleString()}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark or light mode"
              className="rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
            >
              ◐ Dark/Light
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={isMuted}
              className="rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
            >
              {isMuted ? "Unmute chime" : "Mute chime"}
            </button>
          </div>
        </div>
      </div>

      {loadError && (
        <p
          role="alert"
          className="border-b border-red-300 bg-red-50 px-4 py-2 text-center text-sm text-red-800"
        >
          {loadError}
        </p>
      )}
      {actionError && (
        <p
          role="alert"
          className="border-b border-red-300 bg-red-50 px-4 py-2 text-center text-sm text-red-800"
        >
          {actionError}
        </p>
      )}

      {alerts.map((alert) => {
        const location = locations[alert.admission_id];
        const patient = location ? patients[location.patient_id] : undefined;
        return (
          <section
            key={alert.id}
            role="alert"
            className="animate-pulse border-b border-red-300 bg-red-700 text-white"
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
              <div>
                <p className="font-bold tracking-wide">
                  CODE BLUE · {patient?.name ?? "Patient"}{" "}
                  {location ? `· ${location.ward_no} ${location.bed_no}` : ""}
                </p>
                <p className="text-xs text-red-100">
                  {alert.status === "RESPONDING"
                    ? `Responding · ${people[alert.responder_id ?? ""]?.name ?? "Responder assigned"}`
                    : `Triggered by ${people[alert.triggered_by]?.name ?? "clinical staff"}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {alert.status === "ACTIVE" ? (
                  <button
                    type="button"
                    disabled={pendingAlertId === alert.id}
                    onClick={() => void handleAlertUpdate(alert, "RESPONDING")}
                    className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-red-800 hover:bg-red-50 disabled:opacity-60"
                  >
                    {pendingAlertId === alert.id ? "Updating..." : "Responding"}
                  </button>
                ) : (
                  <span className="rounded-lg bg-red-900/50 px-3 py-2 text-xs font-bold">
                    RESPONDING
                  </span>
                )}
                <button
                  type="button"
                  disabled={pendingAlertId === alert.id}
                  onClick={() => void handleAlertUpdate(alert, "RESOLVED")}
                  className="rounded-lg border border-white/70 px-3 py-2 text-xs font-bold hover:bg-red-800 disabled:opacity-60"
                >
                  Resolve
                </button>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
