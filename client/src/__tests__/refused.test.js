import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import axios from "axios";
import PostState from "../context/posts/PostState";
import PostingContext from "../context/posts/postingContext";
import PostContext from "../context/posts/postContext";
import PostingCard from "../components/PostingCard";
import ReplyForm from "../components/Replies/ReplyForm";
import { uploadPhotos } from "../utils/postPhotos";
import { echoStatus } from "../utils/echoStatus";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock("../utils/postVideo", () => ({ uploadVideo: jest.fn() }));
jest.mock("../utils/postPhotos", () => ({ uploadPhotos: jest.fn() }));
jest.mock("../components/Coins/useMyAvatar", () => () => [null]);

beforeEach(() => { URL.revokeObjectURL = jest.fn(); });

test("a refused vibe with photos says why and gives the text back", async () => {
  uploadPhotos.mockResolvedValue({ draft: "d1" });
  axios.post.mockRejectedValue({ response: { status: 422, data: { code: "REFUSED", message: "No threats." } } });
  render(
    <PostState>
      <PostingContext.Consumer>{({ startPosting }) => (
        <button onClick={() => startPosting({ title: "T", content: "my words", files: [{}], thumb: "blob:x" })}>post</button>
      )}</PostingContext.Consumer>
      <PostContext.Consumer>{({ content }) => <p data-testid="box">{content.content}</p>}</PostContext.Consumer>
      <PostingCard />
    </PostState>
  );
  fireEvent.click(screen.getByText("post"));
  await screen.findByText("No threats.");
  expect(screen.queryByText("Try again")).toBeNull();
  fireEvent.click(screen.getByText("Edit text"));
  expect(screen.getByTestId("box").textContent).toBe("my words");
  expect(mockNavigate).toHaveBeenCalledWith("/submit-secret");
  expect(screen.queryByText("No threats.")).toBeNull();
});

test("a reply that sounds like a cry for help shows who to call, and keeps the text", async () => {
  render(<ReplyForm onSend={async () => ({ code: "CARE", message: "x" })} />);
  const box = screen.getByLabelText("Your reply");
  fireEvent.change(box, { target: { value: "I can't go on" } });
  fireEvent.click(screen.getByText("Send"));
  expect((await screen.findByText(/14416/)).getAttribute("href")).toBe("tel:14416");
  expect(box.value).toBe("I can't go on");
  await waitFor(() => expect(screen.getByText("Send")).toBeTruthy());
});

test("an Echo that isn't shared says so on its card", () => {
  expect(echoStatus("blocked").label).toBe("Only you can see this");
});
