"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoadingStatus } from "@/components/LoadingStatus";
import { useAuth } from "@/lib/auth-context";
import type { UserRole } from "@/lib/types";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "anonymous" || (status === "authenticated" && user && !user.emailVerified)) {
      const returnTo =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/dashboard";
      router.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    }
  }, [status, user, router]);

  if (status === "loading") {
    return (
      <LoadingStatus
        message="Checking session..."
        className="mx-auto my-10 w-[calc(100%-2.5rem)] max-w-4xl"
      />
    );
  }
  if (!user) return null;
  return <>{children}</>;
}

export function RequireRole({ roles, children }: { roles: UserRole[]; children: ReactNode }) {
  const { user, status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "anonymous" || (status === "authenticated" && user && !user.emailVerified)) {
      router.replace("/login?returnTo=%2Fdashboard");
    } else if (status === "authenticated" && user && !roles.includes(user.role)) {
      router.replace("/profile");
    }
  }, [status, user, roles, router]);

  if (status === "loading") {
    return (
      <LoadingStatus
        message="Checking session..."
        className="mx-auto my-10 w-[calc(100%-2.5rem)] max-w-4xl"
      />
    );
  }
  if (!user) return null;
  if (!roles.includes(user.role)) return null;
  return <>{children}</>;
}
