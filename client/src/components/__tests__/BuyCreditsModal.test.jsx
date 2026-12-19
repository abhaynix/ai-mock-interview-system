import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import userReducer from "../../redux/userSlice";

const mockGet = vi.fn();
const mockPost = vi.fn();
vi.mock("../../api", () => ({
  default: {
    get: (...args) => mockGet(...args),
    post: (...args) => mockPost(...args),
  },
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastInfo = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args) => mockToastSuccess(...args),
    error: (...args) => mockToastError(...args),
    info: (...args) => mockToastInfo(...args),
  },
}));

const { default: BuyCreditsModal } = await import("../BuyCreditsModal");

const TEST_PACK = {
  id: "starter",
  name: "Starter Pack",
  credits: 100,
  amountPaise: 9900,
  amountInr: 99,
  currency: "INR",
  description: "2 full AI mock interview sessions",
  highlight: false,
};

function renderModal(credits = 100, onClose = vi.fn()) {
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
    onClose,
    ...render(
      <Provider store={store}>
        <MemoryRouter>
          <BuyCreditsModal onClose={onClose} />
        </MemoryRouter>
      </Provider>,
    ),
  };
}

describe("BuyCreditsModal", () => {
  let lastOptions;
  let eventHandlers;
  let mockOpen;

  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
    mockToastSuccess.mockReset();
    mockToastError.mockReset();
    mockToastInfo.mockReset();
    lastOptions = null;
    eventHandlers = {};
    mockOpen = vi.fn();

    window.Razorpay = vi.fn(function RazorpayMock(options) {
      lastOptions = options;
      return {
        on: (event, cb) => {
          eventHandlers[event] = cb;
        },
        open: mockOpen,
      };
    });

    mockGet.mockResolvedValue({
      data: {
        configured: true,
        keyId: "rzp_test_placeholder",
        packs: [TEST_PACK],
      },
    });
  });

  afterEach(() => {
    delete window.Razorpay;
  });

  it("shows Test Mode badge, opens Checkout, verifies payment, and updates credits in Redux", async () => {
    const user = userEvent.setup();
    const { store, onClose } = renderModal(100);

    expect(await screen.findByText("Starter Pack")).toBeInTheDocument();
    expect(screen.getByText("Test Mode")).toBeInTheDocument();

    mockPost
      .mockResolvedValueOnce({
        data: {
          orderId: "order_test_1",
          amount: 9900,
          currency: "INR",
          keyId: "rzp_test_placeholder",
        },
      })
      .mockResolvedValueOnce({
        data: {
          verified: true,
          alreadyProcessed: false,
          credits: 200,
          creditsAdded: 100,
        },
      });

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));

    await waitFor(() => {
      expect(mockOpen).toHaveBeenCalledTimes(1);
    });
    expect(mockPost).toHaveBeenCalledWith("/api/payment/create-order", { packId: "starter" });
    expect(lastOptions.order_id).toBe("order_test_1");
    expect(lastOptions.key).toBe("rzp_test_placeholder");

    await act(async () => {
      await lastOptions.handler({
        razorpay_order_id: "order_test_1",
        razorpay_payment_id: "pay_test_1",
        razorpay_signature: "sig_test_1",
      });
    });

    expect(mockPost).toHaveBeenCalledWith("/api/payment/verify", {
      razorpay_order_id: "order_test_1",
      razorpay_payment_id: "pay_test_1",
      razorpay_signature: "sig_test_1",
    });
    expect(store.getState().user.userData.credits).toBe(200);
    expect(mockToastSuccess).toHaveBeenCalledWith(
      expect.stringContaining("+100 credits added"),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows already-up-to-date message when verify returns alreadyProcessed", async () => {
    const user = userEvent.setup();
    renderModal(200);
    await screen.findByText("Starter Pack");

    mockPost
      .mockResolvedValueOnce({
        data: { orderId: "order_test_2", amount: 9900, currency: "INR", keyId: "rzp_test_placeholder" },
      })
      .mockResolvedValueOnce({
        data: { verified: true, alreadyProcessed: true, credits: 200, creditsAdded: 0 },
      });

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    await act(async () => {
      await lastOptions.handler({
        razorpay_order_id: "order_test_2",
        razorpay_payment_id: "pay_test_2",
        razorpay_signature: "sig_test_2",
      });
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(
      expect.stringContaining("already up to date"),
    );
  });

  it("shows a cancellation message on modal dismiss without changing credits", async () => {
    const user = userEvent.setup();
    const { store } = renderModal(100);
    await screen.findByText("Starter Pack");

    mockPost.mockResolvedValueOnce({
      data: { orderId: "order_test_3", amount: 9900, currency: "INR", keyId: "rzp_test_placeholder" },
    });

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    act(() => {
      lastOptions.modal.ondismiss();
    });

    expect(await screen.findByText(/checkout cancelled/i)).toBeInTheDocument();
    expect(mockToastInfo).toHaveBeenCalled();
    expect(store.getState().user.userData.credits).toBe(100);
  });

  it("keeps the payment failure message when ondismiss fires after payment.failed", async () => {
    const user = userEvent.setup();
    const { store } = renderModal(100);
    await screen.findByText("Starter Pack");

    mockPost.mockResolvedValueOnce({
      data: { orderId: "order_test_4", amount: 9900, currency: "INR", keyId: "rzp_test_placeholder" },
    });

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    act(() => {
      eventHandlers["payment.failed"]({ error: { description: "Card declined by bank." } });
      lastOptions.modal.ondismiss();
    });

    expect(await screen.findByText("Card declined by bank.")).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith("Card declined by bank.");
    expect(mockToastInfo).not.toHaveBeenCalled();
    expect(store.getState().user.userData.credits).toBe(100);
  });
});
