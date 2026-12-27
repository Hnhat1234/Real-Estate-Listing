"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { ApiError } from "@/lib/api";
import { changePassword, sendEmail } from "@/lib/auth";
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

function SettingsContent() {
  const router = useRouter();
  const { user, updateProfile, logout } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileSubmitting, setProfileSubmitting] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);

  if (!user) return null;
  const currentEmail = user.email;

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileError(null);
    setProfileSaved(false);

    const displayNameError = validateDisplayName(displayName);
    if (displayNameError) {
      setProfileError(displayNameError);
      return;
    }
    const emailError = validateEmail(email);
    if (emailError) {
      setProfileError(emailError);
      return;
    }

    setProfileSubmitting(true);
    try {
      const updated = await updateProfile({
        displayName: displayName.trim(),
        email: email.trim().toLowerCase(),
      });
      if (updated.email !== currentEmail) {
        await sendEmail(updated.email, "email_verification").catch(() => {});
        await logout();
        router.replace("/login");
        return;
      }
      setDisplayName(updated.displayName ?? "");
      setEmail(updated.email);
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : "We couldn’t save your profile. Please try again.");
    } finally {
      setProfileSubmitting(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    if (!currentPassword) {
      setPasswordError("Current password is required.");
      return;
    }
    const newPasswordError = validateNewPassword(newPassword);
    if (newPasswordError) {
      setPasswordError(newPasswordError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }

    setPasswordSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      await logout();
      router.replace("/login");
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : "We couldn’t change your password. Please try again.");
    } finally {
      setPasswordSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-10 px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">Settings</h1>

      <section className="glass-panel flex flex-col gap-5 rounded-[22px] p-5 sm:p-7">
        <h2 className="text-base font-semibold text-ink">Profile</h2>
        <form onSubmit={handleProfileSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="displayName" className={labelClass}>
              Display name
            </label>
            <input
              id="displayName"
              required
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className={labelClass}>
              Email
            </label>
            <input
              id="email"
              aria-describedby="email-hint"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClass}
            />
            <p id="email-hint" className={hintClass}>
              Changing your email signs you out. Verify the new address before you sign in again.
            </p>
          </div>

          {profileError && (
            <p role="alert" className={alertErrorClass}>
              {profileError}
            </p>
          )}

          {profileSaved && (
            <p role="status" className={alertSuccessClass}>
              Account updated.
            </p>
          )}

          <button type="submit" disabled={profileSubmitting} className={`${buttonPrimary} self-start`}>
            {profileSubmitting ? "Saving..." : "Save changes"}
          </button>
        </form>
      </section>

      <section className="glass-panel flex flex-col gap-5 rounded-[22px] p-5 sm:p-7">
        <h2 className="text-base font-semibold text-ink">Change password</h2>

        <form onSubmit={handlePasswordSubmit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="currentPassword" className={labelClass}>
              Current password
            </label>
            <input
              id="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="newPassword" className={labelClass}>
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className={inputClass}
            />
            <p className={hintClass}>At least 12 characters.</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="confirmPassword" className={labelClass}>
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={inputClass}
            />
          </div>

          {passwordError && (
            <p role="alert" className={alertErrorClass}>
              {passwordError}
            </p>
          )}

          <button type="submit" disabled={passwordSubmitting} className={`${buttonPrimary} self-start`}>
            {passwordSubmitting ? "Updating..." : "Change password"}
          </button>
        </form>
      </section>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <RequireAuth>
      <SettingsContent />
    </RequireAuth>
  );
}
