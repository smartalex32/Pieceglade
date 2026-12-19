const key = "pieceglade:photo-permission-version";

export function photoPermissionVersion() {
  return localStorage.getItem(key);
}

export function authorizePhotoPicker() {
  const existing = photoPermissionVersion();
  if (existing !== null) return existing;
  const version = crypto.randomUUID();
  localStorage.setItem(key, version);
  return version;
}

// Call inside the IndexedDB write transaction, before changing the policy.
// An aborted write can invalidate a prompt, but cannot leave stale approval valid.
export function invalidatePhotoPermission() {
  localStorage.removeItem(key);
}
