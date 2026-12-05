// Cross-tab auth synchronization via BroadcastChannel("kanshan_auth") with localStorage storage-event fallback,
// plus deterministic private-route logout redirect helper (P0-3).

export const AUTH_SYNC_CHANNEL = "kanshan_auth";
export const AUTH_SYNC_STORAGE_KEY = "kanshan_auth_sync_event";

export type AuthSyncMessage = {
  type: "logout";
  ts: number;
  sender?: string;
};

const TAB_SENDER_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab_${Math.random().toString(36).slice(2)}`;

/** Build canonical private-route login redirect target after logout: /login?next=<pathname>&reason=private */
export function buildPrivateLogoutRedirectUrl(pathname: string): string {
  const clean = pathname && pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/";
  return `/login?next=${encodeURIComponent(clean)}&reason=private`;
}

/** Immediately replace current location to /login?next=<pathname>&reason=private (clears private DOM immediately). */
export function redirectAfterPrivateLogout(pathname?: string): void {
  if (typeof window === "undefined") return;
  const targetPath = pathname ?? window.location.pathname;
  window.location.replace(buildPrivateLogoutRedirectUrl(targetPath));
}

/** Whether a pathname is unconditionally a private auth-gated route (even before component registration). */
export function isAlwaysPrivateAuthPath(pathname: string): boolean {
  return pathname.startsWith("/d/") || pathname === "/homes/new" || pathname === "/new";
}

/** Notify all other open tabs that the user signed out. */
export function broadcastAuthLogout(): void {
  if (typeof window === "undefined") return;
  const payload: AuthSyncMessage = {
    type: "logout",
    ts: Date.now(),
    sender: TAB_SENDER_ID,
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    } catch {
      // Fall through to localStorage fallback
    }
  }

  try {
    window.localStorage.setItem(AUTH_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore restricted storage environments
  }
}

/** Subscribe to cross-tab logout events (BroadcastChannel + localStorage storage fallback). */
export function subscribeAuthLogout(onLogout: (msg: AuthSyncMessage) => void): () => void {
  if (typeof window === "undefined") return () => {};

  let lastHandledTs = 0;
  const dispatch = (raw: unknown) => {
    if (!raw || typeof raw !== "object") return;
    const msg = raw as Partial<AuthSyncMessage>;
    if (msg.type !== "logout") return;
    if (msg.sender && msg.sender === TAB_SENDER_ID) return;
    const ts = typeof msg.ts === "number" ? msg.ts : Date.now();
    // Deduplicate when both BroadcastChannel and localStorage fire in the same browser
    if (ts <= lastHandledTs) return;
    lastHandledTs = ts;
    onLogout({ type: "logout", ts, sender: msg.sender });
  };

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      channel.onmessage = (ev: MessageEvent) => {
        dispatch(ev.data);
      };
    } catch {
      channel = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== AUTH_SYNC_STORAGE_KEY || !ev.newValue) return;
    try {
      dispatch(JSON.parse(ev.newValue));
    } catch {
      // ignore malformed storage payloads
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener("storage", onStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore close errors
      }
    }
  };
}
