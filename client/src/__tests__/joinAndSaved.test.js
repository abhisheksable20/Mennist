import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import axios from "axios";
import PostItem from "../components/PostItem";
import JoinPanel from "../components/JoinPanel";
import ChatsContext from "../context/chats/chatsContext";

jest.mock("axios", () => ({ post: jest.fn() }));
jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(), useLocation: () => ({ pathname: "/post/1" }), Link: ({ children }) => <a href="/">{children}</a>,
}), { virtual: true });
jest.mock("@fingerprintjs/fingerprintjs", () => ({ load: async () => ({ get: async () => ({ visitorId: "v" }) }) }));
jest.mock("../crypto/keyManager", () => ({ generateKeyPair: jest.fn(), answerLoginChallenge: jest.fn() }));
jest.mock("../internalDatabase/UserData", () => ({ deleteUserInternalData: async () => {} }));
jest.mock("../internalDatabase/db", () => ({ db: { keys: { get: async () => ({ publicKey: "p", privateKey: "s", chatId: "c" }) } } }));

test("a saved Talos post keeps its tag, a member's post has none", () => {
  const post = { id: "1", title: "T", content: "C", timestamp: 1 };
  const { rerender } = render(<PostItem post={{ ...post, talos: "raat" }} />);
  expect(screen.getByText("TALOS")).toBeTruthy();
  rerender(<PostItem post={post} />);
  expect(screen.queryByText("TALOS")).toBeNull();
});

test("an account moved to another device gets the normal join window", async () => {
  axios.post.mockRejectedValue({ response: { status: 403, data: { code: "KEY_REPLACED" } } });
  const Page = () => {
    const [me, setMe] = useState("c");
    return <JoinPanel to="like" returning={!!me} alert={() => {}} onJoined={() => {}} onReplaced={() => setMe(null)} onClose={() => {}} />;
  };
  render(<ChatsContext.Provider value={{ loadPrivacy: async () => {} }}><Page /></ChatsContext.Provider>);
  fireEvent.click(screen.getByText("Continue"));
  await waitFor(() => expect(screen.getByText("I have a recovery key")).toBeTruthy());
  expect(screen.queryByText("Continue")).toBeNull();
});
