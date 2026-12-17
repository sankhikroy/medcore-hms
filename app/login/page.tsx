"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";

const portals = [
  { role: "ADMIN", label: "Admin", description: "Operations and oversight" },
  { role: "DOCTOR", label: "Doctor", description: "Clinical care" },
  { role: "NURSE", label: "Nurse", description: "Ward and patient care" },
] as const;

type PortalRole = (typeof portals)[number]["role"];

const portalPaths: Record<PortalRole, string> = {
  ADMIN: "/admin",
  DOCTOR: "/doctor",
  NURSE: "/nurse",
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

async function signOutAndReport(
  supabase: ReturnType<typeof createClient>,
  message: string,
) {
  try {
    const { error } = await supabase.auth.signOut();
    return error ? `${message} Sign-out failed: ${error.message}` : message;
  } catch (error) {
    return `${message} Sign-out failed: ${getErrorMessage(error)}`;
  }
}

export default function LoginPage() {
  const router = useRouter();
  const [selectedRole, setSelectedRole] = useState<PortalRole>("ADMIN");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      if (!data.user) {
        setErrorMessage("Sign-in did not return a user. Please try again.");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profileError) {
        setErrorMessage(
          await signOutAndReport(
            supabase,
            `Unable to verify your portal: ${profileError.message}`,
          ),
        );
        return;
      }

      const profileRole =
        typeof profile?.role === "string" ? profile.role.trim().toUpperCase() : "";

      if (profileRole !== selectedRole) {
        setErrorMessage(
          await signOutAndReport(supabase, "Access Denied: Wrong Portal."),
        );
        return;
      }

      router.replace(portalPaths[selectedRole]);
      router.refresh();
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -right-24 h-[30rem] w-[30rem] rounded-full bg-blue-600/20 blur-3xl"
      />

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-3xl bg-white shadow-2xl shadow-black/30 md:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between bg-gradient-to-br from-cyan-700 via-blue-800 to-slate-900 p-12 text-white md:flex">
          <div>
            <div className="mb-12 flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-xl font-bold">
                M
              </span>
              <span className="text-lg font-semibold tracking-wide">MedCore</span>
            </div>
            <p className="mb-4 text-sm font-semibold uppercase tracking-[0.2em] text-cyan-200">
              Hospital management system
            </p>
            <h1 className="max-w-md text-4xl font-semibold leading-tight">
              Connected care starts with a secure sign in.
            </h1>
          </div>
          <p className="text-sm text-blue-100/80">
            A dedicated workspace for every member of your care team.
          </p>
        </section>

        <section className="px-6 py-10 sm:px-10 md:px-12 md:py-14">
          <div className="mb-8 md:hidden">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-cyan-800">
              MedCore HMS
            </p>
          </div>
          <div className="mb-8">
            <p className="mb-2 text-sm font-semibold uppercase tracking-[0.16em] text-cyan-800">
              Staff access
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-slate-900">
              Sign in to your portal
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Select your role, then enter your account credentials.
            </p>
          </div>

          <div
            aria-label="Choose a portal"
            className="mb-7 grid grid-cols-3 rounded-xl bg-slate-100 p-1"
          >
            {portals.map((portal) => {
              const isSelected = selectedRole === portal.role;

              return (
                <button
                  key={portal.role}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedRole(portal.role);
                    setErrorMessage("");
                  }}
                  className={`rounded-lg px-2 py-3 text-center transition ${
                    isSelected
                      ? "bg-white text-slate-950 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span className="block text-sm font-semibold">{portal.label}</span>
                  <span className="mt-0.5 hidden text-[11px] sm:block">
                    {portal.description}
                  </span>
                </button>
              );
            })}
          </div>

          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label
                htmlFor="email"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10"
                placeholder="you@hospital.com"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10"
                placeholder="Enter your password"
              />
            </div>

            {errorMessage && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex w-full items-center justify-center rounded-xl bg-cyan-800 px-4 py-3.5 font-semibold text-white transition hover:bg-cyan-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "Signing in..." : `Continue as ${portals.find((portal) => portal.role === selectedRole)?.label}`}
            </button>
          </form>

          <p className="mt-6 text-center text-xs leading-5 text-slate-500">
            Access is limited to authorized hospital staff.
          </p>
        </section>
      </div>
    </main>
  );
}
