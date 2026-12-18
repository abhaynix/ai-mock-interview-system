import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userReducer from "../../redux/userSlice";

const mockPost = vi.fn();
vi.mock("../../api", () => ({
  default: { post: (...args) => mockPost(...args) },
}));

const mockSignInWithPopup = vi.fn();
vi.mock("firebase/auth", () => ({
  signInWithPopup: (...args) => mockSignInWithPopup(...args),
}));

let mockFirebaseConfigured = false;
vi.mock("../../config", () => ({
  appConfig: { brandName: "PrepVisor" },
  get isFirebaseConfigured() {
    return mockFirebaseConfigured;
  },
}));

vi.mock("../../utils/firebase", () => ({
  auth: {},
  provider: {},
}));

const { default: Auth } = await import("../../pages/Auth");

function renderAuth(initialState = {}) {
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: {
      user: {
        userData: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
        ...initialState,
      },
    },
  });
  return {
    store,
    ...render(
      <Provider store={store}>
        <MemoryRouter initialEntries={["/auth"]}>
          <Auth />
        </MemoryRouter>
      </Provider>,
    ),
  };
}

describe("Auth page", () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockSignInWithPopup.mockReset();
    mockFirebaseConfigured = false;
  });

  it("renders Demo button when Firebase is unconfigured and Google button when configured", () => {
    const { unmount } = renderAuth();
    expect(screen.getByRole("button", { name: /continue with demo account/i })).toBeInTheDocument();
    unmount();

    mockFirebaseConfigured = true;
    renderAuth();
    expect(screen.getByRole("button", { name: /continue with google/i })).toBeInTheDocument();
  });

  it("prevents duplicate requests on rapid double-click and shows immediate loading feedback", async () => {
    let resolveLogin;
    mockPost.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLogin = resolve;
        }),
    );

    const user = userEvent.setup();
    const { store } = renderAuth();
    const button = screen.getByRole("button", { name: /continue with demo account/i });

    await user.dblClick(button);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith("/api/auth/demo", {});
    expect(screen.getByText(/signing you in/i)).toBeInTheDocument();

    resolveLogin({ data: { id: "u-1", name: "Alex", email: "alex@example.com", role: "user", credits: 150 } });
    await waitFor(() => {
      expect(store.getState().user.isAuthenticated).toBe(true);
    });
  });

  it("shows an accessible error alert when sign-in fails", async () => {
    mockPost.mockRejectedValueOnce({
      response: { status: 500, data: { message: "Authentication failed. Please try again." } },
    });

    const user = userEvent.setup();
    renderAuth();
    await user.click(screen.getByRole("button", { name: /continue with demo account/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/authentication failed/i);
  });
});
