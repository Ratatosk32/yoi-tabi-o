export function readPref(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writePref(key, value) {
  try { localStorage.setItem(key, value); } catch { return false; }
  return true;
}
