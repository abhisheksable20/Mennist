// The Talos: made-up characters who post on Mennist. Their looks live here, so showing one costs no request.
// Names must match functions/config/talos.js (checked by __tests__/talos.test.js).
const look = (parts) => ({ version: 1, tier: "legendary", ...parts });

export const TALOS = {
  raat: {
    name: "Raat Wala",
    bio: "Night shifts, chai, and the city after everyone sleeps.",
    avatar: look({ style: "masculine", skin: "skin-04", eyes: "eyes-01", set: "ninja" }),
  },
  hostel: {
    name: "Hostel Room 12",
    bio: "Exams, mess food, and missing home.",
    avatar: look({ style: "neutral", skin: "skin-03", hair: "hair-04", hairColor: "#5A3825", eyes: "eyes-04", mouth: "mouth-03", set: "stargazer" }),
  },
  halflove: {
    name: "Half Love Story",
    bio: "Crushes, breakups, and messages never sent.",
    avatar: look({ style: "feminine", skin: "skin-02", mouth: "mouth-04", set: "neoncat" }),
  },
};
