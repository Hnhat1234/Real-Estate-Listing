"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { LoadingStatus } from "@/components/LoadingStatus";
import { ApiError } from "@/lib/api";
import { verifyEmail } from "@/lib/auth";
import { alertErrorClass, alertSuccessClass } from "@/lib/ui";

type Status = "verifying" | "verified" | "error";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [status, setStatus] = useState<Status>(token ? "verifying" : "error");
  const [message, setMessage] = useState<string | null>(
    token ? null : "Open the full link in your verification email.",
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
          err instanceof ApiError ? err.message : "We couldn’t verify your email. Try opening the link again.",
        );
      });
  }, [token]);

  return (
    <div className="glass-auth glass-panel flex flex-col gap-7">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Verify email</h1>

      {status === "verifying" && <LoadingStatus message="Verifying your email..." />}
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
        Sign in
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<LoadingStatus message="Loading email verification..." className="glass-auth" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}
