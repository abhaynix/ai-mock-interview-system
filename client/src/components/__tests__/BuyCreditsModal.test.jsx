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

const TEST_PACKS = [
  {
    id: "starter_19",
    name: "Starter Pack",
    credits: 100,
    amountPaise: 1900,
    amountInr: 19,
    currency: "INR",
    interviews: 2,
    description: "2 full AI mock interview sessions",
    badge: null,
    highlight: false,
  },
  {
    id: "standard_29",
    name: "Standard Pack",
    credits: 200,
    amountPaise: 2900,
    amountInr: 29,
    currency: "INR",
    interviews: 4,
    description: "4 full AI mock interview sessions",
    badge: "Most Popular",
    highlight: true,
  },
  {
    id: "pro_39",
    name: "Pro Pack",
    credits: 350,
    amountPaise: 3900,
    amountInr: 39,
    currency: "INR",
    interviews: 7,
    description: "7 full AI mock interview sessions",
    badge: "Best Value",
    highlight: false,
  },
];

function renderModal(credits = 100, onClose = vi.fn(), onPaymentSuccess = vi.fn()) {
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
    onPaymentSuccess,
    ...render(
      <Provider store={store}>
        <MemoryRouter>
          <BuyCreditsModal onClose={onClose} onPaymentSuccess={onPaymentSuccess} />
        </MemoryRouter>
      </Provider>,
    ),
  };
}

function mockRoutes(order, verify) {
  mockPost.mockImplementation((url) => {
    if (url === "/api/payment/create-order") return Promise.resolve(order);
    if (url === "/api/payment/verify") return Promise.resolve(verify);
    return Promise.resolve({ data: {} });
  });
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
        packs: TEST_PACKS,
      },
    });
    mockPost.mockResolvedValue({ data: {} });
  });

  afterEach(() => {
    delete window.Razorpay;
  });

  it("renders ₹19 / ₹29 / ₹39 packs with badges, verifies payment, updates Redux, and shows receipt", async () => {
    const user = userEvent.setup();
    const { store, onPaymentSuccess } = renderModal(100);

    expect(await screen.findByText("Starter Pack")).toBeInTheDocument();
    expect(screen.getByText("Standard Pack")).toBeInTheDocument();
    expect(screen.getByText("Pro Pack")).toBeInTheDocument();
    expect(screen.getByText("Most Popular")).toBeInTheDocument();
    expect(screen.getByText("Best Value")).toBeInTheDocument();
    expect(screen.getByText("Test Mode")).toBeInTheDocument();

    mockRoutes({
        data: {
          orderId: "order_std_1",
          amount: 2900,
          amountInr: 29,
          currency: "INR",
          keyId: "rzp_test_placeholder",
        },
      }, {
        data: {
          verified: true,
          alreadyProcessed: false,
          credits: 300,
          creditsAdded: 200,
          amountInr: 29,
          packName: "Standard Pack",
          orderId: "order_std_1",
          paymentId: "pay_std_1",
        },
      });

    await user.click(screen.getByRole("button", { name: /buy standard pack for ₹29/i }));

    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    expect(mockPost).toHaveBeenCalledWith(
      "/api/payment/create-order",
      { packId: "standard_29" },
      expect.objectContaining({ timeout: expect.any(Number) }),
    );
    expect(lastOptions.order_id).toBe("order_std_1");
    expect(lastOptions.key).toBe("rzp_test_placeholder");

    await act(async () => {
      await lastOptions.handler({
        razorpay_order_id: "order_std_1",
        razorpay_payment_id: "pay_std_1",
        razorpay_signature: "sig_std_1",
      });
    });

    expect(store.getState().user.userData.credits).toBe(300);
    expect(onPaymentSuccess).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/\+200 credits added!/i)).toBeInTheDocument();
    expect(screen.getByText("order_std_1")).toBeInTheDocument();
    expect(screen.getByText("pay_std_1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start mock interview/i })).toBeInTheDocument();
    expect(mockToastSuccess).toHaveBeenCalledWith(expect.stringContaining("+200 credits added"));
  });

  it("shows already-up-to-date message when verify returns alreadyProcessed", async () => {
    const user = userEvent.setup();
    renderModal(200);
    await screen.findByText("Starter Pack");

    mockRoutes({
        data: { orderId: "order_test_2", amount: 1900, amountInr: 19, currency: "INR", keyId: "rzp_test_placeholder" },
      }, {
        data: {
          verified: true,
          alreadyProcessed: true,
          credits: 200,
          creditsAdded: 0,
          amountInr: 19,
          packName: "Starter Pack",
          orderId: "order_test_2",
          paymentId: "pay_test_2",
        },
      });

    await user.click(screen.getByRole("button", { name: /buy starter pack for ₹19/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    await act(async () => {
      await lastOptions.handler({
        razorpay_order_id: "order_test_2",
        razorpay_payment_id: "pay_test_2",
        razorpay_signature: "sig_test_2",
      });
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(expect.stringContaining("already up to date"));
    expect(await screen.findByText(/your credits are already up to date/i)).toBeInTheDocument();
  });

  it("shows cancelled view with Try Again and reports payment_cancelled on modal dismiss", async () => {
    const user = userEvent.setup();
    const { store } = renderModal(100);
    await screen.findByText("Starter Pack");

    mockRoutes({
      data: { orderId: "order_test_3", amount: 1900, amountInr: 19, currency: "INR", keyId: "rzp_test_placeholder" },
    });

    await user.click(screen.getByRole("button", { name: /buy starter pack for ₹19/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    act(() => {
      lastOptions.modal.ondismiss();
    });

    expect(await screen.findByText(/checkout was cancelled/i)).toBeInTheDocument();
    expect(mockToastInfo).toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledWith(
      "/api/payment/event",
      expect.objectContaining({
        razorpay_order_id: "order_test_3",
        status: "cancelled",
      }),
    );
    expect(store.getState().user.userData.credits).toBe(100);

    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Standard Pack")).toBeInTheDocument();
  });

  it("keeps the payment failure view when ondismiss fires after payment.failed and reports failure event", async () => {
    const user = userEvent.setup();
    const { store } = renderModal(100);
    await screen.findByText("Starter Pack");

    mockRoutes({
      data: { orderId: "order_test_4", amount: 1900, amountInr: 19, currency: "INR", keyId: "rzp_test_placeholder" },
    });

    await user.click(screen.getByRole("button", { name: /buy starter pack for ₹19/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));

    act(() => {
      eventHandlers["payment.failed"]({
        error: {
          code: "BAD_REQUEST_ERROR",
          description: "Card declined by bank.",
          metadata: { order_id: "order_test_4", payment_id: "pay_fail_4" },
        },
      });
      lastOptions.modal.ondismiss();
    });

    expect(await screen.findByText("Card declined by bank.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(mockToastError).toHaveBeenCalledWith("Card declined by bank.");
    expect(mockToastInfo).not.toHaveBeenCalled();
    expect(mockPost).toHaveBeenCalledWith(
      "/api/payment/event",
      expect.objectContaining({
        razorpay_order_id: "order_test_4",
        razorpay_payment_id: "pay_fail_4",
        status: "failed",
        error_code: "BAD_REQUEST_ERROR",
      }),
    );
    expect(store.getState().user.userData.credits).toBe(100);
  });

  it("closes the dialog during checkout and reopens with an inline message on dismiss", async () => {
    const user = userEvent.setup();
    renderModal(100);
    await screen.findByText("Starter Pack");
    mockRoutes({
      data: {
        orderId: "order_test_5",
        amount: 1900,
        keyId: "rzp_test_placeholder",
        prefill: { email: "latest@example.com" },
      },
    });

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(lastOptions.prefill.email).toBe("latest@example.com");

    act(() => lastOptions.modal.ondismiss());
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/checkout was cancelled/i)).toBeInTheDocument();
  });

  it("clears the spinner and shows an inline error when create-order times out", async () => {
    const user = userEvent.setup();
    renderModal(100);
    await screen.findByText("Starter Pack");
    mockPost.mockRejectedValueOnce(Object.assign(new Error("timeout"), { code: "ECONNABORTED" }));

    await user.click(screen.getByRole("button", { name: /buy starter pack/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/timed out/i);
    expect(screen.getByRole("button", { name: /buy starter pack/i })).toBeEnabled();
    expect(mockOpen).not.toHaveBeenCalled();
  });
});
