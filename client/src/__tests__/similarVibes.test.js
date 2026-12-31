import { fireEvent, render, screen } from "@testing-library/react";
import ShowSimilarPosts from "../components/ShowSimilarPosts";
import { markVibeSeen, seenVibes } from "../utils/seenVibes";

jest.mock("react-router-dom", () => ({
  useNavigate: () => () => {},
  Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
}), { virtual: true });

const post = (id, topVibe, extra) => ({ id, title: id, content: "C", timestamp: 1, stats: { topVibe, views: 1200, chats: 0 }, ...extra });
const show = (posts, vibeCheck) => render(<ShowSimilarPosts similarPosts={posts} category="career" vibeCheck={vibeCheck} />);
const titles = () => screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);

beforeEach(() => localStorage.clear());

test("same reaction first, opened ones last, the rest behind a button", () => {
  markVibeSeen("b");
  show([post("a", "sad"), post("b", "funny"), post("c", null), post("d", "funny"), post("e", "sad"), post("f", "sad"), post("g", "sad")], { sad: 1, funny: 4 });
  expect(screen.getByText("Closest to this one")).toBeTruthy();
  expect(titles()).toEqual(["d", "a", "c", "e", "f"]);
  fireEvent.click(screen.getByText("Show 2 more"));
  expect(titles()).toEqual(["d", "a", "c", "e", "f", "g", "b"]);
});

test("nothing felt the same: the newest leads, without calling it the closest", () => {
  show([post("a", "sad"), post("b", null)], null);
  expect(titles()).toEqual(["a", "b"]);
  expect(screen.queryByText("Closest to this one")).toBeNull();
});

test("labels stay: price, 18+, Talos", () => {
  show([post("a", "sad"), post("b", "sad", { price: 5, isAdult: true }), post("c", "sad", { talos: "raat" })]);
  expect(screen.getByLabelText("Paid post, 5 coins")).toBeTruthy();
  expect(screen.getByText("18+")).toBeTruthy();
  expect(screen.getByText("TALOS")).toBeTruthy();
});

test("no similar Vibes: no section", () => {
  expect(show([]).container.innerHTML).toBe("");
});

test("remembers the last 200 opened Vibes, each once", () => {
  for (let i = 0; i < 205; i++) markVibeSeen(`v${i}`);
  markVibeSeen("v100");
  expect(seenVibes()).toHaveLength(200);
  expect(seenVibes().slice(0, 2)).toEqual(["v100", "v204"]);
});
