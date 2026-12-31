// Vibes opened on this device, latest first. Stays here: similar Vibes show these last.
const KEY = "mennist-seen-vibes";
const MAX = 200;

export function seenVibes() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function markVibeSeen(id) {
  try {
    localStorage.setItem(KEY, JSON.stringify([id, ...seenVibes().filter((seen) => seen !== id)].slice(0, MAX)));
  } catch { /* storage full or off: only the order of similar Vibes depends on it */ }
}
