import { shortTime } from "../components/ChatItem";

jest.mock("react-router-dom", () => ({ Link: () => null }), { virtual: true });

test("chat list times: today, yesterday, this week, older", () => {
  const now = new Date(2026, 11, 7, 15, 0); // Mon 7 Dec 2026
  const at = (...a) => new Date(...a).getTime();
  expect(shortTime(at(2026, 11, 7, 9, 5), now)).toMatch(/9:05/);
  expect(shortTime(at(2026, 11, 6, 23, 59), now)).toBe("Yesterday");
  expect(shortTime(at(2026, 11, 3, 12), now)).toMatch(/Thu/);
  expect(shortTime(at(2026, 10, 16), now)).toMatch(/Nov 16/);
  expect(shortTime(at(2025, 10, 16), now)).toMatch(/2025/);
  expect(shortTime(null, now)).toBe("");
});
