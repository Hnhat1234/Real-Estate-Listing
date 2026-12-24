import { ApiError, apiRequest, refreshSession } from "./api";
import { tokenStore } from "./token-store";
import type { AuthResponse, User } from "./types";

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
}

export async function login(input: LoginInput): Promise<AuthResponse> {
  const response = await apiRequest<AuthResponse>("/auth/login", {
    method: "POST",
    body: input,
    auth: false,
    retryOnExpired: false,
  });
  tokenStore.setSession(response);
  return response;
}

export async function register(input: RegisterInput): Promise<void> {
  await apiRequest<{ message: string }>("/auth/register", {
    method: "POST",
    body: input,
    auth: false,
    retryOnExpired: false,
  });
}

export async function restoreSession(): Promise<User | null> {
  if (!tokenStore.getRefreshToken()) return null;
  const response = await refreshSession();
  return response ? response.user : null;
}

export async function logout(): Promise<void> {
  try {
    const refreshToken = tokenStore.getRefreshToken();
    if (refreshToken) {
      try {
        await apiRequest<void>("/auth/logout", {
          method: "POST",
          body: { refreshToken },
          retryOnExpired: false,
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === "TOKEN_EXPIRED") {
          await refreshSession();
          const rotatedToken = tokenStore.getRefreshToken();
          if (rotatedToken) {
            await apiRequest<void>("/auth/logout", {
              method: "POST",
              body: { refreshToken: rotatedToken },
              retryOnExpired: false,
            });
          }
        } else {
          throw err;
        }
      }
    }
  } catch {
    // Local state is cleared even if the server call fails.
  } finally {
    tokenStore.clear();
  }
}

export async function forgotPassword(email: string): Promise<void> {
  await apiRequest<void>("/auth/forgot-password", {
    method: "POST",
    body: { email },
    auth: false,
    retryOnExpired: false,
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await apiRequest<void>("/auth/reset-password", {
    method: "POST",
    body: { token, newPassword },
    auth: false,
    retryOnExpired: false,
  });
}

export async function verifyEmail(token: string): Promise<void> {
  await apiRequest<void>("/auth/verify-email", {
    method: "POST",
    body: { token },
    auth: false,
    retryOnExpired: false,
  });
}

export async function resendVerification(email: string): Promise<void> {
  await apiRequest<void>("/auth/resend-verification", {
    method: "POST",
    body: { email },
    auth: false,
    retryOnExpired: false,
  });
}

export async function getMe(): Promise<User> {
  return apiRequest<User>("/me");
}

export interface UpdateProfileInput {
  displayName?: string;
  email?: string;
}

export async function updateProfile(input: UpdateProfileInput): Promise<User> {
  return apiRequest<User>("/me", {
    method: "PATCH",
    body: input,
  });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await apiRequest<void>("/me/password", {
    method: "PATCH",
    body: { currentPassword, newPassword },
  });
}
