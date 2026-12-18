import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import userReducer from "../../redux/userSlice";
import Step1SetUp from "../Step1SetUp";
import Step3Report from "../Step3Report";

vi.mock("../../api", () => ({
  default: { post: vi.fn(), put: vi.fn(), get: vi.fn() },
}));

function renderWithProviders(ui, credits = 100) {
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: {
      user: {
        userData: { id: "u-1", name: "Rohan", email: "rohan@example.com", credits, role: "user" },
        isAuthenticated: true,
        isLoading: false,
        error: null,
      },
    },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>{ui}</MemoryRouter>
    </Provider>,
  );
}

describe("Interview setup & report components", () => {
  it("validates manual setup fields and disables start when credits are below 50", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Step1SetUp onStart={vi.fn()} />, 20);

    await user.click(screen.getByRole("button", { name: /continue without resume/i }));
    const startBtn = screen.getByRole("button", { name: /start interview/i });
    expect(startBtn).toBeDisabled();
  });

  it("validates manual fields on blur and submits once required fields are filled", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    renderWithProviders(<Step1SetUp onStart={onStart} />, 100);

    await user.click(screen.getByRole("button", { name: /continue without resume/i }));
    const startBtn = screen.getByRole("button", { name: /start interview/i });
    expect(startBtn).toBeDisabled();

    const roleInput = screen.getByLabelText(/target role/i);
    await user.click(roleInput);
    await user.tab();

    expect(await screen.findByText(/role is required/i)).toBeInTheDocument();
    expect(screen.getByText(/experience level is required/i)).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();

    await user.type(roleInput, "Backend Engineer");
    await user.type(screen.getByLabelText(/experience level/i), "3 years");
    await user.type(screen.getByLabelText(/skills \/ topics/i), "Node.js, PostgreSQL");
    expect(startBtn).toBeEnabled();
  });

  it("renders Step3Report loading, error, empty, and full scored states", () => {
    const { rerender } = renderWithProviders(<Step3Report loading />);
    expect(screen.getByText(/loading interview report/i)).toBeInTheDocument();

    rerender(
      <Provider
        store={configureStore({
          reducer: { user: userReducer },
          preloadedState: { user: { userData: null, isAuthenticated: false, isLoading: false, error: null } },
        })}
      >
        <MemoryRouter>
          <Step3Report error="Report failed to load." />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByText(/report failed to load/i)).toBeInTheDocument();

    rerender(
      <Provider
        store={configureStore({
          reducer: { user: userReducer },
          preloadedState: { user: { userData: null, isAuthenticated: false, isLoading: false, error: null } },
        })}
      >
        <MemoryRouter>
          <Step3Report
            report={{
              role: "Backend Engineer",
              mode: "Technical",
              experience: "4 years",
              status: "complete",
              finalScore: "8.5",
              totalQuestions: 1,
              answeredQuestions: 1,
              durationSeconds: 125,
              questionWiseScore: [
                {
                  question: "Explain connection pooling.",
                  answer: "Reuses open DB connections.",
                  score: 8.5,
                  feedback: "Solid explanation.",
                  strengths: ["Clear"],
                  weaknesses: [],
                  suggestions: [],
                },
              ],
            }}
          />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByText("Backend Engineer")).toBeInTheDocument();
    expect(screen.getByText("Explain connection pooling.")).toBeInTheDocument();
  });
});
