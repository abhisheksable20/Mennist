const {GoogleGenAI} = require("@google/genai");
const {CATEGORIES, MAX_TITLE} = require("../config/posts");
const cfg = require("../config/talos");

const buildPrompt = (wanted, recent) => `
You write short posts for Mennist, an anonymous Indian app where people share feelings and dreams.
Each post belongs to a fictional character. Readers know the characters are made up.

Language: natural Hinglish in Latin letters, mixed the way young Indians text. Simple words.
Style: one small, specific moment instead of general wisdom. Short sentences. A strong first line. A quiet or funny last line.
A Vibe may end with one easy question to the reader, but not every time.
A Vibe has a title (at most ${MAX_TITLE} characters) and a text of 40 to 90 words, in 2 or 3 short paragraphs.
An Echo is a strange, dream-like memory of 15 to 40 words that starts with "I dreamed" or drops straight into the dream. It has no title.

Never include: real people, brands or places that can be identified, politics, religion, caste, sexual content, violence,
self-harm, drugs, medical or money advice, insults, links, hashtags, emoji, or requests to chat or follow.
Never claim that the story is true, and never address one particular reader.

Write exactly one post for each of these:
${wanted.map(({who, kind}) => `
ID: ${who}
KIND: ${kind === "echo" ? "Echo" : "Vibe"}
CHARACTER: ${cfg.CHARACTERS[who].name}. ${cfg.CHARACTERS[who].voice}
ALREADY USED (pick a different subject): ${(recent[who] || []).join(" | ") || "nothing yet"}`).join("\n")}
`;

// Keeps only what fits the app. Returns {who: {text, title?, category?}}
const usable = (items, wanted) => {
  const out = {};
  for (const {who, kind} of wanted) {
    const item = items.find((i) => i && i.id === who);
    const text = String((item && item.text) || "").trim();
    const title = String((item && item.title) || "").trim();
    const echo = kind === "echo";
    const fits = text.length >= 20 && text.length <= (echo ? cfg.MAX_ECHO : cfg.MAX_VIBE) &&
      (echo || (title.length >= 3 && title.length <= MAX_TITLE)) && !/https?:|www\.|[@#]\w/i.test(`${title} ${text}`);
    if (!fits) {
      console.error(`Talos post for ${who} left out: it doesn't fit the limits`);
      continue;
    }
    const category = String(item.category || "").toLowerCase();
    out[who] = echo ? {text} : {title, text, category: CATEGORIES.some((c) => c.toLowerCase() === category) ? category : "other"};
  }
  return out;
};

// One request for all of them
module.exports = async (wanted, recent) => {
  const ai = new GoogleGenAI({apiKey: process.env.GEMINI_API_KEY});
  const response = await ai.models.generateContent({
    model: cfg.MODEL,
    contents: buildPrompt(wanted, recent),
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            id: {type: "STRING", enum: wanted.map(({who}) => who)},
            title: {type: "STRING"},
            text: {type: "STRING"},
            category: {type: "STRING", enum: CATEGORIES},
          },
          required: ["id", "text", "category"],
        },
      },
    },
  });
  return usable(JSON.parse(response.text), wanted);
};
