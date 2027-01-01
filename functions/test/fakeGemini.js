// Loaded before every suite (test/run.js): Gemini never gets a real request.
// global.gemini.answer(text, request) returns what it "says"; without one, everything is fine to share.
const genaiPath = require.resolve("@google/genai");
const fake = global.gemini = {asked: [], answer: null};
const OK = {verdict: "OK", category: "Other", matches: []};

require(genaiPath);
require.cache[genaiPath].exports = {GoogleGenAI: class {
  constructor() {
    this.models = {generateContent: async (request) => {
      fake.asked.push(request);
      const text = request.contents[0].parts.map((p) => p.text || "").join("");
      const answer = fake.answer ? await fake.answer(text, request) : null;
      if (answer && answer.promptFeedback) return answer;
      return {text: JSON.stringify({...OK, ...answer}), candidates: [{finishReason: "STOP"}]};
    }};
  }
}};
