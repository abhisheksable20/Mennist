// What an echo's status means to its writer. matches is missing on echoes matched before it was saved.
export function echoStatus(status, matches) {
  if (status === "failed") return { tone: "is-failed", label: "Matching failed", hint: "Open to try again" };
  if (status === "blocked") return { tone: "", label: "Only you can see this", hint: "Open to see why" };
  if (status !== "completed") return { tone: "", label: "Finding matches", hint: "Check back soon" };
  if (matches === 0) return { tone: "", label: "No matches yet", hint: "Open to match again" };
  return {
    tone: "is-matched",
    label: matches ? `${matches} ${matches === 1 ? "match" : "matches"}` : "See matches",
    hint: "See who feels the same"
  };
}
