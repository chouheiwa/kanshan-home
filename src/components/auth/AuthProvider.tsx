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
import type { AnonQuotasSnapshot } from "@/lib/anonQuota";
import type { AuthUser } from "@/lib/auth";
import type { FactoryRole } from "@/lib/factoryAuth";
import { AuthModal } from "./AuthModal";

export type AuthFactorySummary = {
  id: string;
  name: string;
  role: FactoryRole;
};

export type AuthSuccessMeta = {
  homeId?: string;
  designId?: string;
};

export type AuthModalOptions = {
  reason?: string;
  actionLabel?: string;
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
  factory: AuthFactorySummary | null;
  quotas: AnonQuotasSnapshot | null;
  loading: boolean;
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
  factory: null,
  quotas: null,
  loading: false,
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isJudge, setIsJudge] = useState(false);
  const [factory, setFactory] = useState<AuthFactorySummary | null>(null);
  const [quotas, setQuotas] = useState<AnonQuotasSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpts, setModalOpts] = useState<AuthModalOptions | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setUser(null);
        setIsJudge(false);
        setFactory(null);
        setQuotas(null);
        return null;
      }
      const data = (await res.json()) as {
        user?: AuthUser | null;
        isJudge?: boolean;
        factory?: AuthFactorySummary | null;
        quotas?: AnonQuotasSnapshot | null;
      };
      const nextUser = data.user ?? null;
      setUser(nextUser);
      setIsJudge(Boolean(data.isJudge));
      setFactory(data.factory ?? null);
      setQuotas(data.quotas ?? null);
      return nextUser;
    } catch {
      setUser(null);
      setIsJudge(false);
      setFactory(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    // Detect ?claimed=N query param from Zhihu OAuth callback and display toast cleanly
    try {
      const url = new URL(window.location.href);
      const claimed = Number(url.searchParams.get("claimed"));
      if (Number.isFinite(claimed) && claimed > 0) {
        showToast(`已自动将你此前体验的 ${claimed} 套房屋方案同步至当前账号。`);
        url.searchParams.delete("claimed");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore URL parsing errors
    }
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [refreshAuth, showToast]);

  const logout = useCallback(
    async (opts?: { onAfterLogout?: () => void | Promise<void> }) => {
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      setUser(null);
      setIsJudge(false);
      setFactory(null);
      await refreshAuth();
      if (opts?.onAfterLogout) {
        await opts.onAfterLogout();
      }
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
        homeId?: string;
        onAuthed: (user: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>;
      },
    ): boolean => {
      if (res.status !== 401 || data?.code !== "AUTH_REQUIRED") return false;
      const serverReason = typeof data.error === "string" && data.error.trim() ? data.error : undefined;
      setModalOpts({
        reason: serverReason ?? opts.reason,
        actionLabel: opts.actionLabel,
        homeId: opts.homeId,
        quotaKey: typeof data.quotaKey === "string" ? data.quotaKey : undefined,
        limit: typeof data.limit === "number" ? data.limit : undefined,
        used: typeof data.used === "number" ? data.used : undefined,
        onAuthed: opts.onAuthed,
      });
      return true;
    },
    [],
  );

  const handleModalSuccess = useCallback(
    async (payload: { user: AuthUser; claimedHomesCount?: number; homeId?: string; designId?: string }) => {
      const pendingCallback = modalOpts?.onAuthed;
      setModalOpts(null);
      const freshUser = (await refreshAuth()) ?? payload.user;
      if (payload.claimedHomesCount && payload.claimedHomesCount > 0) {
        showToast(`登录成功！已自动将当前浏览器的 ${payload.claimedHomesCount} 套体验屋同步至你的账号。`);
      }
      if (pendingCallback) {
        await pendingCallback(freshUser, {
          homeId: payload.homeId,
          designId: payload.designId,
        });
      }
    },
    [modalOpts, refreshAuth, showToast],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isJudge,
      factory,
      quotas,
      loading,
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
      factory,
      quotas,
      loading,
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
          onSuccess={handleModalSuccess}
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
