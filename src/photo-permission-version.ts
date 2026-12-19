const key = "pieceglade:photo-permission-version";

export function photoPermissionVersion() {
  return localStorage.getItem(key);
}

export function authorizePhotoPicker() {
  const existing = photoPermissionVersion();
  if (existing !== null) return existing;
  const version = Array.from(
    crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  localStorage.setItem(key, version);
  return version;
}

// Call inside the IndexedDB write transaction, before changing the policy.
// An aborted write can invalidate a prompt, but cannot leave stale approval valid.
export function invalidatePhotoPermission() {
  localStorage.removeItem(key);
}
