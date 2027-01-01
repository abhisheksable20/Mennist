const {ask, checkContent} = require("../moderation/checkContent");
const {MATCH_TIMEOUT_MS} = require("../config/moderation");

const MATCHING = `
You also compare the new content, an Echo (a dream, fear or thought), with OTHER ECHOES that are already shared.
The verdict is only about the new content, never about the others.

Score how similar each other Echo is, from 0 to 100, by its events, people, places, actions, objects, emotions,
themes and overall meaning. They don't need the same words: "Being chased by a large black dog" and
"Running away from a frightening wolf" are similar, because the situation is. Sharing only something generic
(sleeping, being outside, seeing people, feeling happy or scared) is not similar.
100 = extremely similar, 75 = strongly, 50 = moderately, 25 = weakly, 0 = unrelated.

List only those that score 50 or more, at most 10, best first. If the verdict isn't OK or ADULT, list none.
`;

const MATCH_LIST = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {echoId: {type: "STRING"}, similarityScore: {type: "NUMBER"}},
    required: ["echoId", "similarityScore"],
  },
};

/*
  Check an Echo and find similar ones in one Gemini request.
  Returns {reason, adult, matches}; see checkContent for reason.
*/
const checkAndMatchEcho = async (echo, candidates) => {
  if (!candidates.length) return {...await checkContent({echo}), matches: []};
  const result = await ask([{text: `NEW CONTENT:\n${JSON.stringify({echo})}\n\nOTHER ECHOES:\n` +
    candidates.map((c) => JSON.stringify({echoId: c.echoId, echo: c.echo})).join("\n")}],
  {task: MATCHING, extra: {matches: MATCH_LIST}, timeout: MATCH_TIMEOUT_MS});
  // Gemini may have refused because of someone else's Echo: look at this one alone
  if (result.refused) return {...await checkContent({echo}), matches: []};
  return {...result, matches: formatEchoMatches(result.matches, candidates)};
};

const formatEchoMatches = (results, candidates) => {
  const byId = new Map(candidates.map((c) => [c.echoId, c]));
  return results.flatMap(({echoId, similarityScore}) => {
    const c = byId.get(echoId);
    if (!c) return [];
    byId.delete(echoId); // listed twice counts once
    const score = Math.round(Math.max(0, Math.min(100, Number(similarityScore) || 0)));
    return {...c, similarityScore: score};
  }).filter((m) => m.similarityScore >= 50).sort((a, b) => b.similarityScore - a.similarityScore).slice(0, 10);
};

module.exports = {checkAndMatchEcho};
