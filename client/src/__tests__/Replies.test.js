import { StrictMode } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import axios from "axios";
import Replies from "../components/Replies/Replies";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() }));
jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn(), Link: ({ children }) => <a href="/">{children}</a> }), { virtual: true });
let mockMe = "me";
const mockUpdate = jest.fn();
jest.mock("../internalDatabase/db", () => ({ db: { keys: { get: async () => (mockMe ? { chatId: mockMe } : undefined) }, chatUser: { update: (...a) => mockUpdate(...a) } } }));

const reply = (id, extra) => ({ id, chatId: `c-${id}`, text: `text ${id}`, at: 1, likes: 2, liked: false, mine: false, poster: false, hidden: false, ...extra });
const page = (...replies) => ({ data: { replies, avatars: {}, next: null } });
const show = (props) => render(
  <Replies postId="p" ownerChatId="writer" count={1} alert={jest.fn()} onReport={jest.fn()} {...props} />);

beforeEach(() => {
  mockMe = "me";
  localStorage.clear();
  jest.clearAllMocks();
  axios.get.mockImplementation(async (url) => url.includes("/avatar/") ? { data: { avatar: {} } } : page());
  global.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([{ isIntersecting: true }]); } disconnect() {} };
});
const listCalls = () => axios.get.mock.calls.filter(([url]) => url.endsWith("/replies"));

test("no replies: nothing is requested", async () => {
  show({ count: 0 });
  await screen.findByText(/No replies yet/);
  expect(listCalls()).toHaveLength(0);
});

test("visitors are asked to create a Veil, without a request", async () => {
  mockMe = null;
  show();
  await screen.findByText("Create your Veil");
  expect(listCalls()).toHaveLength(0);
});

test("turned off: hidden for readers, and the writer can turn them on", async () => {
  const { unmount } = show({ off: true });
  await screen.findByText("Replies are turned off for this Vibe.");
  expect(screen.queryByLabelText("Your reply")).toBeNull();
  unmount();
  mockMe = "writer";
  axios.put.mockResolvedValue({ data: { off: false } });
  show({ off: true });
  fireEvent.click(await screen.findByText("Turn on replies"));
  await screen.findByLabelText("Your reply");
  await waitFor(() => expect(listCalls()).toHaveLength(1)); // only once it's saved
});

test("the switch changes at once, says so when saved, and goes back if it fails", async () => {
  mockMe = "writer";
  const alert = jest.fn();
  let settle;
  axios.put.mockImplementation(() => new Promise((ok, no) => { settle = { ok, no }; }));
  show({ count: 0, alert });
  fireEvent.click(await screen.findByText("Turn off replies"));
  expect(screen.getByText(/Replies are off/)).toBeInTheDocument();
  expect(screen.getByText("Turning off…")).toBeDisabled();
  settle.ok({ data: { off: true } });
  fireEvent.click(await screen.findByText("Turn on replies"));
  expect(alert).toHaveBeenCalledWith("Replies are now off for this Vibe.", "success");
  expect(screen.queryByText(/Replies are off/)).toBeNull();
  settle.no({ response: { status: 500 } });
  await screen.findByText("Turn on replies");
  expect(alert).toHaveBeenLastCalledWith("Something went wrong!", "alert");
});

test("likes at once, one request for a double tap, and undone if it fails", async () => {
  axios.get.mockResolvedValue(page(reply("a", { answers: [] })));
  axios.put.mockRejectedValue({ response: { status: 500 } });
  show();
  const like = await screen.findByLabelText("Relate to this reply");
  fireEvent.click(like);
  expect(like).toHaveTextContent("3");
  fireEvent.click(like);
  expect(axios.put).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(like).toHaveTextContent("2"));
});

test("answers after the second open on tap; answering an answer stays in the thread", async () => {
  axios.get.mockResolvedValue(page(reply("a", { answers: [reply("b"), reply("c"), reply("d")] })));
  axios.post.mockResolvedValue({ data: reply("e", { mine: true }) });
  show();
  await screen.findByText("text c");
  expect(screen.queryByText("text d")).toBeNull();
  fireEvent.click(screen.getAllByText("Reply")[1]);
  const box = screen.getAllByLabelText("Your reply")[1];
  fireEvent.change(box, { target: { value: " hello " } });
  fireEvent.submit(box.closest("form"));
  await screen.findByText("text e");
  expect(axios.post).toHaveBeenCalledWith(expect.stringMatching(/posts\/p\/replies$/), { text: "hello", parent: "a", to: "b" });
  expect(screen.getByText("text d")).toBeInTheDocument();
});

test("a Veil can be hidden and shown again; reported replies start hidden", async () => {
  axios.get.mockResolvedValue(page(reply("a", { answers: [] }), reply("r", { hidden: true, answers: [] })));
  show();
  await screen.findByText("text a");
  expect(screen.queryByText("text r")).toBeNull();
  fireEvent.click(screen.getByLabelText("More options for this reply"));
  fireEvent.click(screen.getByText("Hide replies from this Veil"));
  expect(screen.queryByText("text a")).toBeNull();
  fireEvent.click(screen.getAllByText("Show")[0]);
  expect(screen.getByText("text a")).toBeInTheDocument();
});

// StrictMode mounts twice in development, which once left the first reply stuck on "Sending…"
test("the first reply on a post shows up and frees the box", async () => {
  axios.post.mockResolvedValue({ data: reply("n", { mine: true }) });
  render(<StrictMode><Replies postId="p" ownerChatId="writer" count={0} alert={jest.fn()} onReport={jest.fn()} /></StrictMode>);
  const box = await screen.findByLabelText("Your reply");
  fireEvent.change(box, { target: { value: "hello" } });
  fireEvent.submit(box.closest("form"));
  await screen.findByText("text n");
  await waitFor(() => expect(box).toHaveValue(""));
  expect(screen.queryByText("Sending…")).toBeNull();
});

test("changing the order asks once, and not again for the order already shown", async () => {
  axios.get.mockResolvedValue(page(reply("a", { answers: [] })));
  show({ count: 2 });
  await screen.findByText("text a");
  fireEvent.click(screen.getByText("Top"));
  expect(listCalls()).toHaveLength(1);
  fireEvent.click(screen.getByText("Newest"));
  expect(screen.getByText("Newest")).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(listCalls()).toHaveLength(2));
  expect(listCalls()[1][1].params.sort).toBe("new");
});

test("blocking someone from their reply also marks your chat with them as blocked", async () => {
  axios.get.mockImplementation(async (url) => url.includes("/avatar/") ? { data: { avatar: {} } } : page(reply("a", { answers: [] })));
  axios.post.mockResolvedValue({ data: {} });
  mockUpdate.mockResolvedValue(1);
  show();
  fireEvent.click(await screen.findByLabelText("More options for this reply"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Block" }));
  fireEvent.click(screen.getByRole("button", { name: /^Block/ }));
  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("c-a", { blocked: true }));
  await waitFor(() => expect(screen.queryByText("text a")).toBeNull());
});

test("an 18+ reply is shown with its tag", async () => {
  axios.get.mockImplementation(async (url) => url.includes("/avatar/") ? { data: { avatar: {} } } : page(reply("a", { adult: true, answers: [] })));
  show();
  await screen.findByText("text a");
  expect(screen.getByText("18+")).toBeTruthy();
});
