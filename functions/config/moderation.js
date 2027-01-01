// The automatic safety check of everything people share: Vibes (text, photos, videos), Echoes and replies.
module.exports = {
  MODEL: "gemini-3.5-flash-lite",
  // Gemini is asked twice before a check counts as failed. Nothing is ever shared unchecked.
  ATTEMPTS: 2,
  TIMEOUT_MS: 12 * 1000,
  MATCH_TIMEOUT_MS: 25 * 1000, // an Echo is compared with up to 150 others in the same request
  // Frames looked at in a video: one every few seconds
  FRAME_EVERY_SECONDS: 6,
  MIN_FRAMES: 3,
  MAX_FRAMES: 10,
  FRAME_EDGE: 768,
  // What the writer is told when something isn't shared
  REASONS: {
    threat: "This looks like a threat or encourages violence, so it can't be shared on Mennist.",
    hate: "This attacks or harasses people, so it can't be shared on Mennist.",
    minors: "Sexual content about anyone under 18 is never allowed on Mennist.",
    personal: "This shows a phone number, address or other private details. Take them out and try again.",
    unsafe: "This breaks our rules, so it can't be shared on Mennist.",
    care: "It sounds like you're going through something very hard. Please talk to someone now. " +
      "In India, call Tele-MANAS on 14416: it's free, day and night.",
  },
};
