import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userReducer from "../../redux/userSlice";

const mockGet = vi.fn();
vi.mock("../../api", () => ({
  default: { get: (...args) => mockGet(...args) },
}));

const { default: Dashboard } = await import("../../pages/Dashboard");

function renderDashboard(credits = 100) {
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: {
      user: {
        userData: { id: "u-1", name: "Priya", email: "priya@example.com", credits, role: "user" },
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
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </Provider>,
    ),
  };
}

describe("Dashboard page", () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it("shows loading state then metrics and fetches /api/interview/dashboard only once even when credits update", async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        credits: 250,
        completedInterviews: 3,
        totalInterviews: 4,
        averageScore: 8.4,
        recent: [
          {
            _id: "iv-1",
            role: "Frontend Engineer",
            mode: "Technical",
            status: "complete",
            finalScore: 8.5,
            createdAt: "2026-12-10T10:00:00Z",
          },
        ],
      },
    });

    const { store } = renderDashboard(100);
    expect(screen.getByText(/loading your dashboard/i)).toBeInTheDocument();

    expect(await screen.findByText("Frontend Engineer")).toBeInTheDocument();
    expect(screen.getByText("250")).toBeInTheDocument();
    expect(screen.getByText("8.4/10")).toBeInTheDocument();

    await waitFor(() => {
      expect(store.getState().user.userData.credits).toBe(250);
    });
    // Regression guard: updating credits in Redux must NOT trigger a second dashboard fetch
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith("/api/interview/dashboard");
  });

  it("renders empty state when there are no recent interviews", async () => {
    mockGet.mockResolvedValueOnce({
      data: { credits: 100, completedInterviews: 0, totalInterviews: 0, averageScore: 0, recent: [] },
    });

    renderDashboard();
    expect(await screen.findByText(/no interviews yet/i)).toBeInTheDocument();
  });

  it("renders error state when the dashboard request fails", async () => {
    mockGet.mockRejectedValueOnce(new Error("Network error"));

    renderDashboard();
    expect(await screen.findByText(/could not load your interview summary/i)).toBeInTheDocument();
  });
});
