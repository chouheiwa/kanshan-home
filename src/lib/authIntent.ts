// Lightweight OAuth intent & draft persistence (sessionStorage, 5-minute TTL).
// Allows <AuthModal /> to preserve the user's in-progress action label and AI draft text
// across the full-page Zhihu OAuth redirect and resume cleanly once authenticated.

export const AUTH_INTENT_STORAGE_KEY = "kanshan_pending_auth_intent";
export const AUTH_INTENT_TTL_MS = 5 * 60 * 1000;

export type PendingAuthIntent = {
  actionLabel?: string;
  path: string;
  intent?: string;
  draftText?: string;
  homeId?: string;
  ts: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Normalize a relative path for matching, ignoring transient OAuth query params like ?claimed=N. */
export function normalizeIntentPath(raw: string): string {
  try {
    const u = new URL(raw || "/", "https://kanshan.local");
    u.searchParams.delete("claimed");
    const qs = u.searchParams.toString();
    return `${u.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return raw || "/";
  }
}

export function saveAuthIntent(
  input: Omit<PendingAuthIntent, "ts"> & { ts?: number },
  storage: StorageLike | null = getDefaultStorage(),
): PendingAuthIntent | null {
  if (!storage) return null;
  const actionLabel = input.actionLabel?.trim().slice(0, 120) || undefined;
  const draftText = input.draftText?.trim().slice(0, 4000) || undefined;
  const intent = input.intent?.trim().slice(0, 80) || undefined;
  const homeId = input.homeId?.trim().slice(0, 64) || undefined;
  if (!actionLabel && !draftText && !intent) return null;

  const record: PendingAuthIntent = {
    ...(actionLabel ? { actionLabel } : {}),
    path: normalizeIntentPath(input.path),
    ...(intent ? { intent } : {}),
    ...(draftText ? { draftText } : {}),
    ...(homeId ? { homeId } : {}),
    ts: typeof input.ts === "number" ? input.ts : Date.now(),
  };

  try {
    storage.setItem(AUTH_INTENT_STORAGE_KEY, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export function clearAuthIntent(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(AUTH_INTENT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function peekAuthIntent(
  now = Date.now(),
  storage: StorageLike | null = getDefaultStorage(),
): PendingAuthIntent | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(AUTH_INTENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAuthIntent>;
    if (typeof parsed.ts !== "number" || !Number.isFinite(parsed.ts)) {
      storage.removeItem(AUTH_INTENT_STORAGE_KEY);
      return null;
    }
    if (now - parsed.ts > AUTH_INTENT_TTL_MS || now < parsed.ts - 60_000) {
      storage.removeItem(AUTH_INTENT_STORAGE_KEY);
      return null;
    }
    return {
      actionLabel: typeof parsed.actionLabel === "string" ? parsed.actionLabel : undefined,
      path: typeof parsed.path === "string" ? parsed.path : "/",
      intent: typeof parsed.intent === "string" ? parsed.intent : undefined,
      draftText: typeof parsed.draftText === "string" ? parsed.draftText : undefined,
      homeId: typeof parsed.homeId === "string" ? parsed.homeId : undefined,
      ts: parsed.ts,
    };
  } catch {
    clearAuthIntent(storage);
    return null;
  }
}

/**
 * Read and consume a pending auth intent once authenticated.
 * If `currentPath` is provided, matches either the exact normalized path or same pathname.
 */
export function consumeAuthIntent(
  currentPath?: string,
  now = Date.now(),
  storage: StorageLike | null = getDefaultStorage(),
): PendingAuthIntent | null {
  const item = peekAuthIntent(now, storage);
  if (!item) return null;
  if (currentPath !== undefined) {
    const curNorm = normalizeIntentPath(currentPath);
    const curPathname = curNorm.split("?")[0];
    const itemPathname = normalizeIntentPath(item.path).split("?")[0];
    if (curNorm !== normalizeIntentPath(item.path) && curPathname !== itemPathname) {
      return null;
    }
  }
  clearAuthIntent(storage);
  return item;
}
