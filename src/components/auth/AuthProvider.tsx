"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLangValue } from "@/components/home/langContext";
import type { AnonQuotasSnapshot } from "@/lib/anonQuota";
import type { AccountScope, AuthUser } from "@/lib/auth";
import { authCopy } from "@/lib/authI18n";
import { consumeAuthIntent, type PendingAuthIntent } from "@/lib/authIntent";
import {
  broadcastAuthLogout,
  isAlwaysPrivateAuthPath,
  redirectAfterPrivateLogout,
  subscribeAuthLogout,
} from "@/lib/authSync";
import type { FactoryRole } from "@/lib/factoryAuth";
import type { Lang } from "@/lib/home/types";
import { AuthModal } from "./AuthModal";

export type AuthFactorySummary = {
  id: string;
  name: string;
  role: FactoryRole;
};

export type InitialAuthSnapshot = {
  hydrated: boolean;
  user: AuthUser | null;
  isJudge: boolean;
  accountScope: AccountScope | null;
  factory: AuthFactorySummary | null;
};

export type AuthSuccessMeta = {
  homeId?: string;
  designId?: string;
};

export type AuthModalOptions = {
  reason?: string;
  actionLabel?: string;
  intent?: string;
  draftText?: string;
  nextPath?: string;
  quotaKey?: string;
  limit?: number;
  used?: number;
  homeId?: string;
  initialMode?: "login" | "register";
  onAuthed?: (user: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>;
};

export type RequireAuthOptions = AuthModalOptions & {
  onAuthed: (user: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>;
};

export type AuthContextValue = {
  user: AuthUser | null;
  isJudge: boolean;
  accountScope: AccountScope | null;
  isFactoryOnly: boolean;
  factory: AuthFactorySummary | null;
  quotas: AnonQuotasSnapshot | null;
  loading: boolean;
  resumedIntent: PendingAuthIntent | null;
  clearResumedIntent: () => void;
  registerProtectedRoute: (isProtected: boolean) => () => void;
  refreshAuth: () => Promise<AuthUser | null>;
  logout: (opts?: { onAfterLogout?: () => void | Promise<void> }) => Promise<void>;
  openAuthModal: (opts?: AuthModalOptions) => void;
  closeAuthModal: () => void;
  requireAuth: (opts: RequireAuthOptions) => Promise<boolean>;
  handleAuthRequired: (
    res: Response,
    data: Record<string, unknown> | null | undefined,
    opts: {
      reason?: string;
      actionLabel?: string;
      intent?: string;
      draftText?: string;
      nextPath?: string;
      homeId?: string;
      onAuthed: (user: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>;
    },
  ) => boolean;
  showToast: (msg: string) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const FALLBACK_AUTH: AuthContextValue = {
  user: null,
  isJudge: false,
  accountScope: null,
  isFactoryOnly: false,
  factory: null,
  quotas: null,
  loading: false,
  resumedIntent: null,
  clearResumedIntent: () => {},
  registerProtectedRoute: () => () => {},
  refreshAuth: async () => null,
  logout: async () => {},
  openAuthModal: () => {},
  closeAuthModal: () => {},
  requireAuth: async () => false,
  handleAuthRequired: () => false,
  showToast: () => {},
};

export function useAuth(): AuthContextValue {
  return useContext(AuthContext) ?? FALLBACK_AUTH;
}

/** Validate ?claimed=N query value (strict integer within reasonable bounds [1, 50]). */
export function parseClaimedCount(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 1 || n > 50) return null;
  return n;
}

export function AuthProvider({
  children,
  initialAuth,
}: {
  children: ReactNode;
  initialAuth?: InitialAuthSnapshot;
}) {
  const [lang] = useLangValue();
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;

  const hasInitialAuth = Boolean(initialAuth?.hydrated);
  const [user, setUser] = useState<AuthUser | null>(initialAuth?.user ?? null);
  const [isJudge, setIsJudge] = useState(Boolean(initialAuth?.isJudge));
  const [accountScope, setAccountScope] = useState<AccountScope | null>(initialAuth?.accountScope ?? null);
  const [factory, setFactory] = useState<AuthFactorySummary | null>(initialAuth?.factory ?? null);
  const [quotas, setQuotas] = useState<AnonQuotasSnapshot | null>(null);
  const [loading, setLoading] = useState(!hasInitialAuth);
  const [modalOpts, setModalOpts] = useState<AuthModalOptions | null>(null);
  const [resumedIntent, setResumedIntent] = useState<PendingAuthIntent | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  const accountScopeRef = useRef<AccountScope | null>(null);
  accountScopeRef.current = accountScope;
  const protectedRouteCountRef = useRef(0);

  const registerProtectedRoute = useCallback((isProtected: boolean) => {
    if (!isProtected) return () => {};
    protectedRouteCountRef.current += 1;
    return () => {
      protectedRouteCountRef.current = Math.max(0, protectedRouteCountRef.current - 1);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const clearResumedIntent = useCallback(() => {
    setResumedIntent(null);
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        setIsJudge(false);
        setAccountScope(null);
        setFactory(null);
        setQuotas(null);
        return null;
      }
      const data = (await res.json()) as {
        user?: AuthUser | null;
        isJudge?: boolean;
        accountScope?: AccountScope | null;
        factory?: AuthFactorySummary | null;
        quotas?: AnonQuotasSnapshot | null;
      };
      const nextUser = data.user ?? null;
      const nextScope: AccountScope | null =
        data.accountScope ??
        (nextUser
          ? data.isJudge
            ? "judge_sandbox"
            : nextUser.authProvider === "zhihu"
              ? "owner_zhihu"
              : data.factory
                ? "factory_staff"
                : "owner_zhihu"
          : null);
      setUser(nextUser);
      setIsJudge(Boolean(data.isJudge));
      setAccountScope(nextScope);
      accountScopeRef.current = nextScope;
      setFactory(data.factory ?? null);
      setQuotas(data.quotas ?? null);
      return nextUser;
    } catch {
      setUser(null);
      setIsJudge(false);
      setAccountScope(null);
      setFactory(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // RootLayout 已通过 SSR 注入初始会话态时，跳过首屏冗余的 GET /api/auth/me 请求
      const resolveInitialUser = async (): Promise<AuthUser | null> => {
        if (hasInitialAuth) return initialAuth?.user ?? null;
        const nextUser = await refreshAuth();
        return nextUser;
      };
      const nextUser = await resolveInitialUser();
      if (cancelled) return;

      let showedClaimToast = false;
      // Only consume ?claimed=N and show sync toast AFTER confirming authenticated user (P1-5).
      // When unauthenticated, strip the query param silently and NEVER display a fake success toast.
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("claimed")) {
          const claimed = parseClaimedCount(url.searchParams.get("claimed"));
          url.searchParams.delete("claimed");
          window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
          if (nextUser !== null && claimed !== null) {
            showToast(authCopy("claimedToast", langRef.current, { n: claimed }));
            showedClaimToast = true;
          }
        }
      } catch {
        // ignore URL parsing errors
      }

      // Restore pending OAuth intent / draft after returning authenticated (P1-3).
      if (nextUser !== null) {
        try {
          const currentPath = `${window.location.pathname}${window.location.search}`;
          const intent = consumeAuthIntent(currentPath);
          if (intent) {
            setResumedIntent(intent);
            if (!showedClaimToast) {
              if (intent.actionLabel) {
                showToast(authCopy("resumedIntentToast", langRef.current, { action: intent.actionLabel }));
              } else if (intent.draftText) {
                showToast(authCopy("resumedDraftToast", langRef.current));
              }
            }
          }
        } catch {
          // ignore storage errors
        }
      }
    })();

    return () => {
      cancelled = true;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [refreshAuth, showToast]);

  // P0-3: Multi-tab logout sync via BroadcastChannel("kanshan_auth") + localStorage storage event fallback.
  useEffect(() => {
    return subscribeAuthLogout(() => {
      setUser(null);
      setIsJudge(false);
      setAccountScope(null);
      accountScopeRef.current = null;
      setFactory(null);
      setResumedIntent(null);
      try {
        const pathname = window.location.pathname;
        if (protectedRouteCountRef.current > 0 || isAlwaysPrivateAuthPath(pathname)) {
          redirectAfterPrivateLogout(pathname);
        }
      } catch {
        // ignore non-browser environments
      }
    });
  }, []);

  const logout = useCallback(
    async (opts?: { onAfterLogout?: () => void | Promise<void> }) => {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      broadcastAuthLogout();
      setUser(null);
      setIsJudge(false);
      setAccountScope(null);
      accountScopeRef.current = null;
      setFactory(null);
      setResumedIntent(null);
      if (opts?.onAfterLogout) {
        await opts.onAfterLogout();
        return;
      }
      await refreshAuth();
    },
    [refreshAuth],
  );

  const openAuthModal = useCallback((opts?: AuthModalOptions) => {
    setModalOpts(opts ?? {});
  }, []);

  const closeAuthModal = useCallback(() => {
    setModalOpts(null);
  }, []);

  const requireAuth = useCallback(
    async (opts: RequireAuthOptions): Promise<boolean> => {
      const current = userRef.current ?? (loading ? await refreshAuth() : null);
      if (current && accountScopeRef.current === "factory_staff") {
        setModalOpts({
          ...opts,
          reason: authCopy("factoryNeedsZhihuReason", langRef.current),
        });
        return false;
      }
      if (current) {
        await opts.onAuthed(current);
        return true;
      }
      setModalOpts(opts);
      return false;
    },
    [loading, refreshAuth],
  );

  const handleAuthRequired = useCallback(
    (
      res: Response,
      data: Record<string, unknown> | null | undefined,
      opts: {
        reason?: string;
        actionLabel?: string;
        intent?: string;
        draftText?: string;
        nextPath?: string;
        homeId?: string;
        onAuthed: (user: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>;
      },
    ): boolean => {
      const isUnauth = res.status === 401 && data?.code === "AUTH_REQUIRED";
      const isFactoryBlocked = res.status === 403 && data?.code === "FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API";
      if (!isUnauth && !isFactoryBlocked) return false;
      const serverReason = isFactoryBlocked
        ? authCopy("factoryNeedsZhihuReason", langRef.current)
        : typeof data?.error === "string" && data.error.trim()
          ? data.error
          : undefined;
      setModalOpts({
        reason: serverReason ?? opts.reason,
        actionLabel: opts.actionLabel,
        intent: opts.intent,
        draftText: opts.draftText,
        nextPath: opts.nextPath,
        homeId: opts.homeId,
        quotaKey: typeof data?.quotaKey === "string" ? data.quotaKey : undefined,
        limit: typeof data?.limit === "number" ? data.limit : undefined,
        used: typeof data?.used === "number" ? data.used : undefined,
        onAuthed: opts.onAuthed,
      });
      return true;
    },
    [],
  );

  const isFactoryOnly = accountScope === "factory_staff";

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isJudge,
      accountScope,
      isFactoryOnly,
      factory,
      quotas,
      loading,
      resumedIntent,
      clearResumedIntent,
      registerProtectedRoute,
      refreshAuth,
      logout,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      handleAuthRequired,
      showToast,
    }),
    [
      user,
      isJudge,
      accountScope,
      isFactoryOnly,
      factory,
      quotas,
      loading,
      resumedIntent,
      clearResumedIntent,
      registerProtectedRoute,
      refreshAuth,
      logout,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      handleAuthRequired,
      showToast,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {modalOpts && (
        <AuthModal
          options={modalOpts}
          onClose={closeAuthModal}
        />
      )}
      {toast && (
        <div className="auth-toast" role="status" aria-live="polite" data-testid="auth-claim-toast">
          <span className="auth-toast-dot" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </AuthContext.Provider>
  );
}
