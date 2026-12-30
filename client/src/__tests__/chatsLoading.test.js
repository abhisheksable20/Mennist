import { act, render, screen } from "@testing-library/react";
import ChatsPage from "../components/ChatsPage";
import ChatsContext from "../context/chats/chatsContext";

jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn(), Link: ({ children }) => <a href="/">{children}</a> }), { virtual: true });
jest.mock("../internalDatabase/db", () => ({ db: {} }));
jest.mock("../components/BlockUserModal", () => () => null);
jest.mock("../utils/blockUser", () => ({}));
jest.mock("../components/ChatItem", () => () => null);
jest.mock("../components/ChatFeatureAlert", () => () => null);
jest.mock("../components/DeleteChatComponent", () => () => null);

test("'NO CHATS' waits until the server has answered", async () => {
  let answer;
  const fetchAllChats = () => new Promise((resolve) => { answer = resolve; });
  render(<ChatsContext.Provider value={{ fetchAllChats, allMessages: [], chatFlag: true }}><ChatsPage /></ChatsContext.Provider>);
  expect(screen.queryByText("NO CHATS")).toBeNull();
  expect(screen.getByRole("status")).toBeTruthy();
  await act(async () => answer());
  expect(screen.getByText("NO CHATS")).toBeTruthy();
});
