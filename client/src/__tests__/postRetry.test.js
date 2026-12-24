import { useContext } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import axios from "axios";
import PostState from "../context/posts/PostState";
import PostingContext from "../context/posts/postingContext";
import { uploadVideo } from "../utils/postVideo";

jest.mock("axios", () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock("../utils/postVideo", () => ({ uploadVideo: jest.fn() }));
jest.mock("../utils/postPhotos", () => ({ uploadPhotos: jest.fn() }));

function Probe() {
  const { posting, startPosting } = useContext(PostingContext);
  return (
    <>
      <p>{posting ? posting.status : "none"}</p>
      <button onClick={() => startPosting({ title: "t", content: "c", video: {}, thumb: "blob:x" })}>post</button>
      <button onClick={() => startPosting()}>retry</button>
    </>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  URL.revokeObjectURL = jest.fn();
  uploadVideo.mockResolvedValue({ draft: "d1" });
  render(<PostState><Probe /></PostState>);
});

test("a lost answer: trying again sends the same draft without a second upload", async () => {
  axios.post.mockRejectedValueOnce(new Error("Network Error"))
    .mockRejectedValueOnce({ response: { status: 409, data: { code: "DRAFT_USED" } } });
  fireEvent.click(screen.getByText("post"));
  await screen.findByText("failed");
  fireEvent.click(screen.getByText("retry"));
  await screen.findByText("processing"); // it was already posted
  expect(uploadVideo).toHaveBeenCalledTimes(1);
  expect(axios.post.mock.calls.map(([, data]) => data.draft)).toEqual(["d1", "d1"]);
});

test("an expired draft is uploaded again", async () => {
  axios.post.mockRejectedValueOnce({ response: { status: 400, data: { code: "BAD_DRAFT", message: "expired" } } })
    .mockResolvedValueOnce({ data: { processing: true } });
  fireEvent.click(screen.getByText("post"));
  await screen.findByText("failed");
  fireEvent.click(screen.getByText("retry"));
  await screen.findByText("processing");
  expect(uploadVideo).toHaveBeenCalledTimes(2);
});
