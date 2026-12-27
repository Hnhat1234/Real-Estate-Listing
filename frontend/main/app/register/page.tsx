"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { sendEmail } from "@/lib/auth";
import { useAuth } from "@/lib/auth-context";
import { validateDisplayName, validateEmail, validateNewPassword } from "@/lib/validation";
import {
  alertErrorClass,
  alertSuccessClass,
  buttonPrimary,
  hintClass,
  inputClass,
  labelClass,
} from "@/lib/ui";

interface FieldErrors {
  displayName?: string;
  email?: string;
  password?: string;
}

export default function RegisterPage() {
  const { register } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors: FieldErrors = {};
    const displayNameError = validateDisplayName(displayName);
    if (displayNameError) nextErrors.displayName = displayNameError;
    const emailError = validateEmail(email);
    if (emailError) nextErrors.email = emailError;
    const passwordError = validateNewPassword(password);
    if (passwordError) nextErrors.password = passwordError;
    if (!passwordError && password === email.trim().toLowerCase()) {
      nextErrors.password = "Choose a password that’s different from your email address.";
    }
    if (!passwordError && password === displayName.trim()) {
      nextErrors.password = "Choose a password that’s different from your display name.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await register(normalizedEmail, password, displayName.trim());
      await sendEmail(normalizedEmail, "email_verification").catch(() => {});
      setRegistered(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "EMAIL_ALREADY_REGISTERED") {
          setFormError("An account with this email already exists.");
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError("We couldn’t create your account. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="glass-auth glass-panel flex flex-col gap-7">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
        Create an account
      </h1>

      {registered ? (
        <div className="flex flex-col gap-4">
          <p role="status" className={alertSuccessClass}>
            Open the link in your email to verify your account, then sign in.
          </p>
          <Link href="/login" className="text-sm text-accent underline-offset-4 hover:underline">
            Sign in
          </Link>
        </div>
      ) : (
        <>
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="displayName" className={labelClass}>
                Display name
              </label>
              <input
                id="displayName"
                type="text"
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                aria-invalid={Boolean(errors.displayName)}
                aria-describedby={errors.displayName ? "displayName-error" : undefined}
                className={inputClass}
              />
              {errors.displayName && (
                <p id="displayName-error" className="text-sm text-danger">
                  {errors.displayName}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="email" className={labelClass}>
                Email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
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
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? "password-error" : "password-hint"}
                className={inputClass}
              />
              <p id="password-hint" className={hintClass}>
                At least 12 characters.
              </p>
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

            <button type="submit" disabled={submitting} className={`${buttonPrimary} w-full`}>
              {submitting ? "Creating account..." : "Create account"}
            </button>
          </form>

          <p className="text-sm text-ink-soft">
            Already have an account?{" "}
            <Link href="/login" className="text-accent underline-offset-4 hover:underline">
              Sign in
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
