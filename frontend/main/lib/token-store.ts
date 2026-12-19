import type { AuthResponse, User } from "./types";

const REFRESH_TOKEN_KEY = "rel_refresh_token";

let accessToken: string | null = null;
let currentUser: User | null = null;

export const tokenStore = {
  getAccessToken(): string | null {
    return accessToken;
  },
  getRefreshToken(): string | null {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(REFRESH_TOKEN_KEY);
  },
  getUser(): User | null {
    return currentUser;
  },
  setSession(auth: AuthResponse): void {
    accessToken = auth.accessToken;
    currentUser = auth.user;
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(REFRESH_TOKEN_KEY, auth.refreshToken);
    }
  },
  clear(): void {
    accessToken = null;
    currentUser = null;
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(REFRESH_TOKEN_KEY);
      window.dispatchEvent(new Event("rel-auth-cleared"));
    }
  },
};
