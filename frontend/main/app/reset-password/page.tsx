"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { LoadingStatus } from "@/components/LoadingStatus";
import { ApiError } from "@/lib/api";
import { resetPassword } from "@/lib/auth";
import { validateNewPassword } from "@/lib/validation";
import {
  alertErrorClass,
  alertSuccessClass,
  buttonPrimary,
  hintClass,
  inputClass,
  labelClass,
} from "@/lib/ui";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextPasswordError = validateNewPassword(newPassword);
    const nextConfirmError =
      confirmPassword !== newPassword ? "Passwords do not match." : null;
    setPasswordError(nextPasswordError);
    setConfirmError(nextConfirmError);
    if (!token) {
      setFormError("Open the full link in your password reset email.");
      return;
    }
    if (nextPasswordError || nextConfirmError) return;

    setSubmitting(true);
    try {
      await resetPassword(token, newPassword);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "INVALID_RESET_TOKEN") {
          setFormError("This link no longer works. Request a new password reset email.");
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("We couldn’t update your password. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="glass-auth glass-panel flex flex-col gap-7">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
        Reset password
      </h1>

      {done ? (
        <p role="status" className={alertSuccessClass}>
          Your password has been updated.
        </p>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          {!token && (
            <p role="alert" className={alertErrorClass}>
              Open the full link in your password reset email.
            </p>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="newPassword" className={labelClass}>
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? "newPassword-error" : "newPassword-hint"}
              className={inputClass}
            />
            <p id="newPassword-hint" className={hintClass}>
              At least 12 characters.
            </p>
            {passwordError && (
              <p id="newPassword-error" className="text-sm text-danger">
                {passwordError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="confirmPassword" className={labelClass}>
              Confirm password
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              aria-invalid={Boolean(confirmError)}
              aria-describedby={confirmError ? "confirmPassword-error" : undefined}
              className={inputClass}
            />
            {confirmError && (
              <p id="confirmPassword-error" className="text-sm text-danger">
                {confirmError}
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className={alertErrorClass}>
              {formError}
            </p>
          )}

          <button type="submit" disabled={submitting} className={`${buttonPrimary} w-full`}>
            {submitting ? "Updating..." : "Reset password"}
          </button>
        </form>
      )}

      <Link href="/login" className="text-sm text-accent underline-offset-4 hover:underline">
        {done ? "Sign in" : "Return to the sign-in page"}
      </Link>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<LoadingStatus message="Loading password reset..." className="glass-auth" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
