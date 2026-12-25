import { echoStatus } from "../utils/echoStatus";

test("echo cards say what the status means", () => {
  expect(echoStatus("completed", 3).label).toBe("3 matches");
  expect(echoStatus("completed", 1).label).toBe("1 match");
  expect(echoStatus("completed", 0).label).toBe("No matches yet");
  expect(echoStatus("completed").label).toBe("See matches"); // matched before the count was saved
  expect(echoStatus("processing", 3).label).toBe("Finding matches"); // a rematch keeps the old count until it ends
  expect(echoStatus("failed", 3).label).toBe("Matching failed");
});
