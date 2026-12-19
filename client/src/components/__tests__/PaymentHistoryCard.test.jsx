import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGet = vi.fn();
vi.mock("../../api", () => ({
  default: {
    get: (...args) => mockGet(...args),
  },
}));

const { default: PaymentHistoryCard } = await import("../PaymentHistoryCard");

describe("PaymentHistoryCard", () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it("renders empty state with Buy Credits (from ₹19) button when user has no payments", async () => {
    const user = userEvent.setup();
    const onBuyCredits = vi.fn();
    mockGet.mockResolvedValueOnce({ data: { payments: [] } });

    render(<PaymentHistoryCard onBuyCredits={onBuyCredits} />);

    expect(await screen.findByText(/no payments yet/i)).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /buy credits \(from ₹19\)/i });
    await user.click(buttons[0]);
    expect(onBuyCredits).toHaveBeenCalledTimes(1);
  });

  it("renders payment history table with status badges, amounts, credits, and payment IDs", async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        payments: [
          {
            id: "p-1",
            packName: "Standard Pack",
            amountInr: 29,
            credits: 200,
            status: "paid",
            razorpayPaymentId: "pay_paid_123",
            createdAt: "2026-12-18T12:00:00Z",
          },
          {
            id: "p-2",
            packName: "Starter Pack",
            amountInr: 19,
            credits: 100,
            status: "failed",
            razorpayPaymentId: null,
            createdAt: "2026-12-17T12:00:00Z",
          },
          {
            id: "p-3",
            packName: "Pro Pack",
            amountInr: 39,
            credits: 350,
            status: "created",
            razorpayPaymentId: null,
            createdAt: "2026-12-16T12:00:00Z",
          },
        ],
      },
    });

    render(<PaymentHistoryCard />);

    expect(await screen.findByText("Standard Pack")).toBeInTheDocument();
    expect(screen.getByText("₹29")).toBeInTheDocument();
    expect(screen.getByText("+200")).toBeInTheDocument();
    expect(screen.getByText("pay_paid_123")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
  });

  it("renders error state if loading history fails", async () => {
    mockGet.mockRejectedValueOnce(new Error("boom"));
    render(<PaymentHistoryCard />);
    expect(await screen.findByText(/could not load your payment history/i)).toBeInTheDocument();
  });
});
