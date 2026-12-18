export const SESSION_MARKER_STORAGE_KEY = 'qms.hasSession';

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Best-effort, non-secret hint that this browser had a session. The refresh
 * cookie stays HttpOnly; this marker only lets logged-out visitors skip the
 * blocking `/auth/refresh` call on initial load.
 */
export function hasSessionMarker(): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    return storage.getItem(SESSION_MARKER_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionMarker(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.setItem(SESSION_MARKER_STORAGE_KEY, '1');
  } catch {
    // Storage can be unavailable in private browsing; ignore.
  }
}

export function clearSessionMarker(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(SESSION_MARKER_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private browsing; ignore.
  }
}
