import { render, screen } from "@testing-library/react";
import { TALOS } from "../config/talos";
import server from "../../../functions/config/talos";
import PostItem from "../components/PostItem";

jest.mock("react-router-dom", () => ({
  useNavigate: () => () => {},
  Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
}), { virtual: true });

const names = (list) => Object.fromEntries(Object.entries(list).map(([id, c]) => [id, c.name]));

test("the app and the server know the same characters", () => {
  expect(names(TALOS)).toEqual(names(server.CHARACTERS));
});

const card = (extra) => render(
  <PostItem post={{ id: "p", title: "T", content: "C", timestamp: 1, category: "love", stats: { views: 3, chats: 2, replies: 5 }, ...extra }} />
);

test("a character's card is tagged and counts replies, not chats", () => {
  card({ talos: "raat" });
  expect(screen.getByText("Raat Wala")).toBeTruthy();
  expect(screen.getByText("TALOS")).toBeTruthy();
  expect(screen.getByLabelText("5 replies")).toBeTruthy();
  expect(screen.queryByLabelText("2 chats")).toBeNull();
});

test("a member's card stays as it was", () => {
  card();
  expect(screen.queryByText("TALOS")).toBeNull();
  expect(screen.getByLabelText("2 chats")).toBeTruthy();
});
