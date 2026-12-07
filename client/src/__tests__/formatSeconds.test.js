import { formatSeconds } from "../utils/postVideo";

test("video length badge rounds once, so just-under-a-minute clips read 1:00", () => {
  expect(formatSeconds(0)).toBe("0:00");
  expect(formatSeconds(9.4)).toBe("0:09");
  expect(formatSeconds(59.4)).toBe("0:59");
  expect(formatSeconds(59.7)).toBe("1:00");
  expect(formatSeconds(60.4)).toBe("1:00");
  expect(formatSeconds(119.6)).toBe("2:00");
});
