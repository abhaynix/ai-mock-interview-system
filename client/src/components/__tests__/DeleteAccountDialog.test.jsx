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

const { default: DeleteAccountDialog } = await import("../DeleteAccountDialog");

function renderDialog() {
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: {
      user: {
        userData: { id: "u-1", name: "User", email: "user@example.com", credits: 100, role: "user" },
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

describe("DeleteAccountDialog", () => {
  beforeEach(() => {
    mockDelete.mockReset();
  });

  it("requires exact DELETE confirmation before calling DELETE /api/user/account and clearing state", async () => {
    mockDelete.mockResolvedValueOnce({ data: { message: "Account deleted." } });
    const user = userEvent.setup();
    const { store } = renderDialog();

    await user.click(screen.getByRole("button", { name: /delete account/i }));
    const confirmButton = await screen.findByRole("button", { name: /delete forever/i });
    expect(confirmButton).toBeDisabled();

    const input = screen.getByLabelText(/type delete to confirm/i);
    await user.type(input, "DEL");
    expect(confirmButton).toBeDisabled();

    await user.type(input, "ETE");
    expect(confirmButton).toBeEnabled();

    await user.click(confirmButton);
    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith("/api/user/account", {
        data: { confirmation: "DELETE" },
      });
      expect(store.getState().user.isAuthenticated).toBe(false);
    });
  });

  it("displays an error message if account deletion fails", async () => {
    mockDelete.mockRejectedValueOnce({
      response: { status: 403, data: { message: "Admin accounts cannot be deleted here." } },
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole("button", { name: /delete account/i }));
    await user.type(await screen.findByLabelText(/type delete to confirm/i), "DELETE");
    await user.click(screen.getByRole("button", { name: /delete forever/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/admin accounts cannot be deleted here/i);
  });
});
