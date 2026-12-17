"use server";

import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/utils/supabase/server";

type StaffRole = "DOCTOR" | "NURSE";
type CreateStaffInput = {
  name: string;
  email: string;
  password: string;
  role: StaffRole;
};
type CreateStaffResult =
  | { success: true }
  | { success: false; message: string };

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

export async function createStaffAccount(
  input: CreateStaffInput,
): Promise<CreateStaffResult> {
  try {
    if (
      !input ||
      typeof input.name !== "string" ||
      typeof input.email !== "string" ||
      typeof input.password !== "string" ||
      !["DOCTOR", "NURSE"].includes(input.role)
    ) {
      return { success: false, message: "Invalid staff account details." };
    }

    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, message: "Enter a valid name and email address." };
    }
    if (input.password.length < 8) {
      return {
        success: false,
        message: "Password must be at least 8 characters long.",
      };
    }

    const supabase = await createServerClient();
    const {
      data: { user: actor },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError && authError.name !== "AuthSessionMissingError") {
      return {
        success: false,
        message: `Unable to verify your session: ${authError.message}`,
      };
    }
    if (!actor) {
      return { success: false, message: "You must be signed in as an admin." };
    }

    const { data: actorProfile, error: profileLookupError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", actor.id)
      .maybeSingle();

    if (profileLookupError) {
      return {
        success: false,
        message: `Unable to verify your role: ${profileLookupError.message}`,
      };
    }
    if (
      typeof actorProfile?.role !== "string" ||
      actorProfile.role.toUpperCase() !== "ADMIN"
    ) {
      return { success: false, message: "Only admins can create staff accounts." };
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return {
        success: false,
        message: "Supabase service configuration is missing on the server.",
      };
    }

    const supabaseAdmin = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error: createUserError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
      });

    if (createUserError) {
      return { success: false, message: createUserError.message };
    }
    if (!data.user) {
      return {
        success: false,
        message: "Supabase did not return the new staff user.",
      };
    }

    const { error: insertProfileError } = await supabaseAdmin
      .from("profiles")
      .insert({
        id: data.user.id,
        name,
        email,
        role: input.role,
        is_on_leave: false,
      });

    if (insertProfileError) {
      let cleanupError: string | null = null;
      try {
        const { error } = await supabaseAdmin.auth.admin.deleteUser(data.user.id);
        cleanupError = error?.message ?? null;
      } catch (error) {
        cleanupError = getErrorMessage(error);
      }
      return {
        success: false,
        message: cleanupError
          ? `Profile creation failed: ${insertProfileError.message}. User cleanup failed: ${cleanupError}`
          : `Profile creation failed: ${insertProfileError.message}`,
      };
    }

    const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
      actor_id: actor.id,
      action: "STAFF_ACCOUNT_CREATED",
      details: {
        staff_id: data.user.id,
        name,
        email,
        role: input.role,
      },
    });

    if (auditError) {
      let cleanupError: string | null = null;
      try {
        const { error } = await supabaseAdmin.auth.admin.deleteUser(data.user.id);
        cleanupError = error?.message ?? null;
      } catch (error) {
        cleanupError = getErrorMessage(error);
      }
      return {
        success: false,
        message: cleanupError
          ? `Audit logging failed: ${auditError.message}. User cleanup failed: ${cleanupError}`
          : `Audit logging failed: ${auditError.message}; the new account was rolled back.`,
      };
    }

    return { success: true };
  } catch (error) {
    return { success: false, message: getErrorMessage(error) };
  }
}
