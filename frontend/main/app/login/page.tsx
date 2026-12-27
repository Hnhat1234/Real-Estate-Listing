"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { sendEmail } from "@/lib/auth";
import { useAuth } from "@/lib/auth-context";
import { validateLoginName } from "@/lib/validation";
import {
  alertErrorClass,
  alertSuccessClass,
  buttonGhost,
  buttonPrimary,
  inputClass,
  labelClass,
} from "@/lib/ui";

interface FieldErrors {
  email?: string;
  password?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setUnverifiedEmail(null);
    setResendMessage(null);
    setResendError(null);

    const nextErrors: FieldErrors = {};
    const emailError = validateLoginName(email);
    if (emailError) nextErrors.email = emailError;
    if (!password) nextErrors.password = "Password is required.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const normalizedEmail = email.trim().toLowerCase();
    setSubmitting(true);
    try {
      await login(normalizedEmail, password);
      const params = new URLSearchParams(window.location.search);
      const returnTo = params.get("returnTo");
      const target = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//")
        ? returnTo
        : "/dashboard";
      router.replace(target);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "ACCOUNT_LOCKED") {
          setFormError("Too many sign-in attempts. Try again later.");
        } else if (err.code === "ACCOUNT_DISABLED") {
          setFormError("This account has been disabled.");
        } else if (err.code === "INVALID_CREDENTIALS") {
          setFormError("Invalid email or password.");
        } else if (err.code === "EMAIL_NOT_VERIFIED") {
          setFormError("Check your inbox and verify your email before signing in.");
          setUnverifiedEmail(normalizedEmail);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("We couldn’t sign you in. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (!unverifiedEmail) return;
    setResendMessage(null);
    setResendError(null);
    setResending(true);
    try {
      await sendEmail(unverifiedEmail, "email_verification");
      setResendMessage("If this email is registered, check your inbox for a verification link.");
    } catch (err) {
      setResendError(err instanceof ApiError ? err.message : "We couldn’t resend the verification email. Try again later.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="glass-auth glass-panel flex flex-col gap-7">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Sign in</h1>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className={labelClass}>
            Email address
          </label>
          <input
            id="email"
            type="text"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
            className={inputClass}
          />
          {errors.email && (
            <p id="email-error" className="text-sm text-danger">
              {errors.email}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className={labelClass}>
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
            className={inputClass}
          />
          {errors.password && (
            <p id="password-error" className="text-sm text-danger">
              {errors.password}
            </p>
          )}
        </div>

        {formError && (
          <p role="alert" className={alertErrorClass}>
            {formError}
          </p>
        )}

        {unverifiedEmail && (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              disabled={resending}
              onClick={handleResend}
              className={`${buttonGhost} w-full`}
            >
              {resending ? "Sending..." : "Resend verification email"}
            </button>
            {resendMessage && (
              <p role="status" className={alertSuccessClass}>
                {resendMessage}
              </p>
            )}
            {resendError && (
              <p role="alert" className={alertErrorClass}>
                {resendError}
              </p>
            )}
          </div>
        )}

        <button type="submit" disabled={submitting} className={`${buttonPrimary} w-full`}>
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-soft">
        <Link href="/forgot-password" className="text-accent underline-offset-4 hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="text-accent underline-offset-4 hover:underline">
          Sign up
        </Link>
      </div>
    </div>
  );
}
