// What a failed sync means for the seller. Kept free of Supabase so it can be tested.

export type SyncFailure =
  | { kind: 'offline' }
  /** The device has no valid login any more: show the sign-in screen, keep everything on the device. */
  | { kind: 'signedOut' }
  | { kind: 'error'; message: string };

export const NOT_OWNER = 'This login isn’t on the shop’s owner list. Ask Paolo to add it.';

function message(e: unknown): string {
  return typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
}

function status(e: unknown): number {
  return typeof e === 'object' && e && 'status' in e ? Number(e.status) : 0;
}

/**
 * `e` is the error thrown by a sync step; requests to the database carry the HTTP `status`
 * (supabase-js puts it beside the error, so sync.ts copies it on).
 * 401 means the request went without a login (the saved session was lost or rejected): the
 * server then treats the device as an anonymous visitor. 403 means a real login the owner list
 * doesn't hold.
 */
export function classifySyncError(e: unknown): SyncFailure {
  const msg = message(e);
  if (/fetch|network|load failed|timed? ?out/i.test(msg)) return { kind: 'offline' };
  if (status(e) === 401 || /refresh token|auth session missing|jwt expired|invalid jwt|not authenticated/i.test(msg)) {
    return { kind: 'signedOut' };
  }
  if (/row-level security|permission denied|42501/i.test(msg)) return { kind: 'error', message: NOT_OWNER };
  return { kind: 'error', message: `Sync failed: ${msg}` };
}
