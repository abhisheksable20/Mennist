import { render, screen, waitFor } from "@testing-library/react";
import axios from "axios";
import TalosApproval from "../components/Talos/TalosApproval";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ Link: ({ children }) => <a href="/">{children}</a>, useNavigate: () => mockNavigate }), { virtual: true });
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn(), put: jest.fn() } }));
jest.mock("../internalDatabase/db", () => ({ db: { keys: { get: () => Promise.resolve({ chatId: "my.own.code" }) } } }));

const open = (status, data) => {
  mockNavigate.mockClear();
  axios.get.mockRejectedValue({ response: { status, data } });
  render(<TalosApproval alert={() => {}} />);
};

test("signed out: the start page, not page not found", async () => {
  open(401, { error: "Session expired" });
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/setup-user", { replace: true }));
  expect(screen.queryByText("Page not found")).toBeNull();
});

test("no owner yet: this account's code", async () => {
  open(403, { code: "NO_OWNER" });
  expect(await screen.findByText("my.own.code")).toBeTruthy();
});

test("another account is the owner: page not found", async () => {
  open(403, { code: "NOT_OWNER" });
  expect(await screen.findByText("Page not found")).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();
});
