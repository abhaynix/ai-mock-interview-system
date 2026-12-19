import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userReducer from "../../redux/userSlice";

const mockDelete = vi.fn();
vi.mock("../../api", () => ({
  default: { delete: (...args) => mockDelete(...args) },
}));

vi.mock("../../utils/firebase", () => ({
  auth: null,
}));

const mockToastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: { success: (...args) => mockToastSuccess(...args), error: vi.fn() },
}));

const { default: DeleteAccountDialog } = await import("../DeleteAccountDialog");

const ACCOUNT_EMAIL = "User@Example.com";

function renderDialog({ email = ACCOUNT_EMAIL } = {}) {
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: {
      user: {
        userData: { id: "u-1", name: "User", email, credits: 100, role: "user" },
        isAuthenticated: true,
        isLoading: false,
        error: null,
      },
    },
  });
  return {
    store,
    ...render(
      <Provider store={store}>
        <MemoryRouter initialEntries={["/settings"]}>
          <DeleteAccountDialog />
        </MemoryRouter>
      </Provider>,
    ),
  };
}

const openDialog = (user) => user.click(screen.getByRole("button", { name: /^delete account$/i }));
const step1Title = /are you sure you really want to delete your account\?/i;
const step3Title = /this is your final confirmation\. permanently delete your account\?/i;

async function advanceToEmailStep(user) {
  await openDialog(user);
  await user.click(await screen.findByRole("button", { name: /yes, continue/i }));
  return screen.findByLabelText(/registered email address/i);
}

async function advanceToFinalStep(user, typed = "user@example.com") {
  const input = await advanceToEmailStep(user);
  await user.type(input, typed);
  await user.click(screen.getByRole("button", { name: /^continue$/i }));
  await screen.findByText(step3Title);
}

describe("DeleteAccountDialog", () => {
  beforeEach(() => {
    mockDelete.mockReset();
    mockToastSuccess.mockReset();
  });

  it("step 1 warns that deletion is permanent and moves on only after 'Yes, continue'", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDialog(user);
    expect(await screen.findByText(step1Title)).toBeInTheDocument();
    expect(screen.getByText(/permanent and cannot be undone/i)).toBeInTheDocument();
    expect(screen.getByText(/step 1 of 3/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/registered email address/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /yes, continue/i }));
    expect(await screen.findByLabelText(/registered email address/i)).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("Cancel on step 1 closes the modal without calling the API", async () => {
    const user = userEvent.setup();
    renderDialog();

    await openDialog(user);
    await user.click(await screen.findByRole("button", { name: /^cancel$/i }));

    await waitFor(() => expect(screen.queryByText(step1Title)).not.toBeInTheDocument());
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("step 2 keeps Continue disabled and shows an inline error until the email matches", async () => {
    const user = userEvent.setup();
    renderDialog();

    const input = await advanceToEmailStep(user);
    const continueButton = screen.getByRole("button", { name: /^continue$/i });

    // Nothing typed: disabled, and no error yet
    expect(continueButton).toBeDisabled();
    expect(screen.queryByText(/email does not match your current account/i)).not.toBeInTheDocument();

    await user.type(input, "other@example.com");
    expect(continueButton).toBeDisabled();
    expect(screen.getByText(/email does not match your current account/i)).toBeInTheDocument();

    // A partial match is still a mismatch
    await user.clear(input);
    await user.type(input, "user@example.co");
    expect(continueButton).toBeDisabled();

    // Case and surrounding spaces do not matter
    await user.clear(input);
    await user.type(input, "  USER@example.COM ");
    expect(continueButton).toBeEnabled();
    expect(screen.queryByText(/email does not match your current account/i)).not.toBeInTheDocument();
  });

  it("step 2 cannot advance with Enter while the email is wrong", async () => {
    const user = userEvent.setup();
    renderDialog();

    const input = await advanceToEmailStep(user);
    await user.type(input, "wrong@example.com{Enter}");

    expect(screen.queryByText(step3Title)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/registered email address/i)).toBeInTheDocument();
  });

  it("step 2 stays blocked when the account has no readable email", async () => {
    const user = userEvent.setup();
    renderDialog({ email: "" });

    const input = await advanceToEmailStep(user);
    await user.type(input, "anything@example.com");

    expect(screen.getByRole("button", { name: /^continue$/i })).toBeDisabled();
    expect(screen.getByText(/could not read the email on your account/i)).toBeInTheDocument();
  });

  it("Cancel on step 2 closes the modal and the next open starts again at step 1", async () => {
    const user = userEvent.setup();
    renderDialog();

    const input = await advanceToEmailStep(user);
    await user.type(input, "user@example.com");
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    await waitFor(() => expect(screen.queryByLabelText(/registered email address/i)).not.toBeInTheDocument());

    await openDialog(user);
    expect(await screen.findByText(step1Title)).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("'No, keep my account' on step 3 closes without deleting and resets the flow", async () => {
    const user = userEvent.setup();
    renderDialog();

    await advanceToFinalStep(user);
    await user.click(screen.getByRole("button", { name: /no, keep my account/i }));
    await waitFor(() => expect(screen.queryByText(step3Title)).not.toBeInTheDocument());
    expect(mockDelete).not.toHaveBeenCalled();

    await openDialog(user);
    expect(await screen.findByText(step1Title)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /yes, continue/i }));
    // The earlier email was cleared
    expect(await screen.findByLabelText(/registered email address/i)).toHaveValue("");
  });

  it("step 3 sends the typed email, then clears state, shows a toast and leaves the page", async () => {
    mockDelete.mockResolvedValueOnce({ data: { message: "Account deleted." } });
    const user = userEvent.setup();
    const { store } = renderDialog();

    await advanceToFinalStep(user, "  user@example.com ");
    await user.click(screen.getByRole("button", { name: /yes, delete my account/i }));

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledTimes(1);
      expect(mockDelete).toHaveBeenCalledWith("/api/user/account", {
        data: { email: "user@example.com" },
      });
      expect(store.getState().user.isAuthenticated).toBe(false);
      expect(store.getState().user.userData).toBeNull();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith(expect.stringMatching(/account has been deleted/i));
  });

  it("disables the final buttons while deleting so the request cannot be sent twice", async () => {
    let resolveDelete;
    mockDelete.mockReturnValueOnce(new Promise((resolve) => (resolveDelete = resolve)));
    const user = userEvent.setup();
    renderDialog();

    await advanceToFinalStep(user);
    const deleteButton = screen.getByRole("button", { name: /yes, delete my account/i });
    await user.click(deleteButton);

    const busy = await screen.findByRole("button", { name: /deleting/i });
    expect(busy).toBeDisabled();
    expect(screen.getByRole("button", { name: /no, keep my account/i })).toBeDisabled();

    await user.click(busy);
    await user.keyboard("{Escape}");
    expect(mockDelete).toHaveBeenCalledTimes(1);
    // Escape cannot dismiss the dialog while the request runs
    expect(screen.getByText(step3Title)).toBeInTheDocument();

    resolveDelete({ data: { message: "Account deleted." } });
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled());
  });

  it("shows a server failure inside the modal, keeps the account signed in and allows a retry", async () => {
    mockDelete
      .mockRejectedValueOnce({ response: { status: 500, data: { message: "Could not delete your account. Please try again." } } })
      .mockResolvedValueOnce({ data: { message: "Account deleted." } });
    const user = userEvent.setup();
    const { store } = renderDialog();

    await advanceToFinalStep(user);
    await user.click(screen.getByRole("button", { name: /yes, delete my account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not delete your account/i);
    expect(screen.getByText(step3Title)).toBeInTheDocument();
    expect(store.getState().user.isAuthenticated).toBe(true);
    expect(mockToastSuccess).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /yes, delete my account/i }));
    await waitFor(() => expect(store.getState().user.isAuthenticated).toBe(false));
    expect(mockDelete).toHaveBeenCalledTimes(2);
  });

  it("shows a network failure inside the modal without crashing", async () => {
    mockDelete.mockRejectedValueOnce(new Error("Network Error"));
    const user = userEvent.setup();
    renderDialog();

    await advanceToFinalStep(user);
    await user.click(screen.getByRole("button", { name: /yes, delete my account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/check your connection and try again/i);
  });

  it("sends the user back to the email step when the server rejects the email", async () => {
    mockDelete.mockRejectedValueOnce({
      response: { status: 400, data: { message: "Email does not match your current account." } },
    });
    const user = userEvent.setup();
    const { store } = renderDialog();

    await advanceToFinalStep(user);
    await user.click(screen.getByRole("button", { name: /yes, delete my account/i }));

    expect(await screen.findByLabelText(/registered email address/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/email does not match your current account/i);
    expect(store.getState().user.isAuthenticated).toBe(true);
  });
});
