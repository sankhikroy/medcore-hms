"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";

type CodeBlueButtonProps = {
  admissionId: string;
  patientName: string;
};

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export default function CodeBlueButton({
  admissionId,
  patientName,
}: CodeBlueButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const feedbackTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (feedbackTimer.current !== null) {
        window.clearTimeout(feedbackTimer.current);
      }
    },
    [],
  );

  async function triggerCodeBlue() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFeedback("");

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError && authError.name !== "AuthSessionMissingError") {
        throw authError;
      }
      if (!user) throw new Error("Your session has expired. Please sign in again.");

      const { data: activeAlerts, error: activeAlertError } = await supabase
        .from("code_blue_alerts")
        .select("id")
        .eq("admission_id", admissionId)
        .in("status", ["ACTIVE", "RESPONDING"])
        .limit(1);
      if (activeAlertError) throw activeAlertError;
      if (activeAlerts && activeAlerts.length > 0) {
        throw new Error("An active Code Blue alert already exists for this patient.");
      }

      const { data: alert, error } = await supabase
        .from("code_blue_alerts")
        .insert({
          admission_id: admissionId,
          triggered_by: user.id,
          status: "ACTIVE",
        })
        .select("id")
        .single();
      if (error) throw error;

      const { error: auditError } = await supabase.from("audit_logs").insert({
        actor_id: user.id,
        action: "CODE_BLUE_TRIGGERED",
        details: { alert_id: alert.id, admission_id: admissionId, patient_name: patientName },
      });

      setFeedback(
        auditError
          ? `Alert sent; audit logging failed: ${auditError.message}`
          : "Code Blue alert sent.",
      );
      setFeedbackIsError(Boolean(auditError));
      if (feedbackTimer.current !== null) {
        window.clearTimeout(feedbackTimer.current);
      }
      feedbackTimer.current = window.setTimeout(() => setFeedback(""), 5000);
    } catch (error) {
      setFeedback(messageFrom(error));
      setFeedbackIsError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() => void triggerCodeBlue()}
        aria-label={`Trigger Code Blue for ${patientName}`}
        className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Sending..." : "Code Blue"}
      </button>
      {feedback && (
        <span
          role={feedbackIsError ? "alert" : "status"}
          className={`max-w-48 text-xs ${
            feedbackIsError ? "text-red-700" : "text-emerald-700"
          }`}
        >
          {feedback}
        </span>
      )}
    </div>
  );
}
