/*
  The Talos: made-up characters whose posts are written by Gemini and approved by the owner.
  They are always labelled, and never reply, chat or match Echoes.
  Names must match client/src/config/talos.js (a test there compares them).
*/
module.exports = {
  // The Gemini model that writes their posts. Change it here to switch.
  MODEL: "gemini-3.8-flash",
  // Posts are written automatically only on this project. On dev, the button on /talos writes them.
  AUTO_PROJECT: "mennist-4dda7",
  // When tomorrow's posts are written (India time)
  WRITE_AT: "0 19 * * *",
  PAGE: 10, // posts per request on a character's page
  REMEMBER: 20, // earlier openings sent to Gemini, so it doesn't repeat itself
  ECHO_SHOWN_MS: 41 * 60 * 60 * 1000, // how long Today's Echo stays up: the next one can be 40 hours away
  MAX_VIBE: 700,
  MAX_ECHO: 280,
  // They post with this made-up account id, which has no inbox: nothing is ever sent to it
  isTalosUid: (uid) => uid.startsWith("talos_"),
  // hour: when they post, India time. The order also decides whose turn the daily Echo is.
  CHARACTERS: {
    raat: {
      name: "Raat Wala",
      hour: 2,
      voice: "Works night shifts. Chai, empty roads, guards, chemists and trains after everyone sleeps. Calm, observant, dry humour.",
    },
    hostel: {
      name: "Hostel Room 12",
      hour: 18,
      voice: "A college hostel room. Exams, mess food, roommates, borrowed chargers, missing home. Funny first, soft at the end.",
    },
    halflove: {
      name: "Half Love Story",
      hour: 22,
      voice: "Crushes, breakups, messages typed and never sent. Tender and a little self-mocking, never bitter.",
    },
  },
};
