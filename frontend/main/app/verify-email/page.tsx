"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { verifyEmail } from "@/lib/auth";
import { alertErrorClass, alertSuccessClass } from "@/lib/ui";

type Status = "verifying" | "verified" | "error";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [status, setStatus] = useState<Status>(token ? "verifying" : "error");
  const [message, setMessage] = useState<string | null>(
    token ? null : "Verification token is missing.",
  );
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token)
      .then(() => setStatus("verified"))
      .catch((err) => {
        setStatus("error");
        setMessage(
          err instanceof ApiError ? err.message : "Something went wrong. Please try again.",
        );
      });
  }, [token]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-7 px-5 py-12 sm:py-16">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Verify email</h1>

      {status === "verifying" && (
        <p role="status" className="text-sm text-ink-soft">
          Verifying your email...
        </p>
      )}
      {status === "verified" && (
        <p role="status" className={alertSuccessClass}>
          Your email address is verified.
        </p>
      )}
      {status === "error" && (
        <p role="alert" className={alertErrorClass}>
          {message}
        </p>
      )}

      <Link href="/login" className="text-sm text-accent underline-offset-4 hover:underline">
        Go to login
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <p className="p-8 text-sm text-ink-soft" role="status">
          Loading...
        </p>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
