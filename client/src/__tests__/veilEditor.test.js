import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AvatarEditor from "../components/Avatar/AvatarEditor";
import { DEFAULT_AVATAR } from "../components/Avatar/avatarOptions";

// Plain functions: CRA resets jest.fn() implementations before every test
const mockSaved = [];
jest.mock("../components/Avatar/avatarService", () => ({
  loadAvatar: () => Promise.resolve({ ...require("../components/Avatar/avatarOptions").DEFAULT_AVATAR }),
  saveAvatar: (a) => { mockSaved.push(a); return Promise.resolve(a); },
}));
// react-router 7 needs ESM resolution Jest lacks; a plain link is enough here
jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a> }));
jest.mock("../components/Coins/coinApi", () => ({
  fetchShop: () => Promise.resolve({ items: [] }),
  TIER_LABELS: {},
}));

const setup = async () => {
  const alert = jest.fn();
  render(<AvatarEditor chatId="c1" alert={alert} sessionExpired={jest.fn()} />);
  await screen.findByRole("button", { name: "Randomize" });
  return alert;
};

test("Save and Undo only work after a change, and Undo restores the saved look", async () => {
  await setup();
  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save).toBeDisabled();
  expect(screen.getByText("All changes saved")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Long waves/ }));
  expect(save).toBeEnabled();
  expect(screen.getAllByText("Unsaved changes").length).toBeGreaterThan(0);
  // The mobile save bar names what changed
  expect(document.querySelector(".veil-savebar-text").textContent).toBe("Unsaved changesHair");

  fireEvent.click(screen.getByRole("button", { name: "Undo changes" }));
  expect(save).toBeDisabled();
  expect(screen.getByRole("button", { name: /Short/ })).toHaveAttribute("aria-pressed", "true");
});

test("Saving sends the new look without server-only fields", async () => {
  const alert = await setup();
  fireEvent.click(screen.getByRole("button", { name: "Teal" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(alert).toHaveBeenCalledWith("Veil Profile Saved Successfully.", "success"));
  expect(mockSaved).toEqual([{ ...DEFAULT_AVATAR, hairColor: "#22A699", hairFx: null }]);
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
});
