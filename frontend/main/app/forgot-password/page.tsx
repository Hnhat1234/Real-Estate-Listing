"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { sendEmail } from "@/lib/auth";
import { validateEmail } from "@/lib/validation";
import {
  alertErrorClass,
  alertSuccessClass,
  buttonPrimary,
  inputClass,
  labelClass,
} from "@/lib/ui";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSent(false);

    const validationError = validateEmail(email);
    setEmailError(validationError);
    if (validationError) return;

    setSubmitting(true);
    try {
      await sendEmail(email.trim().toLowerCase(), "password_reset");
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-7 px-5 py-12 sm:py-16">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
        Forgot password
      </h1>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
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
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? "email-error" : undefined}
            className={inputClass}
          />
          {emailError && (
            <p id="email-error" className="text-sm text-danger">
              {emailError}
            </p>
          )}
        </div>

        {formError && (
          <p role="alert" className={alertErrorClass}>
            {formError}
          </p>
        )}

        {sent && (
          <p role="status" className={alertSuccessClass}>
            If the account exists, a reset link has been sent.
          </p>
        )}

        <button type="submit" disabled={submitting} className={`${buttonPrimary} w-full`}>
          {submitting ? "Sending..." : "Send reset link"}
        </button>
      </form>

      <Link href="/login" className="text-sm text-accent underline-offset-4 hover:underline">
        Back to login
      </Link>
    </div>
  );
}
