"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import { authService } from "@/services/api";
import { MOCK_USERS } from "@/services/mock/data";
import type { AuthUser, UserRole } from "@/types/entities";

interface SessionPayload {
  user: AuthUser;
  mfaVerified?: boolean;
  twoFactorEnabled?: boolean;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
}

interface SignInResult {
  user: AuthUser;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isMockAuth: boolean;
  mfaRequired: boolean;
  mfaSetupRequired: boolean;
  signIn: (email: string, password: string, totpCode?: string) => Promise<SignInResult>;
  completeMfa: () => Promise<void>;
  signOut: () => void;
  switchPreviewRole: (role: UserRole) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() =>
    IS_MOCK_MODE ? MOCK_USERS[0] : null
  );
  const [isLoading, setIsLoading] = useState<boolean>(() => !IS_MOCK_MODE);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaSetupRequired, setMfaSetupRequired] = useState(false);

  const applySession = useCallback((session: SessionPayload | null) => {
    if (!session?.user) {
      setUser(null);
      setMfaRequired(false);
      setMfaSetupRequired(false);
      return;
    }
    const pending = Boolean(session.mfaRequired || session.mfaSetupRequired);
    setMfaRequired(Boolean(session.mfaRequired));
    setMfaSetupRequired(Boolean(session.mfaSetupRequired));
    setUser(pending ? null : session.user);
  }, []);

  useEffect(() => {
    if (IS_MOCK_MODE) return;
    let active = true;
    apiRequest<SessionPayload>("/auth/session")
      .then((res) => {
        if (active) applySession(res);
      })
      .catch(() => {
        if (active) applySession(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applySession]);

  const signIn = useCallback(async (email: string, password: string, totpCode?: string) => {
    const result = await authService.signIn(email, password, totpCode);
    const mfaRequired = "mfaRequired" in result ? Boolean(result.mfaRequired) : false;
    const mfaSetupRequired = "mfaSetupRequired" in result ? Boolean(result.mfaSetupRequired) : false;
    const pending = mfaRequired || mfaSetupRequired;
    setMfaRequired(mfaRequired);
    setMfaSetupRequired(mfaSetupRequired);
    setUser(pending ? null : result.user);
    return { user: result.user, mfaRequired, mfaSetupRequired };
  }, []);

  const completeMfa = useCallback(async () => {
    const session = await apiRequest<SessionPayload>("/auth/session");
    applySession(session);
  }, [applySession]);

  const signOut = useCallback(() => {
    setUser(null);
    setMfaRequired(false);
    setMfaSetupRequired(false);
    if (!IS_MOCK_MODE) {
      apiRequest("/auth/sign-out", { method: "POST" }).catch(() => undefined);
    }
  }, []);

  const switchPreviewRole = useCallback((role: UserRole) => {
    const nextUser = MOCK_USERS.find((u) => u.role === role);
    if (nextUser) {
      setUser({ ...nextUser });
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: user !== null,
        isLoading,
        isMockAuth: IS_MOCK_MODE,
        mfaRequired,
        mfaSetupRequired,
        signIn,
        completeMfa,
        signOut,
        switchPreviewRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
